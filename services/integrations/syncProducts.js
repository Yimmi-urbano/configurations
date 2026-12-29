const { mapProduct } = require('./woocommerce');

const slugOf = (title) => title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'producto';

/** Crea, actualiza y retira solo los productos que vinieron de WooCommerce. */
async function syncProducts(domain, items, catalog) {
    const known = new Map((await catalog.listSynced(domain)).map((product) => [product.source.id, product]));
    const summary = { total: items.length, created: 0, updated: 0, removed: 0 };
    const seen = new Set();

    for (const item of items) {
        const id = String(item.id);
        seen.add(id);
        const data = mapProduct(item);
        const current = known.get(id);
        if (current) {
            await catalog.update(current._id, data);
            summary.updated += 1;
            continue;
        }
        const base = slugOf(data.title);
        let slug = base;
        for (let suffix = 2; await catalog.slugTaken(domain, slug); suffix += 1) slug = `${base}-${suffix}`;
        await catalog.insert({
            domain, slug, ...data,
            source: { provider: 'woocommerce', id },
            type_product: 'basic', category: [], default_variations: [], atributos: [], variations: [], order: 0, order_categorie: [], createdAt: new Date(),
        });
        summary.created += 1;
    }

    // Una respuesta vacía no vacía el catálogo: puede ser un fallo de la otra tienda.
    if (items.length) {
        const gone = [...known.values()].filter((product) => !seen.has(product.source.id) && !product.is_trash?.status);
        for (const product of gone) await catalog.update(product._id, { is_trash: { status: true, date: new Date() } });
        summary.removed = gone.length;
    }
    return summary;
}

module.exports = { syncProducts };
