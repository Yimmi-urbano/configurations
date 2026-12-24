const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createOrchestrator } = require('../services/chatbot/orchestrator');
const { rankProducts } = require('../services/chatbot/knowledge');
const { ProviderError } = require('../services/chatbot/providers');
const { createChatbotRouter } = require('../routes/chatbotRoutes');

const provider = (id) => ({ id, type: 'groq', model: 'm', apiKey: 'k', enabled: true });

test('rota entre proveedores en cada llamada', async () => {
    const used = [];
    const bot = createOrchestrator({ complete: async ({ model }) => { used.push(model); return { text: 'ok' }; } });
    const providers = ['a', 'b', 'c'].map((id) => ({ ...provider(id), model: id }));
    for (let i = 0; i < 4; i += 1) await bot.ask({ domain: 'd.pe', strategy: 'rotation', providers, messages: [] });
    assert.deepStrictEqual(used, ['a', 'b', 'c', 'a']);
});

test('ante un 429 pasa al siguiente y deja en pausa al que falló', async () => {
    const used = [];
    let time = 0;
    const bot = createOrchestrator({
        now: () => time,
        complete: async ({ model }) => {
            used.push(model);
            if (model === 'a') throw new ProviderError('límite', 429, 30);
            return { text: 'ok' };
        },
    });
    const providers = ['a', 'b'].map((id) => ({ ...provider(id), model: id }));
    const ask = () => bot.ask({ domain: 'd.pe', strategy: 'priority', providers, messages: [] });
    assert.strictEqual((await ask()).providerId, 'b');
    await ask();
    assert.deepStrictEqual(used, ['a', 'b', 'b']);
    time = 31000;
    await ask();
    assert.deepStrictEqual(used.slice(3), ['a', 'b']);
});

test('busca productos sin importar tildes ni plurales', () => {
    const products = [{ title: 'Molde de tarta' }, { title: 'Termómetro digital' }];
    assert.deepStrictEqual(rankProducts(products, '¿tienen termometros?'), [products[1]]);
});

// Flujo completo con base, catálogo, sesión y proveedores simulados.
function memoryStore() {
    const data = new Map();
    const accounts = new Map();
    const usage = new Map();
    let platform = null;
    const account = (domain) => accounts.get(domain) || accounts.set(domain, { credits: 0, recharges: [] }).get(domain);
    const row = (domain, month) => usage.get(domain + month) || usage.set(domain + month, { included: 0, extra: 0, inputTokens: 0, outputTokens: 0 }).get(domain + month);
    return {
        data,
        usage,
        chats: new Map(),
        getAccount: async (domain) => accounts.get(domain) || null,
        getUsage: async (domain, month) => usage.get(domain + month) || null,
        addEvent: async (domain, month, field, amount = 1) => { const current = row(domain, month); current[field] = (current[field] || 0) + amount; },
        takeIncluded: async (domain, month, limit) => row(domain, month).included < limit && Boolean(row(domain, month).included += 1),
        takeCredit: async (domain, month) => {
            if (account(domain).credits < 1) return false;
            account(domain).credits -= 1;
            row(domain, month).extra += 1;
            return true;
        },
        giveBack: async (domain, month, source) => { row(domain, month)[source] -= 1; if (source === 'extra') account(domain).credits += 1; },
        addTokens: async (domain, month, tokens) => { row(domain, month).inputTokens += tokens.inputTokens; row(domain, month).outputTokens += tokens.outputTokens; },
        addRecharge: async (domain, recharge) => {
            if (account(domain).recharges.some((item) => item.reference === recharge.reference)) return false;
            account(domain).credits += recharge.credits;
            account(domain).recharges.push(recharge);
            return true;
        },
        saveAccount: async (domain, value) => { Object.assign(account(domain), value); },
        getPlatform: async () => platform,
        savePlatform: async (value) => (platform = value),
    };
}

async function startApp() {
    const memory = memoryStore();
    const { data } = memory;
    const calls = [];
    const store = {
        ...memory,
        getConversation: async (domain, session) => memory.chats.get(domain + session) || null,
        findConversation: async (domain, id) => [...memory.chats.values()].find((item) => item._id === id && item.domain === domain) || null,
        listConversations: async (domain) => [...memory.chats.values()].filter((item) => item.domain === domain),
        updateConversation: async (domain, id, patch) => { Object.assign([...memory.chats.values()].find((item) => item._id === id), patch); },
        appendMessages: async (domain, session, messages, set, unread) => {
            const item = memory.chats.get(domain + session) || { session, _id: `c${memory.chats.size + 1}`, domain, session, mode: 'bot', unread: 0, messages: [] };
            memory.chats.set(domain + session, item);
            Object.assign(item, set);
            item.messages.push(...messages);
            item.unread += unread;
        },
        getSettings: async (domain) => data.get(domain) || null,
        saveSettings: async (domain, value) => { data.set(domain, { domain, ...value }); return data.get(domain); },
        getConfig: async () => ({ title: 'Tienda Demo', address: 'Av. Uno 123' }),
    };
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    const fetcher = async (url, options = {}) => {
        if (url.includes('domains')) return options.headers.Authorization === 'Bearer bueno' ? json([{ domain: 'demo.pe' }]) : json({}, 401);
        if (url.includes('products')) return json({ products: [{ title: 'Molde de tarta', slug: 'molde', price: { regular: 6 }, stock: 3 }], totalPages: 1 });
        calls.push({ url, body: JSON.parse(options.body) });
        if (url.includes('groq')) return json({}, 429);
        return json({ choices: [{ message: { content: 'El molde cuesta S/ 6.00' } }], usage: { prompt_tokens: 120, completion_tokens: 15 } });
    };
    const app = express();
    app.use(express.json());
    app.use('/api/chatbot', createChatbotRouter({ store, fetcher, lookup: async () => ({ city: 'Lima', country: 'PE' }), secret: 'x'.repeat(40), adminKey: 'a'.repeat(40), domainsUrl: 'http://domains', productsUrl: 'http://products' }));
    const server = app.listen(0);
    const base = `http://127.0.0.1:${server.address().port}/api/chatbot`;
    const call = async (path, { method = 'GET', body, token = 'bueno', domain = 'demo.pe', adminKey } = {}) => {
        const response = await fetch(base + path, {
            method,
            headers: { domain, 'Content-Type': 'application/json', ...(adminKey ? { 'x-admin-key': adminKey } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        return { status: response.status, body: await response.json() };
    };
    return { server, call, data, calls, memory };
}

const ADMIN = 'a'.repeat(40);
const asAdmin = (call, path, method, body) => call(path, { method, body, token: null, adminKey: ADMIN });
const setAi = (call, providers, strategy = 'priority') => asAdmin(call, '/admin/ai', 'PUT', { strategy, providers });
const setStore = (call, patch = {}) => asAdmin(call, '/admin/store', 'PUT', { allowed: true, enabled: true, monthlyIncluded: 2500, dailyLimit: 500, ...patch });
const ask = (call, message) => call('/public/chat', { method: 'POST', token: null, body: { message } });

test('la IA es de la plataforma y el cliente solo edita los datos de su bot', async (t) => {
    const { server, call, data, calls, memory } = await startApp();
    t.after(() => server.close());

    assert.strictEqual((await call('/settings', { token: null })).status, 401);
    assert.strictEqual((await call('/settings', { token: 'malo' })).status, 401);
    assert.strictEqual((await call('/settings', { domain: 'ajena.pe' })).status, 403);
    for (const path of ['/admin/ai', '/admin/store']) assert.strictEqual((await call(path)).status, 401);

    const saved = await setAi(call, [
        { type: 'groq', model: 'uno', apiKey: 'clave-secreta-1111' },
        { type: 'mistral', model: 'dos', apiKey: 'clave-secreta-2222' },
    ]);
    assert.strictEqual(saved.body.data.providers[0].apiKeyHint, '••••1111');
    assert.ok(!JSON.stringify(saved.body).includes('clave-secreta'));
    assert.ok(!JSON.stringify(await memory.getPlatform()).includes('clave-secreta'));

    // Sin habilitación el cliente no puede encenderlo.
    assert.strictEqual((await call('/settings', { method: 'PUT', body: { enabled: true } })).status, 403);
    assert.strictEqual((await ask(call, 'precio del molde')).status, 404);

    await setStore(call, { enabled: false, dailyLimit: 9 });
    const mine = await call('/settings', { method: 'PUT', body: { enabled: true, botName: 'Ana', allowed: false, dailyLimit: 99999, providers: [] } });
    assert.strictEqual(mine.status, 200);
    assert.deepStrictEqual([mine.body.data.allowed, mine.body.data.botName, 'providers' in mine.body.data], [true, 'Ana', false]);
    assert.strictEqual((await asAdmin(call, '/admin/store', 'GET')).body.data.dailyLimit, 9);
    assert.strictEqual(data.get('demo.pe').providers, undefined);

    const reply = await ask(call, '¿Cuánto cuesta el molde?');
    assert.strictEqual(reply.body.data.reply, 'El molde cuesta S/ 6.00');
    assert.strictEqual(reply.body.data.action.path, '/product/molde');
    assert.strictEqual(calls.length, 2);
    const prompt = calls[1].body.messages[0].content;
    assert.match(prompt, /\[1001\] Molde de tarta \| 6\.00 \| stock 3/);
    assert.match(prompt, /Devuelve SOLO un JSON/);

    // Guardar sin reescribir la clave la conserva; no se admiten cinco proveedores.
    const [first] = saved.body.data.providers;
    const again = await setAi(call, [{ id: first.id, type: 'groq', model: 'tres' }]);
    assert.strictEqual(again.body.data.providers[0].apiKeyHint, '••••1111');
    assert.strictEqual((await setAi(call, Array.from({ length: 5 }, () => ({ type: 'groq', model: 'm', apiKey: 'k' })))).status, 400);
});

test('cobra solo lo respondido, corta al agotar el cupo y usa créditos comprados', async (t) => {
    const { server, call, calls } = await startApp();
    t.after(() => server.close());

    await setAi(call, [{ type: 'mistral', model: 'm', apiKey: 'clave-1234' }]);
    await setStore(call, { monthlyIncluded: 1 });
    assert.strictEqual((await call('/admin/recharge', { method: 'POST', body: { credits: 10, amount: 1, reference: 'x' } })).status, 401);

    await ask(call, 'hola');
    assert.strictEqual(calls.length, 0);
    await ask(call, 'donde estan ubicados?');
    assert.match(calls[0].body.messages[0].content, /Av\. Uno 123/);


    // Sin cupo, lo que la tienda sabe hacer se sigue atendiendo sin IA; lo demás no.
    assert.match((await ask(call, 'que me recomiendas')).body.data.reply, /no puedo responder/);
    assert.strictEqual(calls.length, 1);

    const recharge = { credits: 2, amount: 29, reference: 'PAGO-1' };
    assert.strictEqual((await asAdmin(call, '/admin/recharge', 'POST', recharge)).body.data.usage.available, 2);
    assert.strictEqual((await asAdmin(call, '/admin/recharge', 'POST', recharge)).status, 409);
    assert.match((await ask(call, 'precio del molde')).body.data.reply, /S\/ 6\.00/);
    const usage = (await call('/settings')).body.data.usage;
    assert.deepStrictEqual([usage.used, usage.credits, usage.available], [2, 1, 1]);
});

test('si la IA falla no se descuenta el mensaje', async (t) => {
    const { server, call } = await startApp();
    t.after(() => server.close());
    await setAi(call, [{ type: 'groq', model: 'm', apiKey: 'clave-1234' }]);
    await setStore(call);
    assert.strictEqual((await ask(call, 'que me recomiendas')).status, 503);
    assert.strictEqual((await call('/settings')).body.data.usage.used, 0);
});

test('cuenta los productos que el bot busca y las unidades que van al carrito', async (t) => {
    const { server, call, memory } = await startApp();
    t.after(() => server.close());
    await setStore(call);

    await call('/public/chat', { method: 'POST', token: null, body: { message: 'muéstrame el molde de tarta', button: true } });
    await call('/public/event', { method: 'POST', token: null, body: { type: 'add', quantity: 6 } });
    await call('/public/event', { method: 'POST', token: null, body: { type: 'add' } });
    await new Promise((resolve) => setImmediate(resolve));

    const [row] = [...memory.usage.values()];
    assert.strictEqual(row.searches, 1);
    assert.strictEqual(row.cartAdds, 7);
});

test('el cliente pide un asesor, el dueño le envía un producto y la IA se calla', async (t) => {
    const { server, call, calls, memory } = await startApp();
    t.after(() => server.close());
    await setStore(call);
    const session = 'sesion-de-prueba-0001';
    const post = (path, body) => call(path, { method: 'POST', token: null, body });

    const asked = await post('/public/handoff', { session });
    assert.ok(asked.body.data.live.since);

    const before = calls.length;
    const silent = await post('/public/chat', { session, message: 'mi pedido llegó roto' });
    assert.strictEqual(silent.body.data.reply, '');
    assert.strictEqual(calls.length, before);

    assert.strictEqual((await call('/conversations', { token: null })).status, 401);
    const [item] = (await call('/conversations')).body.data;
    assert.strictEqual(item.mode, 'human');
    assert.strictEqual(item.unread, 2);
    assert.strictEqual(item.waiting, true);
    assert.strictEqual(item.visitor.city, null);
    assert.strictEqual(item.visitor.visits, 1);
    assert.strictEqual(item.code, '0001');

    await new Promise((resolve) => setTimeout(resolve, 5));
    const answered = await call(`/conversations/${item.id}/messages`, { method: 'POST', body: { product: 'molde' } });
    assert.strictEqual(answered.status, 200);

    const news = (await call(`/public/conversation?session=${session}&after=${asked.body.data.live.since}`, { token: null })).body.data;
    assert.strictEqual(news.mode, 'human');
    assert.strictEqual(news.messages.at(-1).action.path, '/product/molde');
    assert.deepStrictEqual(news.messages.at(-1).choices, ['Agregar Molde de tarta']);

    const added = await post('/public/chat', { session, message: 'Agregar Molde de tarta', button: true });
    assert.strictEqual(added.body.data.action.type, 'add-to-cart');

    await call(`/conversations/${item.id}/release`, { method: 'POST' });
    assert.strictEqual(memory.chats.values().next().value.mode, 'bot');
    const last = async () => (await call(`/public/conversation?session=${session}&after=`, { token: null })).body.data.messages.at(-1);
    assert.match((await last()).content, /asistente virtual continúa/);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await call(`/conversations/${item.id}/take`, { method: 'POST' });
    assert.strictEqual((await last()).notice, true);
    assert.strictEqual(memory.chats.values().next().value.mode, 'human');
    assert.strictEqual((await call('/public/conversation?session=corta', { token: null })).status, 400);
});

test('sin respuesta del dueño el cliente vuelve con el asistente', () => {
    const { createConversations } = require('../services/chatbot/conversations');
    const conversations = createConversations({ store: {}, telegram: {}, now: () => 10 * 3600000 });
    assert.strictEqual(conversations.modeOf({ mode: 'human', requestedAt: new Date(10 * 3600000 - 60000) }), 'human');
    assert.strictEqual(conversations.modeOf({ mode: 'human', requestedAt: new Date(0) }), 'bot');
});

test('el buscador encuentra por partes de palabra, sin tildes y en cualquier orden', () => {
    const { searchProducts } = require('../services/chatbot/knowledge');
    const products = [{ title: 'Molde para cachito grande' }, { title: 'Termómetro digital' }, { title: 'Set de moldes' }];
    assert.deepStrictEqual(searchProducts(products, 'mol').map((item) => item.title), ['Molde para cachito grande', 'Set de moldes']);
    assert.deepStrictEqual(searchProducts(products, 'gran cach'), [products[0]]);
    assert.deepStrictEqual(searchProducts(products, 'termome'), [products[1]]);
});
