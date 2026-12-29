const express = require('express');
const { checkDomainHeader } = require('../middlewares/domainMiddleware');
const { createStoreOwnerMiddleware } = require('../middlewares/storeOwnerMiddleware');
const { createModuleRepository } = require('../repositories/moduleRepository');
const { isModule } = require('../services/modules/catalog');
const { describeModules } = require('../services/modules/entitlements');
const { createWoocommerceRouter } = require('./woocommerceRoutes');

// Lo que ve el dueño de la tienda. Activar módulos es solo de la plataforma.
function createIntegrationRouter(options = {}) {
    const router = express.Router();
    const repository = () => options.repository || createModuleRepository();
    const requireOwner = options.requireOwner || createStoreOwnerMiddleware({ domainsUrl: process.env.AUTH_DOMAINS_URL || 'https://api-domain.creceidea.pe/domains/my/domain' });

    router.use(createWoocommerceRouter({ ...options.woocommerce, requireOwner, moduleRepository: options.repository }));

    router.get('/integrations', checkDomainHeader, requireOwner, async (req, res) => {
        try {
            res.json({ status: true, data: describeModules(await repository().find(req.domain)) });
        } catch (error) {
            console.error('Integraciones:', error.message);
            res.status(500).json({ status: false, message: 'No se pudo obtener las integraciones.' });
        }
    });

    router.post('/integrations/:key/request', checkDomainHeader, requireOwner, async (req, res) => {
        if (!isModule(req.params.key)) return res.status(404).json({ status: false, message: 'Ese módulo no existe.' });
        try {
            await repository().addRequest(req.domain, req.params.key);
            return res.json({ status: true, data: describeModules(await repository().find(req.domain)) });
        } catch (error) {
            console.error('Integraciones:', error.message);
            return res.status(500).json({ status: false, message: 'No se pudo enviar la solicitud.' });
        }
    });

    return router;
}

module.exports = { createIntegrationRouter };
