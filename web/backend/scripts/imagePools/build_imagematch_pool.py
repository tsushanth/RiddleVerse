import json,collections,hashlib,io,os,sys
from PIL import Image
B='/private/tmp/claude-501/s/011902241880/scratchpad/imgpool/'
backend=sys.argv[1] if len(sys.argv)>1 else None
items=json.load(open(B+'im/items.json'))['im']
qa={v['n']:v for i in range(4) for v in json.load(open(B+f'im/qa_{i}.json'))}
fn=lambda u: B+'dl/'+hashlib.sha1(u.encode()).hexdigest()[:16]+'.jpg'
TIER={'easy':0,'medium':1,'hard':2}
# Second pass (12-23, after the live check): questions that say "built" of a sport, dance, instrument or garment, or whose
# answer is vague or unsupported. Dropped by text, before de-duplication.
DROP={t.lower() for t in [
    'When was the Gondola first built?', 'When was the sport of Lacrosse built?',
    'During which civilization was the Pan Flute built?', 'When was the game of Cricket first built in England?',
    'When was the sport of Cricket built?', 'When was the bagpipe first built?', 'When were the bagpipes built?',
    'When were the traditional Scottish kilts first built?', 'When was Ice Hockey built in Canada?',
    'Where can you find the Totem Poles that were built in the 18th Century?']}
by=collections.OrderedDict()
for n,it in enumerate(items):
    v=qa[n]
    if not v['photo_ok']: continue
    q=json.loads(it['row']['question']); a=json.loads(it['row']['answer']); pi=q['primaryImage']
    kept=[]
    for qv in v['questions']:
        if qv['verdict']=='drop': continue
        x=dict(a['questions'][qv['i']])
        if x['question'].strip().lower() in DROP: continue
        if qv['verdict']=='fix': x['correctAnswer']=qv['fixed_answer']
        assert x['correctAnswer'] in x['options']
        kept.append(x)
    if not kept: continue
    key=pi.get('id') or pi['url']
    e=by.setdefault(key,{'n':n,'q':q,'questions':collections.OrderedDict(),'diffs':[]})
    e['diffs'].append(v['difficulty'])
    for x in kept: e['questions'].setdefault(x['question'].strip().lower(),x)
pool=[]; total=0
for key,e in by.items():
    q=e['q']; qs=list(e['questions'].values())[:3]
    for i,x in enumerate(qs): x['id']=i+1; x.pop('image',None)
    diff=max(e['diffs'],key=lambda d:TIER.get(d,1)) if e['diffs'] else 'medium'
    pid='im_pool_'+hashlib.sha256(str(key).encode()).hexdigest()[:10]
    url=q['primaryImage']['url']
    if backend:
        out=os.path.join(backend,'data/imagePools/images/imagematch'); os.makedirs(out,exist_ok=True)
        im=Image.open(fn(url)).convert('RGB'); im.thumbnail((1024,1024)); buf=io.BytesIO(); im.save(buf,'JPEG',quality=78,optimize=True,progressive=True)
        open(os.path.join(out,pid+'.jpg'),'wb').write(buf.getvalue()); total+=len(buf.getvalue()); url=f'/pool-images/imagematch/{pid}.jpg'
    pi=q['primaryImage']
    question={k:q[k] for k in ('theme','themeItem','title','description','instructions','timeLimit') if k in q}
    question.update({'puzzleId':pid,'difficulty':diff,'totalQuestions':len(qs),'questions':qs,
        'primaryImage':{'url':url,'photographer':pi.get('photographer'),'source':'pixabay','pixabayId':pi.get('id'),'width':pi.get('width'),'height':pi.get('height'),'tags':pi.get('tags')}})
    answer={'questions':qs,'correctAnswers':[x['correctAnswer'] for x in qs]}
    pool.append({'id':pid,'difficulty':diff,'group':str(key),'round':1,'question':question,'answer':answer,
                 'qa':{'method':'photo viewed; every question fact-checked, wrong or ambiguous ones dropped','sourcePuzzleId':items[e['n']]['row']['puzzleid']}})
meta={'game':'imagematch','built':'2026-12-23','items':len(pool),'byDifficulty':dict(collections.Counter(p['difficulty'] for p in pool)),
      'imageBytes':total,'source':'distinct photos of the 14,460 stored rows (268 distinct photo+question sets), one item per Pixabay photo'}
print(json.dumps(meta), collections.Counter(len(p['question']['questions']) for p in pool))
if backend: json.dump({'meta':meta,'items':pool},open(os.path.join(backend,'data/imagePools/imagematch.json'),'w'),indent=1,ensure_ascii=False)
