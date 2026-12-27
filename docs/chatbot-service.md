# Chatbot como servicio aparte (Plesk)

Mismo repositorio que la API de configuración, en su propio subdominio y carpeta. Arranca con `chatbot.js`.

## De dónde salen los datos

| Dato | Origen |
|---|---|
| Configuración de la tienda, ajustes del bot, conversaciones, consumo, descuentos | MongoDB, conexión directa (la misma base) |
| Productos, precios y stock | API de productos, por HTTP con la cabecera `domain`; caché de 5 min (15 s en el buscador del dueño) |
| Comprobar que el dueño tiene acceso a la tienda | API de dominios, con el token del panel; caché de 2 min |
| Respuestas de IA | Groq, Gemini, OpenRouter, Cerebras o Mistral, según las claves configuradas |
| Avisos | API de Telegram |
| Ciudad del visitante | Base local `fast-geoip`, sin llamadas externas |

El carrito vive en el navegador del cliente; el chatbot no crea pedidos.

## Desplegar

Requiere Node 18 o superior.

1. Crear el subdominio (por ejemplo `api-chatbot.creceidea.pe`) y activar su certificado SSL.
2. Clonar el repositorio en su carpeta y ejecutar `npm ci --omit=dev`.
3. Crear el `.env` a partir de `docs/chatbot.env.example`.
4. En Plesk > Node.js: raíz de la aplicación = carpeta del repositorio; raíz del documento = su subcarpeta `public`
   (nunca la carpeta del repositorio: expondría el `.env`); archivo de inicio = `chatbot.js`. No hace falta indicar puerto.
5. Permitir en MongoDB Atlas la IP del servidor, si no lo está.
6. Abrir `https://<subdominio>/api/chatbot/health`: debe responder `{"status":true}`.

## Mantenerlo encendido

Telegram se lee desde este proceso, así que no puede dormirse. En las directivas de Apache del subdominio añadir
`PassengerMinInstances 1` y crear una tarea programada cada 5 minutos:
`curl -fsS https://<subdominio>/api/chatbot/health > /dev/null`. Debe haber un solo proceso del chatbot.

## Cambiar el tráfico

1. Desplegar el chatbot con `CHATBOT_TELEGRAM_POLLING=false` y comprobar `health`.
2. Definir `VITE_CHATBOT_API_URL=https://<subdominio>/api/chatbot` en la tienda, el panel y la plataforma, y volver a compilarlos.
3. Poner `CHATBOT_STANDALONE=true` en la API de configuración y reiniciarla.
4. Quitar `CHATBOT_TELEGRAM_POLLING=false` del chatbot y reiniciarlo.

Para volver atrás: quitar `VITE_CHATBOT_API_URL` y `CHATBOT_STANDALONE`, recompilar y reiniciar; apagar el subdominio.
