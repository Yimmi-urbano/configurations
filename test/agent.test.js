const test = require('node:test');
const assert = require('node:assert');
const { buildAgentPrompt, runDecision } = require('../services/chatbot/agent');

const product = (id, title) => ({ _id: id, title, slug: id, price: { regular: 5 }, stock: 9 });
const products = [product('rusas', 'SET DE BOQUILLAS RUSAS'), product('plano', 'MOLDE CIRCULAR PLANO N°18'), product('tarta', 'MOLDE DE TARTA N° 18'), product('b6', 'BOQUILLA 6B')];
const run = (decision, message, lastReply = '') => runDecision({ lang: 'es', ...decision }, { list: products, products, current: '', settings: {}, config: {}, message, lastReply });

test('los códigos internos no chocan con las medidas de los productos', () => {
    const prompt = buildAgentPrompt({ domain: 'demo.pe', config: {}, settings: {}, list: products, message: 'hola', current: '', cart: [] });
    assert.match(prompt, /\[1001\] SET DE BOQUILLAS RUSAS/);
    assert.strictEqual(run({ action: 'add_to_cart', product: 18 }, 'agrega eso').command, undefined);
});

test('si el modelo elige otro producto, manda lo que escribió el cliente', () => {
    const wrong = { action: 'add_to_cart', product: 1001, reply: 'Agregué el set de boquillas rusas.' };
    const several = run(wrong, 'agrega el molde 18 al carrito');
    assert.strictEqual(several.action, undefined);
    assert.deepStrictEqual(several.choices, ['Agregar MOLDE CIRCULAR PLANO N°18', 'Agregar MOLDE DE TARTA N° 18']);
    const only = run(wrong, 'agrega el molde de tarta');
    assert.strictEqual(only.action.item.title, 'MOLDE DE TARTA N° 18');
    assert.doesNotMatch(only.reply, /rusas/i);
});

test('respeta la elección cuando viene de la conversación o el mensaje no nombra productos', () => {
    assert.strictEqual(run({ action: 'add_to_cart', product: 1003 }, 'agrega el molde', 'MOLDE DE TARTA N° 18: S/ 5.00.').action.item.title, 'MOLDE DE TARTA N° 18');
    assert.strictEqual(run({ action: 'add_to_cart', product: 1004, quantity: 6 }, 'dame 6').action.qty, 6);
    assert.strictEqual(run({ action: 'add_to_cart', product: 1004, lang: 'en' }, 'add the nozzle please').action.item.title, 'BOQUILLA 6B');
});

test('los códigos internos no llegan al cliente', () => {
    const list = [{ _id: 'a', title: 'Cargador 30W', slug: 'a', price: { regular: 5 }, stock: 9 }];
    const data = require('../services/chatbot/agent').runDecision(
        { action: 'answer', reply: 'Tenemos el USB-C (1001) y el [código 1001], modelo (2024).' },
        { list, products: list, settings: {}, config: {} },
    );
    assert.strictEqual(data.reply, 'Tenemos el USB-C y el, modelo (2024).');
});
