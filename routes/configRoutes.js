const express = require('express');
const router = express.Router();
const configController = require('../controllers/configController');
const { checkDomainHeader } = require('../middlewares/domainMiddleware');
const { createStoreOwnerMiddleware } = require('../middlewares/storeOwnerMiddleware');

// El panel de ventas muestra datos de clientes: exige el token del dueño de la tienda.
const requireOwner = createStoreOwnerMiddleware({ domainsUrl: process.env.AUTH_DOMAINS_URL || 'https://api-domain.creceidea.pe/domains/my/domain' });


router.post('/banners', checkDomainHeader, configController.addBanner);
router.put('/banners/:bannerId', checkDomainHeader, configController.updateBanner);
router.delete('/banners/:bannerId', checkDomainHeader, configController.deleteBanner);

router.get('/banners', checkDomainHeader, configController.getBanners);
router.get('/banners/:bannerId', checkDomainHeader, configController.getBannerById);

router.put('/config/logo', checkDomainHeader, configController.updateLogo);
router.put('/config/metadata', checkDomainHeader, configController.updateMetadata);
router.put('/config/origin', checkDomainHeader, configController.updateOrigin);
router.put('/config/colors', checkDomainHeader, configController.updateColors);
router.put('/config/theme', checkDomainHeader, configController.updateTheme);
router.put('/config/storefront-appearance', checkDomainHeader, configController.updateStorefrontAppearance);
router.put('/config/catalogo', checkDomainHeader, configController.updateCatalogo);
router.put('/config/home/whatsapp', checkDomainHeader, configController.updateWhatsappHome);
router.get('/config/order-notifications', checkDomainHeader, configController.getOrderNotifications);
router.put('/config/order-notifications', checkDomainHeader, configController.updateOrderNotifications);

router.get('/configurations', checkDomainHeader, configController.getConfigByDomain);
router.get('/configurations/time-zone', checkDomainHeader, configController.getTimeZone);
router.put('/configurations/time-zone', checkDomainHeader, configController.updateTimeZone);
router.get('/list/owner',  configController.getConfigByOwner);
router.get('/dashboard/summary', checkDomainHeader, requireOwner, configController.getDashboardSummary);
router.get('/dashboard/top-customers', checkDomainHeader, requireOwner, configController.getTopCustomers);
router.get('/dashboard/top-viewed-products', checkDomainHeader, requireOwner, configController.getTopViewedProducts);

router.post('/configurations/create', checkDomainHeader, configController.createConfig);

router.get('/social-link', checkDomainHeader,  configController.getSocialLink);
router.post('/social-link/new', checkDomainHeader,  configController.addSocialLink);
router.put('/social-link/:linkId', checkDomainHeader,  configController.editSocialLink);
router.delete('/social-link/:linkId', checkDomainHeader,  configController.deleteSocialLink);

module.exports = router;
