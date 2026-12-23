// Frena el abuso del chat público para no agotar las cuotas gratuitas.
function createRateLimiter({ now = Date.now } = {}) {
    const buckets = new Map();

    return function allow(key, limit, windowMs) {
        const time = now();
        if (buckets.size > 10000) {
            for (const [name, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(name);
        }
        const bucket = buckets.get(key);
        if (!bucket || bucket.resetAt <= time) {
            buckets.set(key, { count: 1, resetAt: time + windowMs });
            return true;
        }
        bucket.count += 1;
        return bucket.count <= limit;
    };
}

module.exports = { createRateLimiter };
