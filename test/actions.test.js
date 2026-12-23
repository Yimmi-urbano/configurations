const test = require('node:test');
const assert = require('node:assert');
const { findAction, actionFromReply } = require('../services/chatbot/actions');

const products = [
    { title: 'MOLDE DE TARTA N° 20', slug: 'molde-20' },
    { title: 'MOLDE DE TARTA N° 16 ', slug: 'molde-16' },
    { title: 'MOLDE CIRCULAR', slug: 'circular' },
    { title: 'TERMÓMETRO DIGITAL', slug: 'termometro' },
];
const path = (message) => findAction({ message, products })?.action.path;

test('filtra la tienda con la frase que sí existe, aunque venga en plural', () => {
    assert.strictEqual(path('estoy buscando moldes de tarta'), '/search?q=molde%20de%20tarta');
    assert.strictEqual(path('quiero ver moldes'), '/search?q=molde');
});

test('abre el producto cuando solo hay uno', () => {
    assert.strictEqual(path('necesito el molde de tarta 16'), '/product/molde-16');
    assert.strictEqual(path('busco un termometro'), '/product/termometro');
});

test('se mueve sola aunque no lo pidan con "busco"', () => {
    const only = (message, previous) => findAction({ message, previous, products });
    assert.strictEqual(only('termómetro').onlyNavigation, true);
    assert.strictEqual(path('tienen moldes?'), '/search?q=molde');
    const price = only('¿cuánto cuesta el molde?');
    assert.deepStrictEqual([price.action.path, price.onlyNavigation], ['/search?q=molde', false]);
    assert.strictEqual(only('muéstramelo', 'precio del termómetro').action.path, '/product/termometro');
    assert.strictEqual(path('¿hacen envíos a provincia?'), undefined);
    assert.strictEqual(actionFromReply('Míralo en https://demo.pe/product/molde-16.', products, 'demo.pe').path, '/product/molde-16');
    assert.strictEqual(actionFromReply(`El ${products[0].title} cuesta S/ 6.`, [products[0]], 'demo.pe').path, `/product/${products[0].slug}`);
});

test('usa páginas predefinidas y no navega sin motivo', () => {
    assert.strictEqual(path('quiero ver mi carrito'), '/checkout');
    assert.strictEqual(path('busco una bicicleta'), undefined);
    assert.strictEqual(findAction({ message: 'busco moldes, ¿hacen envíos?', products }).onlyNavigation, false);
});
