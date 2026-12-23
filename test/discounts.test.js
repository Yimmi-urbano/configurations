const test = require('node:test');
const assert = require('node:assert');
const { createDiscounts } = require('../services/chatbot/discounts');

function setup() {
    let clock = Date.parse('2026-12-22T12:00:00Z');
    const items = new Map();
    const settings = { domain: 'demo.pe', maxDiscount: 10, telegramChatId: '55' };
    const sent = [];
    const store = {
        createDiscount: async (item) => items.set(item._id, { ...item }),
        getDiscount: async (id) => items.get(id) || null,
        findDiscount: async (query) => [...items.values()].reverse().find((item) => item.session === query.session && item.productId === query.productId) || null,
        findDiscountByMessage: async (chatId, messageId) => [...items.values()].find((item) => item.chatId === chatId && item.messageId === messageId) || null,
        updateDiscount: async (id, patch) => Object.assign(items.get(id), patch),
        decideDiscount: async (id, patch) => (items.get(id).status === 'pending' ? Boolean(Object.assign(items.get(id), patch)) : false),
        removeDiscount: async (id) => items.delete(id),
        getSettings: async () => settings,
        getConfig: async () => ({ whatsapp_home: { number: '999' } }),
        findSettingsByLinkCode: async (code) => (settings.telegramLinkCode === code ? settings : null),
        saveSettings: async (domain, patch) => Object.assign(settings, patch),
    };
    const telegram = { isEnabled: async () => true, call: async (method, body) => { sent.push({ method, body }); return { message_id: sent.length }; } };
    const discounts = createDiscounts({ store, telegram, now: () => clock });
    const ask = (extra) => discounts.request({ domain: 'demo.pe', session: 'visitante', product: { _id: 'p1', title: 'BOQUILLA 6B', price: { regular: 4 } }, quantity: 6, settings, config: { whatsapp_home: { number: '999' } }, ...extra });
    const press = (data, chat = 55) => discounts.handleUpdate({ callback_query: { id: 'c', data, message: { chat: { id: chat } } } });
    return { discounts, ask, press, sent, settings, items, advance: (ms) => { clock += ms; } };
}

test('avisa al dueño y lleva su respuesta al chat', async () => {
    const { discounts, ask, press, sent } = setup();
    const first = await ask();
    assert.match(sent[0].body.text, /BOQUILLA 6B\nCantidad: 6\nPrecio: S\/ 4\.00/);
    assert.deepStrictEqual(sent[0].body.reply_markup.inline_keyboard[0].map((button) => button.text), ['5%', '10%']);
    // Volver a preguntar no duplica el aviso.
    await ask();
    assert.strictEqual(sent.length, 1);

    const read = () => discounts.read({ domain: 'demo.pe', session: 'visitante', id: first.discount.id });
    assert.strictEqual((await read()).status, 'pending');
    await press(`d:${first.discount.id}:10`);
    const approved = await read();
    assert.deepStrictEqual([approved.status, approved.finalPrice, /^D[A-Z2-9]{5}$/.test(approved.code)], ['approved', 3.6, true]);
    assert.strictEqual(await discounts.read({ domain: 'demo.pe', session: 'otro', id: first.discount.id }), null);
});

test('nadie más decide, no se pasa del tope y vence', async () => {
    const { discounts, ask, press, sent, items, advance } = setup();
    const { discount } = await ask();
    await press(`d:${discount.id}:10`, 66);
    await press(`d:${discount.id}:40`);
    assert.strictEqual(items.get(discount.id).status, 'pending');
    // Con un número como respuesta al aviso.
    await discounts.handleUpdate({ message: { chat: { id: 55, type: 'private' }, text: '7', reply_to_message: { message_id: 1 } } });
    assert.strictEqual(items.get(discount.id).percent, 7);

    const other = await ask({ session: 'segundo' });
    advance(31 * 60 * 1000);
    await press(`d:${other.discount.id}:5`);
    assert.strictEqual((await discounts.read({ domain: 'demo.pe', session: 'segundo', id: other.discount.id })).status, 'expired');
    assert.ok(sent.length > 0);
});

test('vincula el Telegram con un código de un solo uso y sin vinculación deriva a WhatsApp', async () => {
    const { discounts, ask, settings } = setup();
    Object.assign(settings, { telegramChatId: null, telegramLinkCode: 'abcdef0123456789' });
    assert.match((await ask()).reply, /WhatsApp al 999/);
    await discounts.handleUpdate({ message: { chat: { id: 77, type: 'private' }, text: '/start abcdef0123456789' } });
    assert.deepStrictEqual([settings.telegramChatId, settings.telegramLinkCode], ['77', null]);
});

test('por la API: el chat pide, Telegram aprueba y el chat recibe el código', async (t) => {
    const express = require('express');
    const { createChatbotRouter } = require('../routes/chatbotRoutes');
    const { encrypt } = require('../services/chatbot/secrets');
    const secret = 'x'.repeat(40);
    const items = new Map();
    const sent = [];
    const store = {
        getSettings: async () => ({ domain: 'demo.pe', enabled: true, maxDiscount: 10, telegramChatId: '55' }),
        getAccount: async () => ({ allowed: true }),
        getConfig: async () => ({}),
        getPlatform: async () => ({ strategy: 'priority', providers: [{ id: '1', type: 'mistral', model: 'm', enabled: true, apiKeyEncrypted: encrypt('clave', secret) }] }),
        getUsage: async () => null, takeIncluded: async () => true, giveBack: async () => {}, addTokens: async () => {},
        createDiscount: async (item) => items.set(item._id, { ...item }),
        getDiscount: async (id) => items.get(id) || null,
        findDiscount: async () => null,
        updateDiscount: async (id, patch) => Object.assign(items.get(id), patch),
        decideDiscount: async (id, patch) => Boolean(Object.assign(items.get(id), patch)),
    };
    const fetcher = async (url) => new Response(JSON.stringify(url.includes('products')
        ? { products: [{ _id: 'p1', title: 'BOQUILLA 6B', slug: 'boquilla-6b', price: { regular: 4 }, stock: 10 }] }
        : { choices: [{ message: { content: '{"action":"ask_discount","product":1001,"quantity":6,"lang":"es","reply":""}' } }] }));
    let poll;
    const telegram = { isEnabled: async () => true, botName: async () => 'bot', poll: (handle) => { poll = handle; }, call: async (method, body) => { sent.push(body); return { message_id: 1 }; } };
    const app = express();
    app.use(express.json());
    const router = createChatbotRouter({ store, fetcher, telegram, secret, productsUrl: 'http://products' });
    app.use('/api/chatbot', router);
    router.listenTelegram();
    const server = app.listen(0);
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}/api/chatbot/public`;
    const headers = { domain: 'demo.pe', 'Content-Type': 'application/json' };

    const chat = await (await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message: 'me rebajas?', session: 'abc' }) })).json();
    const { id } = chat.data.discount;
    await poll({ callback_query: { id: 'c', data: `d:${id}:5`, message: { chat: { id: 55 } } } });
    const state = await (await fetch(`${base}/discount/${id}?session=abc`, { headers })).json();
    assert.deepStrictEqual([state.data.status, state.data.finalPrice], ['approved', 3.8]);
    assert.strictEqual((await fetch(`${base}/discount/${id}?session=otra`, { headers })).status, 404);
});

test('la plataforma conecta, cambia y quita el bot sin devolver el token', async (t) => {
    const express = require('express');
    const { createChatbotRouter } = require('../routes/chatbotRoutes');
    let platform = {};
    let unlinked = 0;
    const store = {
        getPlatform: async () => platform,
        savePlatform: async (patch) => (platform = { ...platform, ...patch }),
        unlinkAllTelegram: async () => { unlinked += 1; },
        countTelegramLinks: async () => 0,
    };
    const fetcher = async (url) => new Response(JSON.stringify(url.includes('/bot1:')
        ? { ok: true, result: { username: 'uno_bot' } }
        : url.includes('/bot2:') ? { ok: true, result: { username: 'dos_bot' } } : { ok: false, error_code: 401 }));
    const app = express();
    app.use(express.json());
    app.use('/api/chatbot', createChatbotRouter({ store, fetcher, secret: 'x'.repeat(40), adminKey: 'clave-de-plataforma-de-prueba-larga' }));
    const server = app.listen(0);
    t.after(() => server.close());
    const call = async (method, token) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/chatbot/admin/telegram`, {
            method, headers: { 'x-admin-key': 'clave-de-plataforma-de-prueba-larga', 'Content-Type': 'application/json' },
            body: token ? JSON.stringify({ token }) : undefined,
        });
        return { ...(await response.json()), http: response.status };
    };
    const token = (id) => `${id}:${'a'.repeat(35)}`;

    assert.strictEqual((await call('PUT', 'mal')).http, 400);
    assert.strictEqual((await call('PUT', token(9))).http, 400);
    const first = await call('PUT', token(1));
    assert.deepStrictEqual(first.data, { connected: true, username: 'uno_bot', linkedStores: 0 });
    assert.ok(!platform.telegramTokenEncrypted.includes(token(1)));
    // El mismo bot con token nuevo conserva las vinculaciones; otro bot, no.
    await call('PUT', token(1));
    assert.strictEqual(unlinked, 1);
    await call('PUT', token(2));
    assert.strictEqual(unlinked, 2);
    assert.deepStrictEqual((await call('DELETE')).data, { connected: false, username: null, linkedStores: 0 });
});
