# Chatbot web por tienda

## Variables de entorno

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `CHATBOT_SECRET` | Sí (mínimo 32 caracteres) | Cifra las claves de los proveedores de IA. Si cambia, hay que volver a escribir las claves. |
| `PLATFORM_ADMIN_KEY` | Sí para recargas (mínimo 32 caracteres) | Clave de la plataforma. Nunca se entrega al cliente. |
| `CHATBOT_CREDIT_PACKAGES` | No | Paquetes en venta, en JSON: `[{"credits":1000,"price":29,"currency":"S/"}]`. |
| `CHATBOT_SALES_WHATSAPP` | No | Número al que el cliente pide más créditos desde el panel. |
| `TRUST_PROXY` | Detrás de un proxy | `1` para que el límite por visitante use la IP real. |
| `CHATBOT_PRODUCTS_URL` | No | API de productos. Por defecto `https://api-products.creceidea.pe/api/products`. |
| `CHATBOT_AUTH_DOMAINS_URL` | No | Comprueba que la tienda sea del usuario. Por defecto `https://api-domain.creceidea.pe/domains/my/domain`. |

## Rutas (`/api/chatbot`, cabecera `domain`)

| Ruta | Acceso |
| --- | --- |
| `GET/PUT /settings` (datos del bot y consumo) | Token del panel (`Authorization: Bearer`) |
| `GET /public/info`, `POST /public/chat` | Público, con límite por visitante y por día |
| `GET /widget.js`, `GET /demo?domain=` | Público |
| `GET/PUT /admin/ai`, `POST /admin/ai/models` | Plataforma (`x-admin-key`): IA general |
| `GET/PUT /admin/store`, `POST /admin/recharge` | Plataforma: habilitación, cupos y recargas por tienda |

La IA es de Creceidea y común a todas las tiendas. El cliente solo edita los datos de su bot, y solo si la plataforma habilitó su tienda.

## Instalar en una tienda

```html
<script src="https://api-configuration.creceidea.pe/api/chatbot/widget.js" data-domain="mitienda.pe" defer></script>
```

## Al desplegar

- Definir `CHATBOT_SECRET` en el servidor.
- Si la API está detrás de un proxy, definir `TRUST_PROXY=1`; si no, el límite por visitante se comparte entre todos.
- Los límites y las pausas viven en memoria: con varias instancias, cada una lleva su propia cuenta.

## Cupo y créditos

- Cada tienda (dominio) tiene 2500 respuestas con IA al mes; no se acumulan. El cupo de cada tienda se cambia desde el administrador de plataforma.
- Al agotarlas se usan los créditos comprados, que no vencen.
- No se descuentan saludos, despedidas ni consultas que fallan.
- Registrar una compra ya cobrada: `node scripts/chatbot-recarga.js mitienda.pe 1000 29 OPERACION-123`. La misma referencia no suma dos veces.

## Acciones de navegación

`POST /public/chat` puede devolver `action: { type: "navigate", path, label }`. Se deciden en `services/chatbot/actions.js`, sin IA: búsqueda de productos, ficha de un producto, carrito, catálogo, inicio y libro de reclamaciones. La tienda navega sola. Si el mensaje solo pide ver algo o nombra un producto, no descuenta cupo; si además pregunta algo, responde la IA y también navega. `collapse` indica que en el teléfono conviene cerrar el chat.
