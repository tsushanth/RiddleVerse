// A fake Firestore SDK with the REAL call structure of @google-cloud/firestore 7.11.6 (read from the installed source, not
// guessed), so that code which wraps the SDK sees what it sees in production:
//   DocumentReference.get()    -> Firestore.getAll(this)  -> Firestore.requestStream('batchGetDocuments')
//   DocumentReference.set/create/update/delete() -> new WriteBatch(firestore).<op>(this).commit() -> Firestore.request('commit')
//   CollectionReference.add()  -> DocumentReference.create() -> WriteBatch.commit()
//   Query.get()                -> Firestore.requestStream('runQuery')           (stands alone)
//   Firestore.runTransaction() -> request('beginTransaction'), callback, request('commit')
// Only the transport (`net`) is scripted: it can fail with a given error, hang, or answer.
export function makeFakeSdk() {
  const net = { rpcs: [], fail: null, hang: false, docs: 3 };
  const rpc = async (method, n = 1) => {
    net.rpcs.push(method);
    if (net.hang) await new Promise(() => {});
    if (net.fail) throw net.fail();
    return { writeResults: Array.from({ length: n }, () => ({})) };
  };

  class Firestore {
    getAll(...refs) { return this.requestStream('batchGetDocuments', refs.length).then(() => refs.map((ref) => ({ exists: true, ref }))); }
    listCollections() { return this.request('listCollectionIds').then(() => []); }
    async runTransaction(fn) { await this.request('beginTransaction'); const r = await fn({}); await this.request('commit'); return r; }
    request(method, n) { return rpc(method, n); }
    requestStream(method, n) { return rpc(method, n); }
  }
  class WriteBatch {
    constructor(firestore) { this._firestore = firestore; this._ops = []; }
    set() { this._ops.push('set'); return this; }
    create() { this._ops.push('create'); return this; }
    update() { this._ops.push('update'); return this; }
    delete() { this._ops.push('delete'); return this; }
    commit() { return this._firestore.request('commit', this._ops.length).then((r) => r.writeResults); }
  }
  class DocumentReference {
    constructor(firestore) { this._firestore = firestore; }
    get() { return this._firestore.getAll(this).then(([result]) => result); }
    set(data) { return new WriteBatch(this._firestore).set(this, data).commit().then(([w]) => w); }
    create(data) { return new WriteBatch(this._firestore).create(this, data).commit().then(([w]) => w); }
    update(data) { return new WriteBatch(this._firestore).update(this, data).commit().then(([w]) => w); }
    delete() { return new WriteBatch(this._firestore).delete(this).commit().then(([w]) => w); }
  }
  class Query {
    constructor(firestore) { this._firestore = firestore; }
    get() { return this._firestore.requestStream('runQuery', net.docs).then(() => ({ size: net.docs, docs: [] })); }
  }
  class CollectionReference extends Query {
    doc() { return new DocumentReference(this._firestore); }
    add(data) { const ref = this.doc(); return ref.create(data).then(() => ref); }
  }
  const firestore = new Firestore();
  return {
    net, firestore,
    classes: { Firestore, WriteBatch, DocumentReference, Query, CollectionReference },
    doc: () => new DocumentReference(firestore),
    collection: () => new CollectionReference(firestore),
    query: () => new Query(firestore),
    batch: () => new WriteBatch(firestore),
  };
}
