const crypto = require('crypto');

const CACHE_MS = 2 * 60 * 1000;

// Exige el token del panel y comprueba, contra la API de dominios, que la tienda sea del usuario.
function createStoreOwnerMiddleware({ domainsUrl, fetcher = fetch, now = Date.now }) {
    const cache = new Map();

    return async (req, res, next) => {
        const authorization = req.headers.authorization || '';
        if (!authorization.startsWith('Bearer ')) {
            return res.status(401).json({ status: false, message: 'Inicia sesión para configurar el chatbot.' });
        }
        const key = crypto.createHash('sha256').update(authorization).digest('hex');
        try {
            let entry = cache.get(key);
            if (!entry || now() - entry.at > CACHE_MS) {
                const response = await fetcher(domainsUrl, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(10000) });
                if (!response.ok) return res.status(401).json({ status: false, message: 'Tu sesión venció. Vuelve a ingresar.' });
                const payload = await response.json();
                entry = { at: now(), domains: new Set((Array.isArray(payload) ? payload : []).map((item) => item.domain)) };
                cache.set(key, entry);
            }
            if (!entry.domains.has(req.domain)) {
                return res.status(403).json({ status: false, message: 'No tienes acceso a esta tienda.' });
            }
            return next();
        } catch {
            return res.status(502).json({ status: false, message: 'No fue posible validar tu sesión.' });
        }
    };
}

module.exports = { createStoreOwnerMiddleware };
