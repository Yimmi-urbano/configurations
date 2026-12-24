// Arma el contexto mínimo para cada pregunta: solo los datos que tienen que ver con ella.
const PRODUCT_CACHE_MS = 5 * 60 * 1000;
const MAX_PRODUCTS = 4;
const MAX_NOTES_CHARS = 700;
const STOP_WORDS = new Set(['que', 'cual', 'cuales', 'como', 'para', 'por', 'con', 'los', 'las', 'del', 'una', 'uno', 'unos', 'unas', 'hay', 'tienen', 'tiene', 'tienes', 'venden', 'vende', 'quiero', 'busco', 'necesito', 'precio', 'precios', 'cuanto', 'cuesta', 'cuestan', 'vale', 'hola', 'gracias', 'sus', 'mas', 'favor', 'algun', 'alguna', 'producto', 'productos', 'donde', 'cuando', 'ustedes', 'esta', 'estan', 'son']);

const SYNONYMS = [
    ['envio', 'envia', 'delivery', 'mandan', 'despacho', 'reparto', 'provincia'],
    ['pago', 'pagar', 'yape', 'plin', 'tarjeta', 'efectivo', 'transferencia'],
    ['devolucion', 'devolver', 'cambio', 'garantia', 'reclamo'],
];

function normalize(text) {
    return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function keywords(text) {
    return [...new Set(normalize(text).split(/[^a-z0-9]+/)
        // Códigos cortos como "6B" o "1M" también identifican productos.
        .filter((word) => (word.length > 2 || /\d/.test(word)) && !STOP_WORDS.has(word))
        .map((word) => word.replace(/(es|s)$/, '') || word))];
}

function rankProducts(products, query, limit = MAX_PRODUCTS) {
    const asked = normalize(query);
    const words = keywords(query);
    if (!words.length) return [];
    return products
        .map((product) => {
            const title = normalize(product.title);
            const description = normalize(product.description_short);
            const score = words.reduce((total, word) => total + (title.includes(word) ? 3 : description.includes(word) ? 1 : 0), 0);
            // Si escribió el nombre completo, ese producto va primero.
            const exact = title.trim() && asked.includes(title.trim()) ? 100 : 0;
            return { product, score: score + exact };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((entry) => entry.product);
}

// Saludos y despedidas se contestan sin IA: no gastan cupo ni llamadas al proveedor.
function cannedReply(message, settings) {
    const text = normalize(message).replace(/[^a-z ]/g, '').trim();
    if (/^(hola+|holi|hey|buenas|buenos dias|buenas tardes|buenas noches)( que tal)?$/.test(text)) return settings.welcomeMessage || '¡Hola! ¿En qué puedo ayudarte?';
    if (/^((ok )?(muchas )?gracias|chau|adios|hasta luego)$/.test(text)) return '¡Con gusto! Aquí estoy si necesitas algo más.';
    return null;
}

// De las notas libres (empresa y preguntas frecuentes) se envían solo los párrafos que vienen al caso.
function relevantNotes(settings, query) {
    const notes = [settings.faqs, settings.businessInfo].filter(Boolean).join('\n').trim();
    if (notes.length <= MAX_NOTES_CHARS / 2) return notes;
    const words = keywords(query);
    for (const group of SYNONYMS) {
        if (group.some((term) => normalize(query).includes(term))) words.push(...group);
    }
    let size = 0;
    return notes.split(/\n\s*\n|\n(?=\s*¿)/)
        .map((block) => ({ block: block.trim(), score: words.filter((word) => normalize(block).includes(word)).length }))
        .filter((entry) => entry.block && entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.block.slice(0, MAX_NOTES_CHARS))
        .filter((block) => (size += block.length) <= MAX_NOTES_CHARS)
        .join('\n');
}

function createCatalog({ productsUrl, fetcher = fetch, now = Date.now }) {
    const cache = new Map();

    async function download(domain) {
        const products = [];
        let page = 1;
        let totalPages = 1;
        do {
            const response = await fetcher(`${productsUrl}?page=${page}&limit=100`, { headers: { domain }, signal: AbortSignal.timeout(10000) });
            if (!response.ok) throw new Error(`El catálogo respondió ${response.status}`);
            const payload = await response.json();
            const items = Array.isArray(payload) ? payload : payload.products || payload.data || [];
            products.push(...items.filter((item) => item && item.title && item.is_available !== false));
            totalPages = payload.totalPages || 1;
            page += 1;
        } while (page <= totalPages && page <= 20);
        return products;
    }

    async function getProducts(domain, maxAge = PRODUCT_CACHE_MS) {
        const cached = cache.get(domain);
        if (cached && now() - cached.at < maxAge) return cached.products;
        try {
            const products = await download(domain);
            cache.set(domain, { at: now(), products });
            return products;
        } catch (error) {
            if (cached) return cached.products;
            throw error;
        }
    }

    return { getProducts };
}

// Para buscar mientras se escribe: cada trozo puede ser parte de una palabra, en cualquier orden.
function searchProducts(products, query, limit = 8) {
    const parts = normalize(query).split(/\s+/).filter(Boolean);
    const matches = products.filter((product) => parts.every((part) => normalize(product.title).includes(part)));
    // Primero los que empiezan como se escribió.
    const starts = (product) => Number(normalize(product.title).trim().startsWith(parts[0] || ''));
    return matches.sort((a, b) => starts(b) - starts(a)).slice(0, limit);
}

module.exports = { searchProducts, keywords, rankProducts, cannedReply, createCatalog, relevantNotes };
