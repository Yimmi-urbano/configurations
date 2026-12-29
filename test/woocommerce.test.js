const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createIntegrationRouter } = require('../routes/integrationRoutes');
const { checkStoreUrl, cleanHtml, mapProduct } = require('../services/integrations/woocommerce');

test('solo admite tiendas públicas con https', async () => {
    const lookup = async (host) => [{ address: host === 'interna.pe' ? '10.0.0.4' : '93.184.216.34' }];
    assert.strictEqual(await checkStoreUrl('mitienda.pe/', { lookup }), 'https://mitienda.pe');
    for (const url of ['http://mitienda.pe', 'https://127.0.0.1', 'https://localhost', 'https://interna.pe', 'https://mitienda.pe:8443', 'https://user:clave@mitienda.pe']) {
        await assert.rejects(checkStoreUrl(url, { lookup }), url);
    }
});

test('limpia la descripción y traduce precio y stock', () => {
    assert.strictEqual(cleanHtml('<p onclick="x()">Hola <img src=x onerror=y()><a href="javascript:z">link</a></p><script>alert(1)</script>'), '<p>Hola link</p>');
    assert.ok(!cleanHtml('<img src=x onerror=alert(1) //').includes('<img'));
    const product = mapProduct({ name: 'Taza &amp; plato', regular_price: '20', sale_price: '15', manage_stock: false, stock_status: 'instock', images: [{ src: 'https://a.pe/1.jpg' }, { src: 'javascript:x' }] });
    assert.deepStrictEqual([product.title, product.price, product.inventory.tracked, product.image_default], ['Taza & plato', { regular: 20, sale: 15 }, false, ['https://a.pe/1.jpg']]);
    assert.deepStrictEqual(mapProduct({ name: 'x', price: '9', stock_status: 'outofstock' }).inventory, { tracked: true });
});

test('conecta con un código de un solo uso y sincroniza creando, actualizando y retirando', async (t) => {
    const records = new Map();
    const repository = {
        find: async (domain) => records.get(domain) || null,
        findByState: async (state) => [...records.values()].find((item) => item.pending?.state === state) || null,
        save: async (domain, data) => records.set(domain, { ...records.get(domain), domain, ...data }),
        remove: async (domain) => records.delete(domain),
    };
    const products = [{ _id: 0, domain: 'a.pe', slug: 'taza', title: 'Hecho a mano' }];
    const catalog = {
        listSynced: async (domain) => products.filter((item) => item.domain === domain && item.source),
        slugTaken: async (domain, slug) => products.some((item) => item.domain === domain && item.slug === slug),
        insert: async (item) => products.push({ _id: products.length, ...item }),
        update: async (id, data) => Object.assign(products[id], data),
    };
    let remote = [{ id: 1, name: 'Taza', regular_price: '10' }, { id: 2, name: 'Plato', regular_price: '8' }];
    const calls = [];
    const fetcher = async (url, init) => { calls.push({ url, auth: init.headers.Authorization }); return new Response(JSON.stringify(remote)); };
    const moduleRepository = { find: async (domain) => ({ modules: domain === 'a.pe' ? ['woocommerce'] : [] }) };

    const app = express();
    app.use(express.json());
    app.use('/api', createIntegrationRouter({
        repository: moduleRepository,
        requireOwner: (req, res, next) => (req.headers.authorization ? next() : res.status(401).json({})),
        woocommerce: { repository, catalog, fetcher, secret: 's'.repeat(32), lookup: async () => [{ address: '93.184.216.34' }] },
    }));
    const server = app.listen(0);
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}/api/integrations/woocommerce`;
    const call = async (path = '', { method = 'GET', body, domain = 'a.pe', auth = true } = {}) => {
        const response = await fetch(url + path, { method, body: body && JSON.stringify(body), headers: { domain, 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer x' } : {}) } });
        return { status: response.status, body: await response.json() };
    };
    const settled = async () => {
        for (let i = 0; i < 100 && records.get('a.pe').sync.status === 'running'; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
        return records.get('a.pe').sync;
    };

    assert.strictEqual((await call('', { auth: false })).status, 401);
    assert.strictEqual((await call('', { domain: 'sin-plan.pe' })).status, 403);
    assert.strictEqual((await call('/sync', { method: 'POST' })).status, 400);

    const start = await call('/connect', { method: 'POST', body: { url: 'mitienda.pe', returnUrl: 'https://panel.pe/ok' } });
    const authorize = new URL(start.body.data.authorizeUrl);
    assert.deepStrictEqual([authorize.pathname, authorize.searchParams.get('scope')], ['/wc-auth/v1/authorize', 'read']);
    const keys = { user_id: authorize.searchParams.get('user_id'), consumer_key: 'ck_abc', consumer_secret: 'cs_secreto' };
    assert.strictEqual((await call('/callback', { method: 'POST', auth: false, body: { ...keys, user_id: 'f'.repeat(48) } })).status, 404);
    assert.strictEqual((await call('/callback', { method: 'POST', auth: false, body: keys })).status, 200);
    assert.strictEqual((await call('/callback', { method: 'POST', auth: false, body: keys })).status, 404);
    assert.ok(!JSON.stringify(records.get('a.pe')).includes('cs_secreto'));

    assert.strictEqual((await call('/sync', { method: 'POST' })).status, 202);
    assert.deepStrictEqual((({ total, created, updated, removed }) => [total, created, updated, removed])(await settled()), [2, 2, 0, 0]);
    assert.strictEqual(calls[0].auth, `Basic ${Buffer.from('ck_abc:cs_secreto').toString('base64')}`);
    assert.deepStrictEqual(products.map((item) => item.slug), ['taza', 'taza-2', 'plato']);

    remote = [{ id: 1, name: 'Taza grande', regular_price: '12' }];
    await call('/sync', { method: 'POST' });
    assert.deepStrictEqual((({ created, updated, removed }) => [created, updated, removed])(await settled()), [0, 1, 1]);
    assert.deepStrictEqual([products[1].title, products[1].slug, products[2].is_trash.status, products[0].title], ['Taza grande', 'taza-2', true, 'Hecho a mano']);

    remote = [];
    await call('/sync', { method: 'POST' });
    assert.strictEqual((await settled()).removed, 0);
    assert.strictEqual((await call('', { method: 'DELETE' })).body.data.connected, false);
});
