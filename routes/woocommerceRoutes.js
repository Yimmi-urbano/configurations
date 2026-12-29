const crypto = require('crypto');
const express = require('express');
const { checkDomainHeader } = require('../middlewares/domainMiddleware');
const { createIntegrationRepository } = require('../repositories/integrationRepository');
const { createCatalogRepository } = require('../repositories/catalogRepository');
const { createModuleRepository } = require('../repositories/moduleRepository');
const { createRequireModule } = require('../services/modules/entitlements');
const { createSecretBox } = require('../services/integrations/secrets');
const { checkStoreUrl, authorizeUrl, fetchProducts, fail } = require('../services/integrations/woocommerce');
const { syncProducts } = require('../services/integrations/syncProducts');

const PENDING_MS = 15 * 60 * 1000;
const STALE_SYNC_MS = 20 * 60 * 1000;

function createWoocommerceRouter(options = {}) {
    const router = express.Router();
    const repository = () => options.repository || createIntegrationRepository();
    const catalog = () => options.catalog || createCatalogRepository();
    const moduleRepository = () => options.moduleRepository || createModuleRepository();
    const allowLocal = options.allowLocal ?? process.env.WOOCOMMERCE_ALLOW_LOCAL === 'true';
    const secretBox = () => createSecretBox(options.secret ?? process.env.INTEGRATIONS_SECRET);
    const publicUrl = () => String(options.publicUrl ?? process.env.PUBLIC_API_URL ?? 'https://api-configuration.creceidea.pe').replace(/\/$/, '');
    const fetcher = options.fetcher || fetch;
    const owner = [checkDomainHeader, options.requireOwner, createRequireModule({ repository: moduleRepository })('woocommerce')];

    const handle = (action) => async (req, res) => {
        try {
            await action(req, res);
        } catch (error) {
            if (!error.statusCode) console.error('WooCommerce:', error.message);
            res.status(error.statusCode || 500).json({ status: false, message: error.statusCode ? error.message : 'No se pudo completar la operación.' });
        }
    };

    const isRunning = (record) => record?.sync?.status === 'running' && Date.now() - new Date(record.sync.at).getTime() < STALE_SYNC_MS;

    const view = async (domain) => {
        const record = await repository().find(domain);
        const sync = record?.sync ? { ...record.sync, status: record.sync.status === 'running' && !isRunning(record) ? 'error' : record.sync.status } : null;
        return { connected: Boolean(record?.credentials), url: record?.url || '', sync };
    };

    const box = () => {
        const value = secretBox();
        if (!value) throw fail('Las integraciones aún no están configuradas. Escríbenos.', 503);
        return value;
    };

    router.get('/integrations/woocommerce', owner, handle(async (req, res) => {
        res.json({ status: true, data: await view(req.domain) });
    }));

    router.post('/integrations/woocommerce/connect', owner, handle(async (req, res) => {
        box();
        const url = await checkStoreUrl(req.body?.url, { allowLocal, lookup: options.lookup });
        const returnUrl = String(req.body?.returnUrl || '');
        if (!/^(https:\/\/|http:\/\/localhost[:/])/.test(returnUrl)) throw fail('Dirección de retorno no válida.');
        const state = crypto.randomBytes(24).toString('hex');
        await repository().save(req.domain, { pending: { state, url, at: new Date() } });
        res.json({ status: true, data: { authorizeUrl: authorizeUrl(url, { state, returnUrl, callbackUrl: `${publicUrl()}/api/integrations/woocommerce/callback` }) } });
    }));

    // La llama WooCommerce con las claves, después de que el dueño pulsa Aprobar. La protege el código de un solo uso.
    router.post('/integrations/woocommerce/callback', handle(async (req, res) => {
        const { user_id: state, consumer_key: consumerKey, consumer_secret: consumerSecret } = req.body || {};
        if (typeof state !== 'string' || !/^[0-9a-f]{48}$/.test(state)) throw fail('Solicitud no válida.', 404);
        const record = await repository().findByState(state);
        if (!record || Date.now() - new Date(record.pending.at).getTime() > PENDING_MS) throw fail('La conexión venció. Inténtalo otra vez.', 404);
        if (!/^ck_\w+$/.test(consumerKey) || !/^cs_\w+$/.test(consumerSecret)) throw fail('Claves no válidas.');
        await repository().save(record.domain, { url: record.pending.url, credentials: box().seal({ consumerKey, consumerSecret }), pending: null, sync: null, connectedAt: new Date() });
        res.json({ status: true });
    }));

    const run = async (domain, record) => {
        const at = new Date();
        try {
            const items = await fetchProducts(record.url, box().open(record.credentials), fetcher);
            const summary = await syncProducts(domain, items, catalog());
            await repository().save(domain, { sync: { status: 'ok', at, ...summary } });
        } catch (error) {
            if (!error.statusCode) console.error('Sincronización:', error.message);
            await repository().save(domain, { sync: { status: 'error', at, message: error.statusCode ? error.message : 'No se pudo sincronizar.' } });
        }
    };

    // Responde al momento: traer muchos productos tarda.
    router.post('/integrations/woocommerce/sync', owner, handle(async (req, res) => {
        const record = await repository().find(req.domain);
        if (!record?.credentials) throw fail('Primero conecta tu tienda.');
        if (!isRunning(record)) {
            await repository().save(req.domain, { sync: { status: 'running', at: new Date() } });
            run(req.domain, record).catch((error) => console.error('Sincronización:', error.message));
        }
        res.status(202).json({ status: true, data: await view(req.domain) });
    }));

    // Desconectar no borra los productos ya traídos.
    router.delete('/integrations/woocommerce', owner, handle(async (req, res) => {
        await repository().remove(req.domain);
        res.json({ status: true, data: await view(req.domain) });
    }));

    return router;
}

module.exports = { createWoocommerceRouter };
