const mongoose = require('mongoose');
const ConfigDataSchema = require('../models/configData');
const { getDashboardSummary, getTopCustomers, getTopViewedProducts } = require('../services/dashboardSummaryService');
//const getCollectionName = require('../utils/getCollectionName');

const ConfigModel = mongoose.model('Config', ConfigDataSchema, 'configuration'); // Usar una sola colección

const DEFAULT_TIME_ZONE = 'America/Lima';

function isValidTimeZone(timeZone) {
    if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone }).format();
        return true;
    } catch {
        return false;
    }
}

exports.getTimeZone = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain }, 'timeZone').lean();
        const timeZone = isValidTimeZone(config?.timeZone) ? config.timeZone : DEFAULT_TIME_ZONE;
        res.status(200).json({ status: true, data: { domain: req.domain, timeZone } });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message || 'No se pudo obtener la zona horaria.' });
    }
};

exports.updateTimeZone = async (req, res) => {
    try {
        const { timeZone } = req.body || {};
        if (!isValidTimeZone(timeZone)) {
            return res.status(400).json({ status: false, message: 'Elige una zona horaria IANA válida.' });
        }
        await ConfigModel.findOneAndUpdate(
            { domain: req.domain },
            { $set: { timeZone: timeZone.trim() } },
            { new: true, upsert: true, setDefaultsOnInsert: true },
        );
        res.status(200).json({ status: true, data: { domain: req.domain, timeZone: timeZone.trim() } });
    } catch (error) {
        res.status(500).json({ status: false, message: error.message || 'No se pudo guardar la zona horaria.' });
    }
};

exports.getDashboardSummary = async (req, res) => {
    try {
        const summary = await getDashboardSummary({
            domain: req.domain,
            query: req.query,
            authorization: req.headers.authorization,
        });

        res.status(200).json({ status: true, data: summary });
    } catch (error) {
        const status = error.statusCode || 500;
        res.status(status).json({
            status: false,
            message: error.message || 'No se pudo obtener el resumen del dashboard',
        });
    }
};

exports.getTopCustomers = async (req, res) => {
    try {
        const result = await getTopCustomers({
            domain: req.domain,
            query: req.query,
        });

        res.status(200).json({ status: true, data: result });
    } catch (error) {
        const status = error.statusCode || 500;
        res.status(status).json({
            status: false,
            message: error.message || 'No se pudo obtener los mejores clientes',
        });
    }
};

exports.getTopViewedProducts = async (req, res) => {
    try {
        const result = await getTopViewedProducts({
            domain: req.domain,
            query: req.query,
        });

        res.status(200).json({ status: true, data: result });
    } catch (error) {
        const status = error.statusCode || 500;
        res.status(status).json({
            status: false,
            message: error.message || 'No se pudo obtener los productos más vistos',
        });
    }
};

exports.addBanner = async (req, res) => {
    try {
        const { image, text, button } = req.body;

        if (!image) {
            return res.status(400).json({ status: false, message: 'Required fields are missing or invalid' });
        }

        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        config.banner.push(req.body);
        await config.save();

        res.status(201).json({ status: true, message: 'Banner added successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateBanner = async (req, res) => {
    try {
        const { image, text, button } = req.body;

        if (!image) {
            return res.status(400).json({ status: false, message: 'Required fields are missing or invalid' });
        }

        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        const bannerIndex = config.banner.findIndex(banner => banner._id.toString() === req.params.bannerId);
        if (bannerIndex === -1) {
            return res.status(404).json({ status: false, message: 'Banner not found' });
        }

        config.banner[bannerIndex] = { ...config.banner[bannerIndex], ...req.body };
        await config.save();

        res.status(200).json({ status: true, message: 'Banner updated successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.deleteBanner = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        const bannerIndex = config.banner.findIndex(banner => banner._id.toString() === req.params.bannerId);
        if (bannerIndex === -1) {
            return res.status(404).json({ status: false, message: 'Banner not found' });
        }

        config.banner.splice(bannerIndex, 1);
        await config.save();

        res.status(200).json({ status: true, message: 'Banner deleted successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.getBanners = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain }, 'banner');
        if (!config) {
            return res.status(404).json({ message: 'Configuration not found' });
        }

        res.json(config.banner);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

exports.getBannerById = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ message: 'Configuration not found' });
        }

        const banner = config.banner.find(banner => banner._id.toString() === req.params.bannerId);
        if (!banner) {
            return res.status(404).json({ message: 'Banner not found' });
        }

        res.json(banner);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
};

exports.updateLogo = async (req, res) => {
    try {
        const { logo } = req.body;

        if (!logo) {
            return res.status(400).json({ status: false, message: 'Logo field is required' });
        }

        const config = await ConfigModel.findOneAndUpdate({ domain: req.domain }, { logo }, { new: true, upsert: true });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        res.status(200).json({ status: true, message: 'Logo updated successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateOrigin = async (req, res) => {
    try {
        const { origin } = req.body;
        if (origin === undefined || origin === null) {
            return res.status(400).json({ status: false, message: 'El campo origin es requerido' });
        }

        const config = await ConfigModel.findOneAndUpdate(
            { domain: req.domain },
            { origin: String(origin) },
            { new: true, upsert: false }
        );
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        res.status(200).json({ status: true, message: 'Origin updated successfully', origin: config.origin });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateMetadata = async (req, res) => {
    try {
        const { meta_description, meta_keyword, title, slogan } = req.body;
        const updateFields = {};

        if (meta_description) updateFields.meta_description = meta_description;
        if (meta_keyword) updateFields.meta_keyword = meta_keyword;
        if (title) updateFields.title = title;
        if (slogan) updateFields.slogan = slogan;

        if (Object.keys(updateFields).length === 0) {
            return res.status(400).json({ status: false, message: 'No fields provided for update' });
        }

        const config = await ConfigModel.findOneAndUpdate({ domain: req.domain }, updateFields, { new: true, upsert: true });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        res.status(200).json({ status: true, message: 'Metadata updated successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.getConfigByDomain = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        // El estado de la tienda lo calcula api-auth; el catálogo lo necesita al renderizar.
        const store = await mongoose.connection.collection('domains').findOne({ domain: req.domain }, { projection: { status: 1 } });

        res.status(200).json([{ ...config.toJSON(), store_status: store?.status || 'active' }]);
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.getOrderNotifications = async (req, res) => {
    try {
        const config = await ConfigModel.findOne({ domain: req.domain }, 'order_notifications');
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        const notifications = config.order_notifications || {};
        return res.status(200).json({
            status: true,
            data: {
                isActive: Boolean(notifications.is_active),
                phone: notifications.phone || null,
            },
        });
    } catch (err) {
        return res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateOrderNotifications = async (req, res) => {
    try {
        const { isActive, phone } = req.body;

        if (typeof isActive !== 'boolean') {
            return res.status(400).json({ status: false, message: 'El campo isActive debe ser booleano.' });
        }

        const normalizedPhone = typeof phone === 'string' ? phone.replace(/\D/g, '') : '';
        if (isActive && (normalizedPhone.length < 8 || normalizedPhone.length > 15)) {
            return res.status(400).json({ status: false, message: 'Ingresa un número de WhatsApp válido con código de país.' });
        }

        const config = await ConfigModel.findOneAndUpdate(
            { domain: req.domain },
            {
                order_notifications: {
                    is_active: isActive,
                    phone: normalizedPhone || null,
                },
            },
            { new: true, upsert: false },
        );

        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        return res.status(200).json({
            status: true,
            message: 'Notificaciones de pedidos actualizadas.',
            data: {
                isActive: Boolean(config.order_notifications?.is_active),
                phone: config.order_notifications?.phone || null,
            },
        });
    } catch (err) {
        return res.status(500).json({ status: false, message: err.message });
    }
};

exports.getConfigByOwner = async (req, res) => {
    try {
        const ownerCompany = req.headers['company'];
        if (!ownerCompany) {
            return res.status(400).json({ status: false, message: 'Company header is required' });
        }

        const page = parseInt(req.query.page) || 1; 
        const limit = parseInt(req.query.limit) || 30;
        const skip = (page - 1) * limit;

        const configs = await ConfigModel.find({ owner_company: ownerCompany })
            .skip(skip)
            .limit(limit);

        const totalConfigs = await ConfigModel.countDocuments({ owner_company: ownerCompany });
        const totalPages = Math.ceil(totalConfigs / limit);

        if (!configs.length) {
            return res.status(404).json({ status: false, message: 'Configurations not found' });
        }

        res.status(200).json({
            status: true,
            currect_page: page,
            total_page:totalPages,
            total:totalConfigs,
            data: configs
        });
    } catch (err) {
        console.error('Error en la API:', err);
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateColors = async (req, res) => {
    try {
        const { colors } = req.body;

        if (!colors || !Array.isArray(colors)) {
            return res.status(400).json({ status: false, message: 'Colors field is required and should be an array' });
        }

        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        config.colors = colors; // Actualiza el campo 'colors'
        await config.save();

        res.status(200).json({ status: true, message: 'Colors updated successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateCatalogo = async (req, res) => {
    try {
        const { catalogo } = req.body;

        // Validación para asegurar que el campo catalogo esté presente y sea un objeto
        if (!catalogo || typeof catalogo !== 'object') {
            return res.status(400).json({ status: false, message: "El campo 'catalogo' es requerido y debe ser un objeto." });
        }

        // Buscar la configuración basada en el dominio desde req.domain
        const config = await ConfigModel.findOne({ domain: req.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuración no encontrada' });
        }

        // Actualizar el campo catalogo
        config.catalogo = catalogo;
        await config.save(); // Guardar los cambios

        // Respuesta exitosa
        res.status(200).json({ status: true, message: 'Catálogo actualizado correctamente' });
    } catch (err) {
        // Manejo de errores
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.createConfig = async (req, res) => {
    try {
        const domain = req.headers['domain'];

        if (!domain) {
            return res.status(400).json({ status: false, message: 'Domain header is required' });
        }

        const existingConfig = await ConfigModel.findOne({ domain: domain });

        if (existingConfig) {
            return res.status(400).json({ status: false, message: 'Configuration already exists' });
        }

        const newConfig = new ConfigModel({ ...req.body, domain: domain }); // Incluir domain
        await newConfig.save();
        return res.status(201).json({ status: true, message: 'Configuration created successfully', config: newConfig });

    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.getSocialLink = async (req, res) => {
    const domain = req.headers.domain; // Obtener el domain de los headers
 

    if (!domain) return res.status(400).json({ message: 'Domain no proporcionado en los headers' });

    try {
        // Encuentra la configuración según el dominio
        const config = await ConfigModel.findOne({ domain });
        if (!config) return res.status(404).json({ message: 'Configuración no encontrada' });

        // Retornar solo la lista de social_links actualizada
        res.status(200).json(config.social_links); // Aquí se retorna directamente el array
    } catch (error) {
        res.status(500).json({ message: 'Error al agregar enlace social', error });
    }
};

exports.addSocialLink = async (req, res) => {
    const domain = req.headers.domain; // Obtener el domain de los headers
    const { title, icon, url, is_active } = req.body;

    if (!domain) return res.status(400).json({ message: 'Domain no proporcionado en los headers' });

    try {
        // Encuentra la configuración según el dominio
        const config = await ConfigModel.findOne({ domain });
        if (!config) return res.status(404).json({ message: 'Configuración no encontrada' });

        // Agregar nuevo enlace social
        config.social_links.push({ title, icon, url, is_active });
        await config.save();

        // Retornar solo la lista de social_links actualizada
        res.status(200).json(config.social_links); // Aquí se retorna directamente el array
    } catch (error) {
        res.status(500).json({ message: 'Error al agregar enlace social', error });
    }
};

exports.editSocialLink = async (req, res) => {
    try {
        const domain = req.headers.domain; // Obtener el dominio de los headers
        const { linkId } = req.params; // Obtener el ID del enlace social desde los parámetros de la URL
        const { title, icon, url, is_active } = req.body; // Datos actualizados del enlace social

        if (!domain) return res.status(400).json({ status: false, message: 'Domain no proporcionado en los headers' });

        // Encuentra la configuración según el dominio
        const config = await ConfigModel.findOne({ domain });
        if (!config) return res.status(404).json({ status: false, message: 'Configuración no encontrada' });

        // Encuentra el índice del enlace social por ID
        const socialLinkIndex = config.social_links.findIndex(link => link._id.toString() === linkId);
        if (socialLinkIndex === -1) return res.status(404).json({ status: false, message: 'Enlace social no encontrado' });

        // Actualizar los campos del enlace social
        if (title) config.social_links[socialLinkIndex].title = title;
        if (icon) config.social_links[socialLinkIndex].icon = icon;
        if (url) config.social_links[socialLinkIndex].url = url;
        if (is_active !== undefined) config.social_links[socialLinkIndex].is_active = is_active;

        // Guarda los cambios en la configuración
        await config.save();

        // Retorna la lista actualizada de enlaces sociales
        res.status(200).json(config.social_links); // Aquí se retorna directamente el array
    } catch (error) {
        // Manejar errores
        res.status(500).json({ status: false, message: 'Error al actualizar el enlace social', error: error.message });
    }
};

exports.deleteSocialLink = async (req, res) => {
    try {
        // Encuentra la configuración según el dominio en el header
        const config = await ConfigModel.findOne({ domain: req.headers.domain });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuración no encontrada' });
        }

        // Encuentra el índice del enlace social según el ID proporcionado en la URL
        const socialLinkIndex = config.social_links.findIndex(link => link._id.toString() === req.params.linkId);
        if (socialLinkIndex === -1) {
            return res.status(404).json({ status: false, message: 'Enlace social no encontrado' });
        }

        // Elimina el enlace social de la lista
        config.social_links.splice(socialLinkIndex, 1);

        // Guarda los cambios en la configuración
        await config.save();

        // Retorna una respuesta exitosa con la lista actualizada de enlaces sociales
        res.status(200).json(config.social_links);
    } catch (err) {
        // En caso de error, retorna un mensaje de error
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateTheme = async (req, res) => {
    try {
        const { theme } = req.body;

        if (!theme) {
            return res.status(400).json({ status: false, message: 'Theme field is required' });
        }

        const config = await ConfigModel.findOneAndUpdate({ domain: req.domain }, { theme }, { new: true, upsert: true });
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        res.status(200).json({ status: true, message: 'Theme updated successfully' });
    } catch (err) {
        res.status(500).json({ status: false, message: err.message });
    }
};

exports.updateStorefrontAppearance = async (req, res) => {
    try {
        const appearance = normalizeStorefrontAppearance(req.body?.appearance);
        if (!appearance) {
            return res.status(400).json({ status: false, message: 'La apariencia del catálogo no es válida.' });
        }

        const config = await ConfigModel.findOneAndUpdate(
            { domain: req.domain },
            { storefront_appearance: appearance },
            { new: true, upsert: false },
        );
        if (!config) {
            return res.status(404).json({ status: false, message: 'Configuration not found' });
        }

        return res.status(200).json({
            status: true,
            message: 'Apariencia del catálogo actualizada.',
            data: config.storefront_appearance,
        });
    } catch (error) {
        return res.status(500).json({ status: false, message: error.message });
    }
};

function normalizeStorefrontAppearance(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

    const background = value.background && typeof value.background === 'object' && !Array.isArray(value.background)
        ? value.background
        : {};
    const backgroundType = ['solid', 'gradient', 'image'].includes(background.type) ? background.type : 'solid';
    const accessories = Array.isArray(value.accessories) ? value.accessories : [];

    return {
        background: {
            type: backgroundType,
            solid_color: cleanColor(background.solid_color, '#F8FAFC'),
            gradient_from: cleanColor(background.gradient_from, '#FFF7ED'),
            gradient_to: cleanColor(background.gradient_to, '#F1F5F9'),
            gradient_angle: clampNumber(background.gradient_angle, 0, 360, 135),
            image_url: cleanText(background.image_url, 2_000),
            image_opacity: clampNumber(background.image_opacity, 0, 1, 1),
            image_fit: ['cover', 'contain', 'auto'].includes(background.image_fit) ? background.image_fit : 'cover',
            image_repeat: ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'].includes(background.image_repeat) ? background.image_repeat : 'no-repeat',
            image_position: ['top', 'center', 'bottom'].includes(background.image_position) ? background.image_position : 'center',
        },
        accessories: accessories.slice(0, 20).map((item, index) => ({
            id: cleanText(item?.id, 80) || `accessory-${Date.now()}-${index}`,
            name: cleanText(item?.name, 100) || 'Accesorio',
            kind: ['bat', 'pumpkin', 'image'].includes(item?.kind) ? item.kind : 'image',
            image_url: cleanText(item?.image_url, 2_000),
            placement: ['top-left', 'top-right', 'near-logo', 'bottom-left', 'bottom-right'].includes(item?.placement) ? item.placement : 'top-right',
            size: ['small', 'medium', 'large'].includes(item?.size) ? item.size : 'medium',
            animation: ['none', 'float', 'fly'].includes(item?.animation) ? item.animation : 'none',
            is_active: item?.is_active !== false,
        })),
    };
}

function cleanText(value, maximumLength) {
    return typeof value === 'string' ? value.trim().slice(0, maximumLength) : '';
}

function cleanColor(value, fallback) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : fallback;
}

function clampNumber(value, minimum, maximum, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(Math.max(number, minimum), maximum) : fallback;
}

exports.updateWhatsappHome = async (req, res) => {
    try {
        const domain = req.headers["domain"];
        if (!domain) {
            return res.status(400).json({ message: "El dominio es requerido en el header 'x-domain'." });
        }

        const { number, message_custom, isActive } = req.body;
        if (!number || !message_custom) {
            return res.status(400).json({ message: "Número y mensaje personalizado son requeridos." });
        }

        const updatedConfig = await ConfigModel.findOneAndUpdate(
            { domain },
            { whatsapp_home: { number, message_custom, isActive } },
            { new: true }
        );

        if (!updatedConfig) {
            return res.status(404).json({ message: "Configuración no encontrada para el dominio proporcionado." });
        }

        res.json({ message: "WhatsApp Home actualizado con éxito", data: updatedConfig.whatsapp_home });
    } catch (error) {
        console.error("Error al actualizar WhatsApp Home:", error);
        res.status(500).json({ message: "Error interno del servidor" });
    }
};
