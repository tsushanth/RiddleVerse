// Values that are pinned at send time. Nothing here reads the environment: it judges a configuration and the rendered mail.
// Problems name the setting, never the value.
export const APPROVED_POSTAL_ADDRESS = 'Kreative Koala Solutions LLC, 5900 Balcones Drive, Ste 100, Austin, TX 78731';
/** The one sender: display name and address. */
export const ALLOWED_FROM_NAME = 'RiddleVerse';
export const ALLOWED_FROM_ADDRESS = 'updates@send.kreativekoala.llc';
export const ALLOWED_FROM = `${ALLOWED_FROM_NAME} <${ALLOWED_FROM_ADDRESS}>`;
/** Links in the mail point at the company site only. */
export const ALLOWED_PUBLIC_HOSTS = ['puzzleverseai.com', 'www.puzzleverseai.com'];
export const SIGNATURE = 'Sushanth';

const LINE = /^[\x20-\x7e]*$/;                 // one printable ASCII line
const BODY = /^[\x09\x0a\x0d\x20-\x7e]*$/;    // printable ASCII plus tab and line breaks
export const isAsciiLine = (v) => typeof v === 'string' && LINE.test(v);
export const isAsciiBody = (v) => typeof v === 'string' && BODY.test(v);

/** The public base must be plain, lower-case https on an allowed host: no port, credentials, path or query (config lower-cases and trims it first). */
export function publicBaseOk(base) {
    if (!isAsciiLine(base) || base !== base.toLowerCase() || base !== base.trim()) return false;
    let u;
    try { u = new URL(base); } catch { return false; }
    return u.protocol === 'https:' && ALLOWED_PUBLIC_HOSTS.includes(u.hostname) && !u.port && !u.username && !u.password && !u.search && !u.hash && u.pathname === '/' && !/[?#]/.test(base);
}

/** Problems with the values that come from the environment (empty when they are exactly the approved ones). */
export function pinnedProblems(config) {
    const out = [];
    if (config.postalAddress && config.postalAddress !== APPROVED_POSTAL_ADDRESS) out.push('UPDATE_NUDGE_POSTAL_ADDRESS is not the approved address');
    if (config.from && config.from !== ALLOWED_FROM) out.push('UPDATE_NUDGE_FROM is not the allowed sender');
    if (config.replyTo && config.replyTo !== ALLOWED_FROM_ADDRESS) out.push('UPDATE_NUDGE_REPLY_TO is not the allowed address');
    if (!publicBaseOk(config.publicBase)) out.push('UPDATE_NUDGE_PUBLIC_BASE is not https on the allowed host');
    return out;
}

const urlsIn = (text) => String(text).match(/https?:\/\/[^\s"'<>)]+/g) || [];

/** Problems with one rendered mail: ASCII everywhere, headers on one line, https links on the allowed host, the footer, one plain signature. */
export function mailProblems(mail, config) {
    const out = [];
    const headers = Object.entries(mail.headers || {});
    if (![mail.subject, mail.from, mail.replyTo ?? '', ...headers.flat()].every(isAsciiLine)) out.push('subject, sender or a header is not printable ASCII on one line');
    if (!isAsciiBody(mail.text) || !isAsciiBody(mail.html)) out.push('the body is not printable ASCII');
    if (mail.from !== ALLOWED_FROM) out.push('the sender is not the allowed sender');
    const signed = String(mail.text).split('\n').filter((l) => l.includes(SIGNATURE));
    if (signed.length !== 1 || signed[0] !== SIGNATURE) out.push('the text is not signed with the first name only, once');
    if (!String(mail.text).trimEnd().endsWith(APPROVED_POSTAL_ADDRESS)) out.push('the text does not end with the approved postal address');
    if (!String(mail.html).includes(APPROVED_POSTAL_ADDRESS)) out.push('the html does not carry the approved postal address');
    const bad = [...urlsIn(mail.text), ...urlsIn(mail.html), ...headers.flatMap(([, v]) => urlsIn(v))].filter((u) => !u.startsWith(`${config.publicBase}/`));
    if (bad.length) out.push('a link is not https on the allowed host');
    return out;
}
