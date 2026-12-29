const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createIntegrationRouter } = require('../routes/integrationRoutes');
const { createPlatformRouter } = require('../routes/platformRoutes');
const { createRequireModule } = require('../services/modules/entitlements');

const records = new Map();
const repository = {
    find: async (domain) => records.get(domain) || null,
    list: async () => [...records.values()],
    setModules: async (domain, { plan, modules }) => records.set(domain, { domain, plan, modules, requests: (records.get(domain)?.requests || []).filter((r) => !modules.includes(r.module)) }),
    addRequest: async (domain, module) => records.set(domain, { domain, plan: '', modules: [], requests: [{ module }] }),
};

test('el módulo se muestra siempre, se solicita y solo la plataforma lo activa', async (t) => {
    const key = 'k'.repeat(40);
    const app = express();
    app.use(express.json());
    app.use('/api/platform', createPlatformRouter({ moduleRepository: repository, adminKey: key }));
    app.use('/api', createIntegrationRouter({ repository, requireOwner: (req, res, next) => next() }));
    app.get('/api/use', (req, res, next) => { req.domain = 'a.pe'; next(); }, createRequireModule({ repository: () => repository })('woocommerce'), (req, res) => res.json({}));
    const server = app.listen(0);
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}/api`;
    const owner = { domain: 'a.pe' };
    const first = async (path, init) => (await (await fetch(url + path, init)).json()).data.categories[0].modules[0];
    const activate = (headers, modules) => fetch(`${url}/platform/stores/a.pe/modules`, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ plan: 'Pro', modules }) });

    assert.deepStrictEqual([(await first('/integrations', { headers: owner })).enabled, (await fetch(`${url}/use`)).status], [false, 403]);
    assert.strictEqual((await first('/integrations/woocommerce/request', { method: 'POST', headers: owner })).requested, true);
    assert.strictEqual((await fetch(`${url}/integrations/otro/request`, { method: 'POST', headers: owner })).status, 404);
    assert.strictEqual((await activate({}, ['woocommerce'])).status, 401);
    assert.strictEqual((await activate({ 'x-admin-key': key }, ['inventado'])).status, 400);
    assert.strictEqual((await activate({ 'x-admin-key': key }, ['woocommerce'])).status, 200);
    const module = await first('/integrations', { headers: owner });
    assert.deepStrictEqual([module.enabled, module.requested, (await fetch(`${url}/use`)).status], [true, false, 200]);
});
