import { enterFeature, featureLabel } from '../utils/firestoreGateway.js';

/**
 * Labels every Firestore call made while serving a request with the route (ids collapsed, no query), so the counters say
 * which feature spends the quota. Must come AFTER the body parsers: AsyncLocalStorage context is lost across their stream
 * callbacks. `res.locals.firestoreDegraded` turns true when the gateway refused a call for this request, so a 5xx caused
 * only by Firestore being degraded is not reported as a new server failure.
 */
export function firestoreFeature(req, res, next) {
    const store = enterFeature(featureLabel(req.method, req.path));
    Object.defineProperty(res.locals, 'firestoreDegraded', { get: () => store.degraded, configurable: true });
    next();
}
