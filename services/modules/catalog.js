// Módulos que se venden. Un plan es un conjunto de estas claves.
const categories = [
    { key: 'stores', name: 'Tiendas virtuales' },
    { key: 'crm', name: 'CRM' },
    { key: 'logistics', name: 'Logística' },
];

const modules = [
    { key: 'woocommerce', category: 'stores', name: 'WooCommerce', description: 'Trae los productos de tu tienda WooCommerce a tu catálogo.' },
];

const isModule = (key) => modules.some((module) => module.key === key);

module.exports = { categories, modules, isModule };
