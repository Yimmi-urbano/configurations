const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createPlatformRouter } = require('../routes/platformRoutes');

const id = (date) => ({ getTimestamp: () => new Date(date), toString: () => date });
const repository = {
    listChatbotAccounts: async () => [{ domain: 'activa.pe', allowed: true }],
    listChatbotSettings: async () => [{ domain: 'activa.pe', enabled: true }, { domain: 'vacia.pe', enabled: true }],
    listDomains: async () => ['activa.pe', 'publicada.pe', 'vacia.pe'].map((domain, i) => ({ _id: id(`2026-0${i + 1}-01`), domain, userID: 'u1' })),
    listConfigs: async () => [{ domain: 'activa.pe', title: 'Activa' }],
    listOwners: async () => [{ _id: 'u1', email: 'dueno@example.com' }],
    countProducts: async () => [{ _id: 'activa.pe', total: 4 }, { _id: 'publicada.pe', total: 2 }],
    summarizeOrders: async () => [{ _id: 'activa.pe', total: 5, recent: 1, lastAt: new Date('2026-12-20') }],
};

test('lista tiendas con su estado y exige la clave de plataforma', async (t) => {
    const key = 'k'.repeat(40);
    const app = express();
    app.use('/api/platform', createPlatformRouter({ repository, adminKey: key }));
    const server = app.listen(0);
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}/api/platform/stores`;

    assert.strictEqual((await fetch(url)).status, 401);
    assert.strictEqual((await fetch(url, { headers: { 'x-admin-key': 'otra' } })).status, 401);
    const body = await (await fetch(url, { headers: { 'x-admin-key': key } })).json();
    assert.deepStrictEqual(body.data.stores.map((store) => [store.domain, store.status]), [['vacia.pe', 'empty'], ['publicada.pe', 'published'], ['activa.pe', 'active']]);
    assert.deepStrictEqual(body.data.stores.map((store) => store.chatbot), ['off', 'off', 'on']);
});
