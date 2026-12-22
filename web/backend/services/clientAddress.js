// The address of the person making a request, for rate limiting.
//
// On Fly, `Fly-Client-IP` is set by Fly's proxy to the address that connected to it and replaces any value the client sent.
// When the app is reached through Cloudflare that address is a Cloudflare edge shared by many people, and the player's own address
// is in `CF-Connecting-IP`. That header is only believable when the connection really came from Cloudflare: anyone can call the
// *.fly.dev name directly and send any CF-Connecting-IP they like. So it is used only when Fly-Client-IP is inside Cloudflare's
// published ranges. `X-Forwarded-For` is never read.
//
// CLIENT_IP_SOURCE=legacy returns Express's req.ip, the previous behaviour.
// Outside Fly (local runs, tests) there is no Fly-Client-IP and the result is req.ip, as before.
import { BlockList, isIP } from 'node:net';

// https://www.cloudflare.com/ips-v4 and /ips-v6 (checked 2026-11-30). Update when Cloudflare publishes a change.
export const CLOUDFLARE_RANGES = [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
    '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
    '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];
const cloudflare = new BlockList();
for (const range of CLOUDFLARE_RANGES) {
    const [address, prefix] = range.split('/');
    cloudflare.addSubnet(address, Number(prefix), isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

function clean(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
    return isIP(s) ? s : '';
}

const inCloudflare = (address) => cloudflare.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

/** The player's address, or 'unknown'. */
export function trustedClientIp(req, env = process.env) {
    const legacy = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (String(env.CLIENT_IP_SOURCE || '').toLowerCase() === 'legacy') return legacy;
    const headers = req.headers || {};
    const fly = clean(headers['fly-client-ip']);
    if (!fly) return legacy;
    if (inCloudflare(fly)) {
        const player = clean(headers['cf-connecting-ip']);
        if (player) return player;
    }
    return fly;
}

/**
 * Key for a rate limiter: the address, with IPv6 reduced to its /64 (one household or phone holds a whole /64, so
 * per-address buckets would be free to rotate).
 */
export function limiterAddress(req, env = process.env) {
    const ip = trustedClientIp(req, env);
    if (isIP(ip) !== 6) return ip;
    const groups = expandV6(ip);
    return groups ? groups.slice(0, 4).join(':') + '::/64' : ip;
}

/**
 * keyGenerator for every express-rate-limit limiter in the backend. express-rate-limit calls keyGenerator(req, res), so this
 * wrapper drops the second argument (limiterAddress would read it as env). Without it req.ip is the Cloudflare edge, and one
 * busy edge location fills a bucket for everyone behind it (the 2026-12-22 02:00 UTC whole-site 429).
 *
 * Spoofing: CF-Connecting-IP is believed only when Fly-Client-IP (set by Fly's proxy, not by the client) is a Cloudflare
 * address, so a direct *.fly.dev call with a forged header is keyed on its own address. This is stricter than checking the Host
 * header (Host is client-chosen and can be sent to fly.dev as puzzleverseai.com). A malformed header is ignored.
 * IPv6 is keyed by /64 (limiterAddress), which is what express-rate-limit v8's ipKeyGenerator does; v7 has no such helper.
 */
export const rateLimitKey = (req) => limiterAddress(req);

function expandV6(ip) {
    const [head, tail = ''] = ip.split('::');
    const h = head ? head.split(':') : [];
    const t = tail ? tail.split(':') : [];
    if (!ip.includes('::') && h.length !== 8) return null;
    const fill = ip.includes('::') ? Array(8 - h.length - t.length).fill('0') : [];
    const all = [...h, ...fill, ...t];
    return all.length === 8 ? all.map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')) : null;
}
