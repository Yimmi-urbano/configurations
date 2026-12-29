const { categories, modules } = require('./catalog');

/** Catálogo completo, siempre visible, con lo que la tienda tiene activo o pidió. */
function describeModules(record) {
    const enabled = new Set(record?.modules || []);
    const requested = new Set((record?.requests || []).map((request) => request.module));

    return {
        plan: record?.plan || '',
        categories: categories.map((category) => ({
            ...category,
            modules: modules
                .filter((module) => module.category === category.key)
                .map(({ key, name, description }) => ({ key, name, description, enabled: enabled.has(key), requested: requested.has(key) })),
        })),
    };
}

/** Para las rutas de cada integración: sin el módulo en el plan no se usa. */
function createRequireModule({ repository }) {
    return (key) => async (req, res, next) => {
        try {
            const record = await repository().find(req.domain);
            if (!record?.modules?.includes(key)) {
                return res.status(403).json({ status: false, message: 'Tu plan no incluye este módulo.' });
            }
            return next();
        } catch {
            return res.status(500).json({ status: false, message: 'No se pudo comprobar tu plan.' });
        }
    };
}

module.exports = { describeModules, createRequireModule };
