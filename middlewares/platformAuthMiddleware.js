const crypto = require('crypto');

const digest = (value) => crypto.createHash('sha256').update(value).digest();

// Rutas exclusivas de la plataforma (no de los clientes): exigen la cabecera x-admin-key.
function createPlatformAuth({ adminKey } = {}) {
    return (req, res, next) => {
        const expected = String(adminKey ?? process.env.PLATFORM_ADMIN_KEY ?? '');
        const given = String(req.headers['x-admin-key'] || '');
        if (expected.length < 32 || !crypto.timingSafeEqual(digest(given), digest(expected))) {
            return res.status(401).json({ status: false, message: 'Clave de plataforma no válida.' });
        }
        return next();
    };
}

module.exports = { createPlatformAuth };
