# API de plataforma (uso interno)

Requiere `PLATFORM_ADMIN_KEY` (mínimo 32 caracteres) en el servidor. Se envía en la cabecera `x-admin-key` y nunca se entrega a clientes.

| Ruta | Devuelve |
| --- | --- |
| `GET /api/platform/stores` | Tiendas registradas con propietario, productos, pedidos y estado |

Estado: `active` (pedidos en los últimos 30 días), `published` (con productos, sin pedidos recientes), `empty` (sin productos).

`CATALOG_DB` (opcional) indica la base del catálogo; por defecto `catalog-db`.
