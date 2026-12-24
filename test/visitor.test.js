const test = require('node:test');
const assert = require('node:assert');
const { describeVisitor, maskIp, pageOf } = require('../services/chatbot/visitor');

const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';

test('describe el equipo, recorta la IP y cuenta las visitas', async () => {
    const lookup = async () => ({ city: 'Trujillo', country: 'PE' });
    const first = await describeVisitor({ agent: iphone, ip: '190.42.10.7', context: { page: '/product/molde' }, now: 0 + 3600000, lookup });
    assert.deepStrictEqual([first.device, first.os, first.browser, first.ip, first.city, first.visits], ['Celular', 'iOS', 'Safari', '190.42.10.x', 'Trujillo', 1]);
    const soon = await describeVisitor({ previous: first, agent: iphone, ip: '190.42.10.7', now: 3600000 + 60000, lookup });
    assert.strictEqual(soon.visits, 1);
    const later = await describeVisitor({ previous: soon, agent: iphone, ip: '190.42.10.7', now: 3600000 + 7200000, lookup });
    assert.strictEqual(later.visits, 2);
});

test('no guarda direcciones externas como página', () => {
    assert.strictEqual(pageOf('//otro.com/x'), null);
    assert.strictEqual(pageOf('https://otro.com'), null);
    assert.strictEqual(maskIp('::ffff:10.0.0.5'), '10.0.0.x');
});

test('una dirección interna no tiene ubicación', async () => {
    const visitor = await describeVisitor({ previous: { country: 'JP', ip: '127.0.0.x' }, ip: '127.0.0.1', lookup: async () => ({ country: 'JP' }) });
    assert.strictEqual(visitor.country, null);
});
