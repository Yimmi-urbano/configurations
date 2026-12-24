// Datos de conexión que ve el dueño para saber con quién habla. La IP se guarda recortada.
const geo = require('fast-geoip');

// Pasado este rato sin actividad, se cuenta como una visita nueva.
const VISIT_GAP_MS = 30 * 60000;

const first = (value, rules) => rules.find(([pattern]) => pattern.test(value))?.[1] || null;

function deviceOf(agent) {
    const value = String(agent || '');
    return {
        device: /iPad|Tablet/i.test(value) ? 'Tablet' : /Mobi|iPhone|Android/i.test(value) ? 'Celular' : 'Computadora',
        os: first(value, [[/Android/i, 'Android'], [/iPhone|iPad/i, 'iOS'], [/Windows/i, 'Windows'], [/Mac OS/i, 'macOS'], [/Linux/i, 'Linux']]),
        browser: first(value, [[/Instagram/i, 'Instagram'], [/FBAN|FBAV/i, 'Facebook'], [/Edg/i, 'Edge'], [/OPR|Opera/i, 'Opera'], [/SamsungBrowser/i, 'Samsung Internet'], [/Firefox|FxiOS/i, 'Firefox'], [/Chrome|CriOS/i, 'Chrome'], [/Safari/i, 'Safari']]),
    };
}

const maskIp = (ip) => {
    const value = String(ip || '').replace(/^::ffff:/, '');
    if (value.includes('.')) return value.replace(/\.\d+$/, '.x');
    return value.includes(':') ? `${value.split(':').slice(0, 3).join(':')}:…` : null;
};

// Direcciones internas: no tienen lugar, y la base devolvería uno inventado.
const isPrivate = (ip) => /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd]|fe80)/i.test(String(ip || '').replace(/^::ffff:/, ''));

/** Lugar aproximado según la IP, con una base local: la IP no se envía a terceros. */
async function placeOf(ip) {
    try {
        const found = await geo.lookup(String(ip || '').replace(/^::ffff:/, ''));
        return found ? { city: found.city || null, region: found.region || null, country: found.country || null } : {};
    } catch {
        return {};
    }
}

const clean = (value, length) => String(value || '').trim().slice(0, length) || null;
// Solo rutas de la propia tienda.
const pageOf = (value) => (/^\/(?!\/)/.test(String(value || '')) ? clean(value, 200) : null);

async function describeVisitor({ previous, context = {}, ip, agent, now = Date.now(), lookup = placeOf }) {
    const seen = new Date(previous?.lastSeenAt || 0).getTime();
    const masked = maskIp(ip);
    const place = isPrivate(ip) ? { city: null, region: null, country: null }
        : previous?.ip === masked && previous?.country ? {} : await lookup(ip);
    return {
        ...previous,
        ...deviceOf(agent),
        ...place,
        ip: masked,
        page: pageOf(context.page) || previous?.page || null,
        language: clean(context.language, 20) || previous?.language || null,
        referrer: previous?.referrer || clean(context.referrer, 100),
        visits: (previous?.visits || 0) + (now - seen > VISIT_GAP_MS ? 1 : 0),
        firstSeenAt: previous?.firstSeenAt || new Date(now),
        lastSeenAt: new Date(now),
    };
}

module.exports = { describeVisitor, deviceOf, maskIp, pageOf };
