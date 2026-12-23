const test = require('node:test');
const assert = require('node:assert');
const { findCartAction } = require('../services/chatbot/actions');

const product = (title, extra = {}) => ({ _id: title, title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'), type_product: 'basic', stock: 5, price: { regular: 10, sale: 0 }, ...extra });
const products = [product('MOLDE DE CONO N°18'), product('MOLDE DE CONO N°20'), product('BOQUILLA 1M'), product('TERMOMETRO', { stock: 0 }), product('CAJA', { type_product: 'variable' })];
const ask = (message, extra) => findCartAction({ message, products, ...extra });

test('agrega el producto nombrado con su cantidad, sin pasar del stock', () => {
    assert.strictEqual(ask('agrega 2 boquilla 1m al carrito').action.qty, 2);
    assert.strictEqual(ask('agrega 9 boquillas al carrito').action.qty, 5);
    assert.strictEqual(ask('añade el molde de cono n°18').action.item.title, 'MOLDE DE CONO N°18');
    assert.strictEqual(ask('añade el molde de cono n°18').action.qty, 1);
});

test('"agrégalo" usa el producto que se está viendo o el último mencionado', () => {
    assert.strictEqual(ask('agrégalo al carro', { current: 'boquilla-1m' }).action.item.title, 'BOQUILLA 1M');
    assert.strictEqual(ask('Agregar al carrito', { lastReply: 'El MOLDE DE CONO N°20 cuesta S/ 9' }).action.item.title, 'MOLDE DE CONO N°20');
});

test('pregunta cuando hay varios y avisa si no se puede', () => {
    assert.deepStrictEqual(ask('agrega un molde de cono').choices, ['Agregar MOLDE DE CONO N°18', 'Agregar MOLDE DE CONO N°20']);
    // La cantidad pedida no se pierde al elegir.
    assert.strictEqual(ask('agrega 2 molde de cono').choices[0], 'Agregar 2 MOLDE DE CONO N°18');
    assert.match(ask('Agregar al carrito').reply, /nombre del producto/);
    assert.match(ask('agrega el termometro').reply, /agotado/);
    assert.strictEqual(ask('agrega la caja').action.type, 'navigate');
});

test('no confunde otras consultas con un pedido', () => {
    assert.strictEqual(ask('quiero ver mi carrito'), null);
    assert.strictEqual(ask('¿como agrego al carrito?'), null);
    assert.strictEqual(ask('busco boquillas'), null);
});

const { findShopAction, offerFor } = require('../services/chatbot/actions');
const shop = (message, extra) => findShopAction({ message, products, ...extra });

test('reconoce los pasos del carrito y del pago', () => {
    assert.strictEqual(shop('quiero ver mi carrito').command.type, 'show-cart');
    assert.strictEqual(shop('quiero pagar').command.type, 'checkout');
    assert.strictEqual(shop('finalizar mi compra').command.type, 'checkout');
    assert.deepStrictEqual(shop('quita la boquilla').command, { type: 'remove', ids: ['BOQUILLA 1M'] });
    assert.strictEqual(shop('que sean 3').command.qty, 3);
    assert.deepStrictEqual(shop('vacía el carrito').choices, ['Confirmar vaciar carrito']);
    assert.strictEqual(shop('Confirmar vaciar carrito').command.type, 'clear');
});

test('las preguntas sobre el pago o el pedido quedan para la IA', () => {
    assert.strictEqual(shop('¿como puedo pagar?'), null);
    assert.strictEqual(shop('donde esta mi pedido'), null);
});

test('ofrece sin insistir: una sugerencia, ofertas y el producto que muestra', () => {
    assert.strictEqual(shop('agrega el molde de cono n°18').suggestion.title, 'MOLDE DE CONO N°20');
    const onSale = [...products, product('BOWL', { price: { regular: 10, sale: 8 } })];
    assert.deepStrictEqual(findShopAction({ message: 'que ofertas hay', products: onSale }).choices, ['Agregar BOWL']);
    assert.strictEqual(offerFor({ path: '/product/boquilla-1m' }, products), 'Agregar BOQUILLA 1M');
    assert.strictEqual(offerFor({ path: '/product/termometro' }, products), null);
});

const { detailsFor } = require('../services/chatbot/actions');

test('da los datos del producto que muestra y ofrece agregarlo', () => {
    assert.strictEqual(detailsFor({ path: '/product/boquilla-1m' }, products), 'BOQUILLA 1M: S/ 10.00. Stock: 5.\n¿Te lo agrego al carrito?');
    assert.strictEqual(detailsFor({ path: '/search?q=molde' }, products), null);
});

const { fixTypos } = require('../services/chatbot/actions');
const { createQuota } = require('../services/chatbot/credits');

test('corrige errores de tipeo sin tocar las palabras comunes', () => {
    assert.strictEqual(fixTypos('quiero una boqilla', products), 'quiero una boquilla');
    assert.strictEqual(fixTypos('termometor', products), 'termometro');
    assert.strictEqual(fixTypos('¿hacen envios a provincia?', products), '¿hacen envios a provincia?');
});

test('cuenta lo agregado y los pagos iniciados del mes', async () => {
    const row = { cartAdds: 0, checkouts: 0 };
    const quota = createQuota({ store: { getAccount: async () => null, getUsage: async () => row, addEvent: async (domain, month, field) => { row[field] += 1; } } });
    await quota.track('tienda', 'America/Lima', 'cartAdds');
    assert.strictEqual((await quota.summary('tienda')).cartAdds, 1);
});

const { rankProducts } = require('../services/chatbot/knowledge');

test('encuentra productos con códigos cortos como 6B', () => {
    const list = [...['1M', '801', '113', '4B', '6B'].map((code) => product(`BOQUILLA ${code}`))];
    assert.strictEqual(rankProducts(list, 'tienes "BOQUILLA 6B"')[0].title, 'BOQUILLA 6B');
    assert.strictEqual(findShopAction({ message: 'tienes la 6B', products: list }), null);
    const found = require('../services/chatbot/actions').findAction({ message: 'tienes "BOQUILLA 6B"', products: list });
    assert.deepStrictEqual([found.action.path, found.onlyNavigation], ['/product/boquilla-6b', true]);
});

test('entiende la cantidad del producto del que se viene hablando', () => {
    const list = [product('BOQUILLA 6B', { stock: 10 }), product('SET DE BOQUILLAS', { stock: 10 }), product('MOLDE DE CONO N°20')];
    const lastReply = 'BOQUILLA 6B: S/ 4.00. ¿Te lo agrego al carrito?';
    for (const message of ['agrega 6', 'agrega al carrito 6', 'agrégalos, 6 unidades', 'agrega 6 boquillas', 'quiero 6', 'dame seis', 'sí, 6', 'agrega 6 al carrito']) {
        const result = findShopAction({ message, products: list, lastReply });
        assert.deepStrictEqual([message, result?.action?.qty, result?.action?.item.title], [message, 6, 'BOQUILLA 6B']);
    }
    assert.strictEqual(findShopAction({ message: 'agrega 2 molde de cono n°20', products: list, lastReply }).action.item.title, 'MOLDE DE CONO N°20');
    assert.strictEqual(findShopAction({ message: 'quiero un molde', products: list, lastReply }), null);
});

const { buildAgentPrompt, parseDecision, runDecision } = require('../services/chatbot/agent');
const decide = (value, extra = {}) => runDecision({ lang: 'es', ...value }, { list: products, products, settings: {}, config: { whatsapp_home: { number: '999' } }, ...extra });

test('la IA elige la acción y el servidor la valida', () => {
    const added = decide({ action: 'add_to_cart', product: 1003, quantity: 4, lang: 'en', reply: 'Added 4 to your cart.' });
    assert.deepStrictEqual([added.action.qty, added.reply, added.suggestion], [4, 'Added 4 to your cart.', undefined]);
    // Sin stock suficiente o sin producto no se cree lo que diga el modelo.
    assert.strictEqual(decide({ action: 'add_to_cart', product: 1003, quantity: 50, reply: 'Listo, 50' }).reply, 'Agregué 5 × BOQUILLA 1M a tu carrito (S/ 50.00).');
    assert.match(decide({ action: 'add_to_cart', product: 1004, reply: 'Listo' }).reply, /agotado/);
    assert.strictEqual(decide({ action: 'add_to_cart', product: 999, reply: '¿Cuál?' }).action, undefined);
    assert.strictEqual(decide({ action: 'checkout', lang: 'en', reply: 'Let us pay.' }).command.say, 'Let us pay.');
});

test('lee el JSON aunque venga envuelto y no deja inventar envíos', () => {
    assert.strictEqual(parseDecision('```json\n{"action":"show_cart"}\n```').action, 'show_cart');
    assert.strictEqual(parseDecision('Claro que sí'), null);
    assert.strictEqual(parseDecision('{"action":"borrar_todo"}'), null);
    assert.match(decide({ action: 'answer', topic: 'shipping', reply: 'Sí, enviamos a todo el país' }).reply, /WhatsApp al 999/);
    assert.match(buildAgentPrompt({ domain: 'd.pe', config: {}, settings: {}, list: products, message: 'hi', cart: [] }), /ENVÍOS: SIN DATO/);
});

test('respeta la disponibilidad de productos configurada en la tienda', () => {
    const { applyStockRules, findShopAction } = require('../services/chatbot/actions');
    const list = [product('TERMOMETRO', { stock: 0 }), product('BOQUILLA 1M', { stock: null }), product('ESPATULA', { stock: null, inventory: { tracked: false } })];
    const rules = (stock) => applyStockRules(list, { catalogo: { stock } });
    const add = (items, message) => findShopAction({ message, products: items });

    assert.match(add(rules({}), 'agrega el termometro').reply, /agotado/);
    assert.match(add(rules({}), 'agrega la espatula').reply, /Agregué 1/);

    const open = rules({ allow_purchase_without_stock: true });
    const result = add(open, 'agrega 3 termometro');
    assert.match(result.reply, /Agregué 3/);
    assert.strictEqual(result.action.stock, null);

    assert.deepStrictEqual(rules({ show_out_of_stock_products: false }).map((item) => item.title), ['ESPATULA']);
});
