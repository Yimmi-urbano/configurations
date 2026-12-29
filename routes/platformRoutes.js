const express = require('express');
const { createPlatformAuth } = require('../middlewares/platformAuthMiddleware');
const { createStoreRepository } = require('../repositories/storeRepository');
const { createRateLimiter } = require('../utils/rateLimit');
const { createModuleRepository } = require('../repositories/moduleRepository');
const { categories, modules, isModule } = require('../services/modules/catalog');
const { listStores } = require('../services/platform/listStores');

function createPlatformRouter(options = {}) {
    const router = express.Router();
    const allow = createRateLimiter();
    const repository = () => options.repository || createStoreRepository();

    const moduleRepository = () => options.moduleRepository || createModuleRepository();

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

    // Catálogo y lo que tiene o pidió cada tienda.
    router.get('/modules', async (req, res) => {
        try {
            const stores = await moduleRepository().list();
            res.json({ status: true, data: { categories, modules, stores: stores.map(({ domain, plan, modules: active, requests }) => ({ domain, plan, modules: active || [], requests: requests || [] })) } });
        } catch (error) {
            console.error('Plataforma:', error.message);
            res.status(500).json({ status: false, message: 'No se pudo obtener los módulos.' });
        }
    });

    router.put('/stores/:domain/modules', async (req, res) => {
        const { plan = '', modules: active } = req.body || {};
        if (typeof plan !== 'string' || plan.length > 60 || !Array.isArray(active) || !active.every(isModule)) {
            return res.status(400).json({ status: false, message: 'Revisa el plan y los módulos.' });
        }
        try {
            await moduleRepository().setModules(req.params.domain, { plan: plan.trim(), modules: [...new Set(active)] });
            return res.json({ status: true });
        } catch (error) {
            console.error('Plataforma:', error.message);
            return res.status(500).json({ status: false, message: 'No se pudo guardar.' });
        }
    });

    return router;
}

module.exports = { createPlatformRouter };
