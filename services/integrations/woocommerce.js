const dns = require('dns').promises;
const net = require('net');

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function isPrivate(address) {
    if (net.isIPv6(address)) return /^(::1?$|f[cd]|fe80|::ffff:)/i.test(address);
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

// La dirección la escribe el dueño y la consulta el servidor: no puede apuntar a la red interna.
async function checkStoreUrl(input, { allowLocal = false, lookup = dns.lookup } = {}) {
    const text = String(input || '').trim();
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        throw fail('Escribe la dirección de tu tienda, por ejemplo mitienda.com');
    }
    const clean = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
    if (allowLocal && url.hostname === '127.0.0.1') return clean;
    if (url.protocol !== 'https:') throw fail('La tienda debe usar https.');
    if (url.username || url.password || url.port || net.isIP(url.hostname) || !url.hostname.includes('.')) {
        throw fail('Escribe el dominio público de tu tienda.');
    }
    const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
    if (!addresses.length || addresses.some((item) => isPrivate(item.address))) throw fail('No encontramos esa tienda en internet.');
    return clean;
}

function authorizeUrl(storeUrl, { state, returnUrl, callbackUrl }) {
    const query = new URLSearchParams({ app_name: 'Creceidea', scope: 'read', user_id: state, return_url: returnUrl, callback_url: callbackUrl });
    return `${storeUrl}/wc-auth/v1/authorize?${query}`;
}

async function fetchProducts(storeUrl, { consumerKey, consumerSecret }, fetcher = fetch) {
    const headers = { Authorization: `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}`, Accept: 'application/json' };
    const products = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
        const url = `${storeUrl}/wp-json/wc/v3/products?status=publish&per_page=${PAGE_SIZE}&page=${page}&orderby=id&order=asc`;
        const response = await fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) })
            .catch(() => { throw fail('No pudimos comunicarnos con tu tienda.', 502); });
        if (response.status === 401 || response.status === 403) throw fail('Tu tienda rechazó el acceso. Vuelve a conectarla.', 502);
        const list = response.ok ? await response.json().catch(() => null) : null;
        if (!Array.isArray(list)) throw fail('Tu tienda no respondió como WooCommerce.', 502);
        products.push(...list);
        if (list.length < PAGE_SIZE) return products;
    }
    throw fail(`Tu tienda supera los ${PAGE_SIZE * MAX_PAGES} productos. Escríbenos para sincronizarla.`);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' };
const decode = (value) => String(value || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? match;
    const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : match;
});

const ALLOWED_TAGS = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'h3', 'h4']);

// La descripción se muestra como HTML en la tienda: solo quedan etiquetas de texto, sin atributos.
function cleanHtml(value) {
    return String(value || '')
        .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
        .split(/(<[^<>]*>)/)
        .map((part, index) => {
            if (index % 2 === 0) return part.replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const tag = /^<\s*(\/?)\s*([a-z0-9]+)/i.exec(part);
            return tag && ALLOWED_TAGS.has(tag[2].toLowerCase()) ? `<${tag[1]}${tag[2].toLowerCase()}>` : '';
        })
        .join('')
        .trim();
}

const amount = (value) => Math.max(0, Number(value) || 0);

/** Lo que manda WooCommerce. Lo que no está aquí (categorías, orden, enlace) se respeta. */
function mapProduct(item) {
    const regular = amount(item.regular_price) || amount(item.price);
    const sale = amount(item.sale_price);
    const soldOut = item.stock_status === 'outofstock';
    const tracked = item.manage_stock === true || soldOut;
    return {
        title: decode(item.name).trim() || 'Producto sin nombre',
        price: { regular, sale: sale > 0 && sale < regular ? sale : 0 },
        image_default: (item.images || []).map((image) => String(image.src || '')).filter((src) => /^https?:\/\//i.test(src)),
        stock: soldOut ? 0 : Math.max(0, Math.trunc(Number(item.stock_quantity) || 0)),
        inventory: { tracked },
        is_available: true,
        description_short: cleanHtml(item.short_description),
        description_long: cleanHtml(item.description),
        is_trash: { status: false },
    };
}

module.exports = { checkStoreUrl, authorizeUrl, fetchProducts, mapProduct, cleanHtml, fail };
