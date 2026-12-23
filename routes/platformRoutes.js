const express = require('express');
const { createPlatformAuth } = require('../middlewares/platformAuthMiddleware');
const { createStoreRepository } = require('../repositories/storeRepository');
const { createRateLimiter } = require('../services/chatbot/rateLimit');
const { listStores } = require('../services/platform/listStores');

function createPlatformRouter(options = {}) {
    const router = express.Router();
    const allow = createRateLimiter();
    const repository = () => options.repository || createStoreRepository();

    // Frena los intentos de adivinar la clave.
    router.use((req, res, next) => (allow(req.ip, 30, 60000) ? next() : res.status(429).json({ status: false, message: 'Demasiados intentos. Espera un minuto.' })));
    router.use(createPlatformAuth(options));

    router.get('/stores', async (req, res) => {
        try {
            res.json({ status: true, data: await listStores({ repository: repository() }) });
        } catch (error) {
            console.error('Plataforma:', error.message);
            res.status(500).json({ status: false, message: 'No se pudo obtener las tiendas.' });
        }
    });

    return router;
}

module.exports = { createPlatformRouter };
