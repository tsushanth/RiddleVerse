import { reportBackendError, isFirestoreQuotaError, reportFirestoreQuota } from '../utils/failureReporter.js';
import { isFirestoreUnavailable } from '../utils/firestoreBestEffort.js';
/**
 * Centralized error handling middleware
 */

/**
 * Custom error class for API errors
 */
export class ApiError extends Error {
    constructor(statusCode, message, details = null) {
        super(message);
        this.statusCode = statusCode;
        this.details = details;
        this.isOperational = true;
        Error.captureStackTrace(this, this.constructor);
    }

    static badRequest(message, details = null) {
        return new ApiError(400, message, details);
    }

    static unauthorized(message = 'Unauthorized') {
        return new ApiError(401, message);
    }

    static forbidden(message = 'Forbidden') {
        return new ApiError(403, message);
    }

    static notFound(message = 'Resource not found') {
        return new ApiError(404, message);
    }

    static tooManyRequests(message = 'Too many requests') {
        return new ApiError(429, message);
    }

    static internal(message = 'Internal server error') {
        return new ApiError(500, message);
    }
}

/**
 * Async handler wrapper to catch errors in async route handlers
 * @param {Function} fn - Async route handler function
 * @returns {Function} - Wrapped function that catches errors
 */
export const asyncHandler = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};

/**
 * Not found handler - catches 404 errors
 */
export const notFoundHandler = (req, res, next) => {
    // Skip for static files and well-known paths
    if (req.path.startsWith('/.well-known') ||
        req.path.endsWith('.js') ||
        req.path.endsWith('.css') ||
        req.path.endsWith('.html')) {
        return next();
    }

    const error = new ApiError(404, `Route not found: ${req.method} ${req.path}`);
    next(error);
};

/**
 * Global error handler middleware
 * This should be the last middleware in the chain
 */
export const errorHandler = (err, req, res, next) => {
    // If response already sent, delegate to default Express error handler
    if (res.headersSent) {
        return next(err);
    }

    // Default error values
    let statusCode = err.statusCode || 500;
    let message = err.message || 'Internal server error';
    let details = err.details || null;

    // Handle specific error types
    if (err.name === 'ValidationError') {
        statusCode = 400;
        message = 'Validation error';
        details = err.errors;
    } else if (err.name === 'JsonWebTokenError') {
        statusCode = 401;
        message = 'Invalid token';
    } else if (err.name === 'TokenExpiredError') {
        statusCode = 401;
        message = 'Token expired';
    } else if (err.code === 'ECONNREFUSED') {
        statusCode = 503;
        message = 'Service unavailable';
    } else if (err.code === 'ETIMEDOUT') {
        statusCode = 504;
        message = 'Request timeout';
    }

    // Firestore is optional: quota, outage, deadline, open breaker or used-up budget answer 503 + Retry-After, marked
    // `degraded` so the app can carry on without the feature. Not reported as a server failure: the breaker/budget alerts say so.
    if (isFirestoreUnavailable(err)) {
        if (isFirestoreQuotaError(err)) reportFirestoreQuota('express');
        res.locals.failureReported = true;
        return res.set('Retry-After', '60').status(503).json({ success: false, degraded: true, error: { message: 'Temporarily unavailable, please try again later' }, timestamp: new Date().toISOString() });
    }
    if (isFirestoreQuotaError(err)) reportFirestoreQuota('express');
    if (statusCode >= 500) { res.locals.failureReported = true; reportBackendError(req, err, statusCode); }

    // Log error for debugging (only log 5xx errors or unexpected errors)
    if (statusCode >= 500 || !err.isOperational) {
        console.error(`[ERROR] ${req.method} ${req.path}:`, {
            statusCode,
            message: err.message,
            stack: err.stack,
            timestamp: new Date().toISOString()
        });
    }

    // Send error response
    const response = {
        success: false,
        error: {
            message,
            ...(details && { details }),
            ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
        },
        timestamp: new Date().toISOString()
    };

    res.status(statusCode).json(response);
};

/**
 * Request logging middleware (optional - for debugging)
 */
export const requestLogger = (req, res, next) => {
    const start = Date.now();

    res.on('finish', () => {
        const duration = Date.now() - start;
        const logLevel = res.statusCode >= 400 ? 'warn' : 'info';

        // Only log slow requests or errors in production
        if (process.env.NODE_ENV === 'production') {
            if (duration > 1000 || res.statusCode >= 400) {
                console[logLevel](`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
            }
        } else {
            console.log(`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
        }
    });

    next();
};

export default {
    ApiError,
    asyncHandler,
    notFoundHandler,
    errorHandler,
    requestLogger
};


/**
 * Safety net for the ~190 handlers that catch an error, log it and answer res.status(500) themselves:
 * those never reach errorHandler, so nothing was reported. Reports any 5xx that was not already
 * reported, once per route pattern per hour at the reporter. Flow = route pattern (no ids, no query).
 */
export const createUnhandled5xxReporter = (report = reportBackendError) => (req, res, next) => {
    res.on('finish', () => {
        try {
            if (res.statusCode < 500 || res.locals?.failureReported || res.locals?.firestoreDegraded) return; // a request that only failed because Firestore is degraded is not a new failure
            if (req.originalUrl?.startsWith('/api/health') || res.statusCode === 503 && req.path === '/health') return;
            const pattern = req.route?.path ? `${req.baseUrl || ''}${typeof req.route.path === 'string' ? req.route.path : ''}` : (req.baseUrl || 'unrouted');
            report({ method: req.method, path: pattern }, new Error(`Handler answered HTTP ${res.statusCode} after catching an error`), res.statusCode);
        } catch { /* reporting must never break a response */ }
    });
    next();
};
export const reportUnhandled5xx = createUnhandled5xxReporter();
