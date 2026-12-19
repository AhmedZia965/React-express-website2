// Small in-memory rate limiter using only existing dependencies.
//
// Limitation (documented in docs/DEPLOYMENT.md): counters live in this
// process, so limits are per-instance. That is a useful brake on the
// current single-instance deployment, but a multi-instance deployment
// should move counting to a shared store. Counters reset on restart.

const buckets = new Map();

const prune = (now) => {
    if (buckets.size < 10000) return;
    for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(key);
    }
};

export const rateLimit = ({
    windowMs = 15 * 60 * 1000,
    max = 100,
    keyPrefix = "global",
    message = "Too many requests. Please wait and try again."
} = {}) => (req, res, next) => {
    // Tests exercise many requests from one address; the limiter has its
    // own unit tests with an explicit opt-in flag.
    if (process.env.NODE_ENV === "test" && process.env.RATE_LIMIT_IN_TESTS !== "true") {
        return next();
    }

    const now = Date.now();
    prune(now);

    const identity = req.user?._id?.toString() || req.ip || "unknown";
    const key = `${keyPrefix}:${identity}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return next();
    }

    bucket.count += 1;

    if (bucket.count > max) {
        const retryAfterSeconds = Math.max(
            1,
            Math.ceil((bucket.resetAt - now) / 1000)
        );
        res.set("Retry-After", String(retryAfterSeconds));
        return res.status(429).json({
            success: false,
            code: "RATE_LIMITED",
            message
        });
    }

    return next();
};

export const resetRateLimitBuckets = () => buckets.clear();

export default rateLimit;
