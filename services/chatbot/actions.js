// Acciones de navegación predefinidas: se deciden aquí, sin IA, así no gastan cupo ni pueden inventar rutas.
const normalize = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PAGES = [
    { test: /libro de reclamaciones|(poner|hacer|registrar) (un )?reclamo/, path: '/claim-book', label: 'Libro de reclamaciones' },
    { test: /(ver|abrir|ir a|ir al) (mi |el )?carrito|finalizar (mi |la )?(compra|pedido)|ir a pagar|checkout/, path: '/checkout', label: 'Tu carrito' },
    { test: /(ver|muestrame|mostrar|ir al?) (todo )?(el )?catalogo|(ver|muestrame) todos (los|sus) productos/, path: '/catalog', label: 'Catálogo' },
    { test: /(volver|ir|regresar) (al|a la) (inicio|pagina principal)/, path: '/', label: 'Inicio' },
];
const BROWSE = /\b(busco|buscando|buscar|quiero|necesito|muestrame|muestramelo|mostrar|ensename|ver|verlo|verla|llevame|tienen|tiene|tienes|tendras|tendran|venden|vendes|hay)\b/;
// Si además preguntan otra cosa, la respuesta la redacta la IA (y la tienda igual se mueve sola).
const QUESTION = /precio|cuesta|cuanto|\bvale|envio|envian|mandan|delivery|pago|pagar|horario|\bhora|donde|direccion|garantia|devol|whatsapp|como |cuando|stock|sirve|diferencia|recomienda/;
// Palabras que por sí solas no identifican un producto.
const IGNORED = new Set(['de', 'del', 'la', 'el', 'lo', 'los', 'las', 'un', 'una', 'unos', 'unas', 'para', 'con', 'por', 'y', 'o', 'en', 'que', 'me', 'mi', 'su', 'si', 'no', 'algo', 'algun', 'alguna', 'este', 'ese', 'esa', 'eso', 'producto', 'productos', 'tienda', 'ver', 'verlo', 'verla', 'busco', 'buscando', 'buscar', 'quiero', 'necesito', 'muestrame', 'muestramelo', 'mostrar', 'ensename', 'llevame', 'estoy', 'tienen', 'tiene', 'tienes', 'tendras', 'tendran', 'venden', 'vendes', 'hay', 'favor', 'hola', 'gracias', 'como', 'cuando', 'donde', 'hacen', 'envio', 'envios', 'precio', 'cuanto', 'cuesta', 'vale', 'pago', 'mas']);

const variants = (word) => [...new Set([word, word.replace(/s$/, ''), word.replace(/es$/, '')])].filter(Boolean);

// El buscador de la tienda compara la frase tal cual, así que se usa el tramo que sí existe en algún título.
function findPhrase(message, titles) {
    const words = normalize(message).split(/[^a-z0-9]+/).filter(Boolean);
    let best = null;
    for (let start = 0; start < words.length; start += 1) {
        for (let end = words.length; end > start; end -= 1) {
            const slice = words.slice(start, end);
            if (IGNORED.has(slice[0]) || IGNORED.has(slice[slice.length - 1])) continue;
            if (slice.length === 1 && (slice[0].length < 3 || /^\d+$/.test(slice[0]))) continue;
            // Cada palabra puede ir en singular.
            const candidates = slice.reduce((list, word) => list.flatMap((prefix) => variants(word).map((option) => `${prefix} ${option}`.trim())), ['']).slice(0, 64);
            for (const candidate of candidates) {
                if (candidate.length < 3 || (best && candidate.length <= best.length)) continue;
                const pattern = new RegExp(`(^|[^a-z0-9])${candidate}(es|s)?($|[^a-z0-9])`);
                if (titles.some((title) => pattern.test(title.plain))) best = candidate;
            }
        }
    }
    return best;
}

function findAction({ message, previous = '', products }) {
    const text = normalize(message);
    const page = PAGES.find((item) => item.test.test(text));
    if (page) return { action: { type: 'navigate', path: page.path, label: page.label }, reply: `Te llevo a: ${page.label}.`, onlyNavigation: !QUESTION.test(text) };

    const titles = products.map((product) => ({ product, title: product.title.trim(), plain: normalize(product.title.trim()) }));
    let source = text;
    let phrase = findPhrase(message, titles);
    // "muéstramelo", "quiero verlo": se refiere a lo que preguntó antes.
    const words = text.split(/[^a-z0-9]+/).filter(Boolean);
    if (!phrase && BROWSE.test(text) && words.every((word) => IGNORED.has(word))) {
        phrase = findPhrase(previous, titles);
        source = normalize(previous);
    }
    if (!phrase) return null;
    let matches = titles.filter((item) => item.plain.includes(phrase));
    const numbers = source.match(/\b\d+\b/g) || [];
    const exact = matches.filter((item) => numbers.every((number) => new RegExp(`\\b${number}\\b`).test(item.plain)));
    if (numbers.length && exact.length) matches = exact;

    // Sin IA si pide ver algo o escribe solo el nombre del producto.
    const nameOnly = words.every((word) => IGNORED.has(word) || /^\d+$/.test(word) || variants(word).some((option) => phrase.split(' ').includes(option)));
    const onlyNavigation = !QUESTION.test(text) && (BROWSE.test(text) || nameOnly);

    if (matches.length === 1 && matches[0].product.slug) {
        const { product, title } = matches[0];
        return { action: productAction(product.slug, title), reply: `Te muestro ${title}.`, onlyNavigation };
    }
    // Se busca con la escritura del título (tildes incluidas).
    const sample = matches[0];
    const at = sample.plain.indexOf(phrase);
    const query = sample.title.slice(at, at + phrase.length).toLowerCase();
    return {
        action: { type: 'navigate', path: `/search?q=${encodeURIComponent(query)}`, label: `Resultados para «${query}»` },
        reply: `Te muestro en la tienda los resultados para «${query}».`,
        onlyNavigation,
    };
}

const productAction = (slug, label) => ({ type: 'navigate', path: `/product/${slug}`, label });

// Si la IA habló de un solo producto (por enlace o por nombre), la tienda va a él.
function actionFromReply(reply, products, domain) {
    const linked = products.filter((product) => product.slug
        && new RegExp(`https://${domain.replace(/\./g, '\\.')}/product/${product.slug}(?![a-z0-9-])`, 'i').test(reply));
    const said = normalize(reply);
    const named = products.filter((product) => product.slug && said.includes(normalize(product.title.trim())));
    // Un título contenido en otro más largo no cuenta aparte.
    const specific = named.filter((product) => !named.some((other) => other !== product
        && normalize(other.title).includes(normalize(product.title.trim())) && other.title.trim().length > product.title.trim().length));
    const found = linked.length ? linked : specific;
    return found.length === 1 ? productAction(found[0].slug, found[0].title.trim()) : null;
}

// Pedidos de compra: "agrégalo al carrito", "añade 2 moldes…", "me lo llevo".
const ADD = /\b(agrega(r|me|lo|la|los|las|melo|mela|melos|melas)?|anad(e|ir|eme|elo|ela|elos|elas)|me l[oa]s? llevo|quiero comprarl[oa]s?)\b|\b(mete|pon|ponme|ponlo|ponla|suma|sumalo)\b.*\b(carrito|carro)\b/;
const NUMBER_WORDS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, docena: 12 };
const QTY = `(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})`;
// Respuestas cortas a "¿te lo agrego?": "quiero 6", "dame dos", "sí, 6".
const SHORT_ORDER = new RegExp(`^(?:(?:si )?(?:quiero|dame|deme|me llevo|llevo)|si) ${QTY}(?: (?:unidades|mas|de (?:es[oa]s|est[oa]s|ell[oa]s)))?$`);
// El número cuenta como cantidad según dónde esté: "N° 18" es parte del nombre.
const QTY_PATTERNS = [
    new RegExp(`\\b(?:agrega\\w*|anad\\w*|pon\\w*|mete|suma\\w*|quiero|dame|deme|llevo)\\s+(?:(?:al|en el|a mi) (?:carrito|carro)\\s+)?${QTY}\\b`),
    new RegExp(`\\b(?:al|en el|a mi) (?:carrito|carro)\\s+${QTY}\\b`),
    /\b(\d{1,2})\s*(?:unidad|unidades|und)\b/,
    /\bx\s?(\d{1,2})\b/,
    /^si (\d{1,2})$/,
];
const plain = (message) => normalize(message).replace(/[,.!¡¿?"]/g, ' ').replace(/\s+/g, ' ').trim();
const isAdd = (text) => ADD.test(text) || SHORT_ORDER.test(text);

/** Cantidad pedida y el mensaje sin ella, para que no se confunda con el nombre. */
function readQuantity(text) {
    for (const pattern of QTY_PATTERNS) {
        const match = text.match(pattern);
        if (!match) continue;
        const rest = text.replace(match[0], match[0].slice(0, match[0].lastIndexOf(match[1])) + match[0].slice(match[0].lastIndexOf(match[1]) + match[1].length));
        return { qty: Math.max(1, Number(match[1]) || NUMBER_WORDS[match[1]] || 1), rest };
    }
    return { qty: 1, rest: text };
}
const quantityOf = (text) => readQuantity(text).qty;

// Qué producto quiere: el que nombra, el que está viendo o del que se venía hablando.
function productsFor({ message, products, current, lastReply, previous }) {
    const titles = products.map((product) => ({ product, plain: normalize(product.title.trim()) }));
    const longest = (list) => list.filter((item) => !list.some((other) => other !== item && other.plain.length > item.plain.length && other.plain.includes(item.plain)));
    const byPhrase = (source) => {
        const full = longest(titles.filter((item) => normalize(source).includes(item.plain)));
        if (full.length) return full.map((item) => item.product);
        const phrase = findPhrase(source.replace(new RegExp(ADD.source, 'gi'), ' '), titles);
        if (!phrase) return [];
        const matches = titles.filter((item) => item.plain.includes(phrase));
        const numbers = normalize(source).match(/\b\d+\b/g) || [];
        const exact = matches.filter((item) => numbers.every((number) => new RegExp(`\\b${number}\\b`).test(item.plain)));
        return (numbers.length && exact.length ? exact : matches).map((item) => item.product);
    };

    const asked = normalize(message).replace(/\b(al|en el|a mi|en mi) (carrito|carro)\b/g, ' ');
    const seen = current && products.find((product) => product.slug === current);
    const said = longest(titles.filter((item) => normalize(lastReply).includes(item.plain))).map((item) => item.product);
    // "agrega 6 boquillas" mientras ve una boquilla: habla de la que tiene delante.
    const context = seen || (said.length === 1 ? said[0] : null);
    if (context) {
        const own = normalize(context.title).split(/[^a-z0-9]+/).flatMap(variants);
        const extra = asked.replace(new RegExp(ADD.source, 'g'), ' ').split(/[^a-z0-9]+/)
            .filter((word) => word && !IGNORED.has(word) && !['unidades', 'unidad', 'und', 'mas', 'esos', 'esas', 'estos', 'estas', 'ellos', 'ellas', 'al', 'dame', 'deme', 'llevo'].includes(word));
        if (extra.every((word) => variants(word).some((form) => own.includes(form)))) return [context];
    }
    const named = byPhrase(asked);
    if (named.length) return named;
    if (seen) return [seen];
    if (said.length) return said;
    return previous ? byPhrase(normalize(previous)) : [];
}

function findCartAction({ message, products, current, lastReply = '', previous = '', symbol = 'S/' }) {
    const text = plain(message);
    if (!isAdd(text) || /^(como|puedo|se puede)\b/.test(text)) return null;
    const found = productsFor({ message: readQuantity(text).rest, products, current, lastReply, previous });
    if (!found.length) return { reply: 'Dime el nombre del producto que quieres agregar al carrito.' };
    if (found.length > 1) {
        return { reply: '¿Cuál de estos agrego al carrito?', choices: found.slice(0, 4).map((product) => `Agregar ${quantityOf(text) > 1 ? `${quantityOf(text)} ` : ''}${product.title.trim()}`) };
    }

    return cartResult(found[0], quantityOf(text), symbol);
}

/** Aplica "Disponibilidad de productos" de la tienda con las mismas reglas que la web. */
function applyStockRules(products, config) {
    const rules = config?.catalogo?.stock || {};
    const open = rules.allow_purchase_without_stock === true;
    return products.map((product) => {
        if (product.type_product === 'variable') return product;
        const tracked = product.inventory?.tracked !== false;
        // Igual que la web: sin dato de stock cuenta como cero.
        const stock = Number(product.stock) || 0;
        return { ...product, stock: tracked ? stock : undefined, unlimited: open || !tracked };
    }).filter((product) => rules.show_out_of_stock_products !== false
        || product.type_product === 'variable' || product.stock === undefined || product.stock > 0);
}

/** Arma el pedido de un producto ya identificado, comprobando stock y precio. */
function cartResult(product, quantity, symbol = 'S/') {
    const title = product.title.trim();
    const see = product.slug ? productAction(product.slug, `Ver ${title}`) : undefined;
    // Con variaciones hay que elegir en la página del producto.
    if (product.type_product === 'variable') return { reply: `${title} tiene opciones: elígela en su página y agrégalo.`, action: see };
    const stock = product.unlimited || product.stock === undefined ? null : Number(product.stock) || 0;
    if (stock !== null && stock <= 0) return { reply: `${title} está agotado por ahora.`, action: see };
    const regular = Number(product.price?.regular ?? product.valid_price ?? product.price) || 0;
    const sale = Number(product.price?.sale ?? product.promotional_price) || 0;
    const price = sale > 0 && sale < regular ? sale : regular;
    if (price <= 0) return { reply: `${title} tiene precio a consultar; escríbenos por WhatsApp para pedirlo.`, action: see };

    const qty = Math.min(quantity, stock ?? 99);
    const image = Array.isArray(product.image_default) ? product.image_default[0] : product.image_default;
    return {
        reply: `Agregué ${qty} × ${title} a tu carrito (${symbol} ${(price * qty).toFixed(2)}).`,
        action: {
            type: 'add-to-cart',
            qty,
            stock,
            item: { productId: String(product._id || product.id), title, image: image || '', slug: product.slug, sku: product.sku, price_regular: regular, price_sale: sale },
        },
    };
}

// Palabras de uso común que no se deben "corregir" hacia un producto.
const COMMON = new Set(['precio', 'cuesta', 'cuanto', 'envio', 'envios', 'envian', 'delivery', 'pagar', 'pagos', 'tarjeta', 'efectivo', 'horario', 'donde', 'direccion', 'garantia', 'devolver', 'whatsapp', 'cuando', 'stock', 'sirve', 'diferencia', 'carrito', 'carro', 'agrega', 'agregar', 'quita', 'quitar', 'comprar', 'compra', 'pedido', 'oferta', 'ofertas', 'cambia', 'cambiar', 'tienes', 'quisiera', 'gustaria', 'ustedes', 'catalogo', 'finalizar', 'vaciar', 'confirmar', 'unidades', 'cocina', 'poner', 'ponme', 'saber', 'sobre', 'tiempo', 'manda', 'mandan', 'lima', 'provincia']);

// Distancia de edición con tope: alcanza para "rodilo" o "termometor".
function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const rows = [Array.from({ length: b.length + 1 }, (_, index) => index)];
    for (let i = 1; i <= a.length; i += 1) {
        rows[i] = [i];
        for (let j = 1; j <= b.length; j += 1) {
            rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            // Dos letras intercambiadas cuentan como un solo error.
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
        }
    }
    return rows[a.length][b.length];
}

/** Corrige errores de tipeo usando las palabras de los propios productos. */
function fixTypos(message, products) {
    const vocabulary = [...new Set(products.flatMap((product) => normalize(product.title).split(/[^a-z0-9]+/)).filter((word) => word.length >= 4 && !/\d/.test(word)))];
    return String(message || '').replace(/[\p{L}]+/gu, (original) => {
        const word = normalize(original);
        const singular = variants(word);
        if (word.length < 5 || IGNORED.has(word) || COMMON.has(word) || singular.some((form) => vocabulary.includes(form))) return original;
        const max = word.length >= 8 ? 2 : 1;
        let best = null;
        for (const candidate of vocabulary) {
            if (candidate[0] !== word[0]) continue;
            const score = Math.min(...singular.map((form) => distance(form, candidate, max)));
            if (score <= max && (!best || score < best.score)) best = { candidate, score };
        }
        return best ? best.candidate : original;
    });
}

// Lo que se puede vender desde el chat: sin variaciones, con stock y con precio.
function priceOf(product) {
    const regular = Number(product.price?.regular ?? product.valid_price ?? product.price) || 0;
    const sale = Number(product.price?.sale ?? product.promotional_price) || 0;
    return { regular, sale, final: sale > 0 && sale < regular ? sale : regular, onSale: sale > 0 && sale < regular };
}
const sellable = (product) => product.type_product !== 'variable' && priceOf(product).final > 0
    && (product.unlimited || product.stock === undefined || Number(product.stock) > 0);

/** Botón para agregar el producto al que se acaba de llevar al cliente. */
function offerFor(action, products) {
    const slug = action?.path?.match(/^\/product\/([^/?#]+)/)?.[1];
    const product = slug && products.find((item) => item.slug === slug);
    return product && sellable(product) ? `Agregar ${product.title.trim()}` : null;
}

/** Ficha corta del producto que se está mostrando, sin IA. */
function detailsFor(action, products, { symbol = 'S/', showStock = true } = {}) {
    if (!offerFor(action, products)) return null;
    const product = products.find((item) => `/product/${item.slug}` === action.path);
    const { regular, final, onSale } = priceOf(product);
    const price = `${symbol} ${final.toFixed(2)}${onSale ? ` (antes ${symbol} ${regular.toFixed(2)})` : ''}`;
    const stock = showStock && product.stock !== undefined && !(product.unlimited && Number(product.stock) <= 0) ? ` Stock: ${Number(product.stock)}.` : '';
    const about = String(product.description_short || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160).replace(/\.$/, '');
    return `${product.title.trim()}: ${price}.${stock}${about ? ` ${about}.` : ''}\n¿Te lo agrego al carrito?`;
}

// Una sola sugerencia: algo parecido (mejor si está en oferta).
function suggestionFor(added, products) {
    const words = normalize(added.title).split(/[^a-z0-9]+/).filter((word) => word.length > 3 && !IGNORED.has(word));
    const scored = products.filter((product) => product !== added && sellable(product))
        .map((product) => ({ product, score: words.filter((word) => normalize(product.title).includes(word)).length * 2 + (priceOf(product).onSale ? 1 : 0) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
    return scored[0]?.product || null;
}

const QUESTION_START = /^\s*(como|puedo|se puede|aceptan|donde|cuando)\b/;

// Todo el flujo de compra. El carrito vive en el navegador: aquí solo se dice qué hacer con él.
function findShopAction({ message, products, current, lastReply, previous, symbol = 'S/' }) {
    const text = normalize(message).replace(/[¿?¡!.]/g, ' ').trim();
    const command = (type, extra = {}) => ({ reply: '', command: { type, ...extra } });
    if (text === 'confirmar vaciar carrito') return command('clear');
    if (/\b(vacia\w*|borra\w*|limpia\w*|elimina\w* todo)\b.*\b(carrito|carro)\b/.test(text)) {
        return { reply: '¿Seguro que quieres vaciar tu carrito?', choices: ['Confirmar vaciar carrito'] };
    }
    if (/\b(quita(r|lo|la|me)?|saca(r|lo|la)?|elimina(r|lo|la)?|retira(r|lo|la)?)\b/.test(text) && !QUESTION_START.test(text)) {
        const found = productsFor({ message: text.replace(/\b(quita\w*|saca\w*|elimina\w*|retira\w*)\b/g, ' '), products, current, lastReply, previous });
        return command('remove', { ids: found.map((product) => String(product._id || product.id)) });
    }
    const change = text.match(/\b(?:que sean|cambia\w*(?: la cantidad)? a|dejal[oa] en)\s+(\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|diez)\b/);
    if (change) {
        const found = productsFor({ message: text.replace(change[0], ' '), products, current, lastReply, previous });
        return command('set-qty', { qty: Number(change[1]) || NUMBER_WORDS[change[1]], ids: found.map((product) => String(product._id || product.id)) });
    }
    if (!QUESTION_START.test(text) && /\b(ir a pagar|quiero pagar|pagar (ya|ahora|mi (pedido|compra|carrito))|(finalizar|terminar|completar|confirmar|cerrar) (mi |la |el )?(compra|pedido)|hacer (el |mi )?pedido|checkout|proceder al pago)\b|^pagar$/.test(text)) return command('checkout');

    if (isAdd(plain(message))) {
        const result = findCartAction({ message, products, current, lastReply, previous, symbol });
        if (result?.action?.type === 'add-to-cart') {
            const added = products.find((product) => String(product._id || product.id) === result.action.item.productId);
            const extra = suggestionFor(added, products);
            if (extra) result.suggestion = { title: extra.title.trim(), price: `${symbol} ${priceOf(extra).final.toFixed(2)}`, productId: String(extra._id || extra.id), onSale: priceOf(extra).onSale };
        }
        return result;
    }

    if (/\b(mi carrito|mi carro|ver (el )?carrito|que tengo en (el )?(carrito|carro)|mi pedido|cuanto (es|seria|va) (todo|el total))\b/.test(text) && !/\b(donde|estado|seguimiento|llega)\b/.test(text)) return command('show-cart');

    if (/\b(ofertas?|promo(s|cion|ciones)?|descuentos?|rebajas?)\b/.test(text)) {
        const offers = products.filter((product) => sellable(product) && priceOf(product).onSale).slice(0, 3);
        if (!offers.length) return null;
        const lines = offers.map((product) => `• ${product.title.trim()}: ${symbol} ${priceOf(product).final.toFixed(2)} (antes ${symbol} ${priceOf(product).regular.toFixed(2)})`);
        return { reply: `Estas ofertas están disponibles:\n${lines.join('\n')}`, choices: offers.map((product) => `Agregar ${product.title.trim()}`) };
    }
    return null;
}

module.exports = { applyStockRules, findAction, actionFromReply, findCartAction, findShopAction, offerFor, detailsFor, fixTypos, priceOf, sellable, productAction, cartResult, suggestionFor };
