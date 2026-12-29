const mongoose = require('mongoose');

// Productos de la tienda, en la misma base que usa la API de productos.
function createCatalogRepository({ connection = mongoose.connection, dbName = process.env.CATALOG_DB || 'catalog-db' } = {}) {
    const products = () => connection.useDb(dbName, { useCache: true }).db.collection('products');

    return {
        listSynced: (domain) => products().find({ domain, 'source.provider': 'woocommerce' }, { projection: { source: 1, is_trash: 1 } }).toArray(),
        slugTaken: async (domain, slug) => Boolean(await products().findOne({ domain, slug }, { projection: { _id: 1 } })),
        insert: (product) => products().insertOne(product),
        update: (id, data) => products().updateOne({ _id: id }, { $set: data }),
    };
}

module.exports = { createCatalogRepository };
