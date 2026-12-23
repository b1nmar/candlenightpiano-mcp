# CLAUDE.md — MCP de reservas de Litus Piano (Candle Night Piano)

Contexto para retomar el proyecto sin leer conversaciones anteriores. **Responder siempre en español.**

## Qué es

Servidor MCP público para que cualquiera, desde Claude, ChatGPT o cualquier cliente MCP, consulte las tarifas y la
disponibilidad de **Litus Piano** (pianista de Barcelona, web https://candlenightpiano.com) y contrate actuaciones
pagando una señal con SumUp. Lo pidió Litus el 19-dic-2026. Arranca del spec
`docs/spec-comercio-agentico.md` del repo de la web, que estaba bloqueado por decisiones de negocio ya tomadas.

- **Producción:** `https://mcp.candlenightpiano.com/mcp` (canal Claude/genérico) y
  `https://mcp.candlenightpiano.com/chatgpt/mcp` (canal ChatGPT, sin enlace de pago). Página de ayuda `/`, `/privacy`,
  `/terms`, iconos `/icon.png` `/icon.svg` `/favicon.ico` (carpeta `public/`, assets estáticos del Worker).
- **Repo:** público `b1nmar/candlenightpiano-mcp` (esta carpeta). La web es otro repo, `b1nmar/LitusPiano` (**privado** desde el 22-dic-2026), clonado en
  `_web/` (ignorado por git; tiene su propio `CLAUDE.md`). Versión actual: **v1.3.0**.

## Reglas de negocio (fuente de verdad: `src/config.ts`)

Decididas por Litus el 19-dic-2026. Cambiar un precio u horario = editar `src/config.ts` + `npm run deploy` (+ JSON-LD
de `_web/index.html` y `_web/llms.txt` si cambian precios/horario/servicios).

- Servicios: Candle Night 300 €/45 min · ambiente sin velas 200 €/45 min · por horas 180 €/h (1–4 h, tramos de 0,5) ·
  pianista residente 150 €/sesión de 1 h. El cliente pone piano (y velas/sala oscura en Candle Night), **salvo en la
  residencia**.
- **Pianista residente con piano incluido** (el servicio que Litus quiere potenciar; decidido el 19-dic-2026): Litus
  instala su piano de cola digital negro lacado (135 cm de ancho, 1 m de fondo; 3 altavoces, sin PA en salas
  pequeñas/medianas) en el hotel/local y se queda allí mientras dure. Sin coste de piano ni de traslado (ida y vuelta;
  gratis en BCN ciudad, incluido en el desplazamiento fuera). Compromiso mínimo **2 sesiones al mes**, sin permanencia:
  cualquiera de las partes lo deja cuando quiera. El local pone enchufe y, solo en espacios grandes, PA. Opción con el
  piano del local al mismo precio. «Plazas limitadas» (hay un solo piano: **no explicar el motivo en público**).
  Reserva por MCP = primer bloque de 2–12 sesiones, `every_weeks` 1 o 2 (por defecto 2), `piano` litus|venue.
  Las condiciones sin compromiso que se ofrecieron a un hotel concreto son exclusivas: no publicarlas.
- Desplazamiento por franjas (por sesión en residencias): BCN ciudad 0 · provincia BCN +40 · resto Cataluña +90 ·
  resto España +200 + alojamiento · Europa a presupuesto.
- Horario Europe/Madrid: L–V 18–23, S–D y **festivos** 11–23 (13 fijos + Viernes Santo, Lunes de Pascua y Segona Pasqua
  calculados por año). Antelación mínima 3 días, máx. 365, 1 actuación/día, 60 min de margen antes y después.
- Señal fija 100 € (descontable). Pre-reserva no vinculante 48 h. Cancelación: reembolso si >30 días o si cancela Litus.
- IVA: «más IVA aplicable» (no se calcula). Repertorio incluye villancicos (confirmado por Litus).
- Tardes del 25 y 26-dic-2026 solo desde 17:30: Litus tiene tiempo personal reservado en su calendario (correcto).

## Arquitectura

Cloudflare Worker (TypeScript, `@modelcontextprotocol/sdk` 1.32 con `WebStandardStreamableHTTPServerTransport`,
stateless, sin auth, `CfWorkerJsonSchemaValidator`). Ficheros: `src/config.ts` (reglas), `src/logic.ts` (precios,
disponibilidad, ciclo de vida), `src/tools.ts` (8 herramientas con title + annotations), `src/index.ts` (rutas),
`src/workflow.ts`, `src/google.ts`, `src/sumup.ts`, `src/pages.ts`, `src/time.ts`, `src/notify.ts` (sin uso en prod).

- **Event driven, sin cron ni polling** (preferencia de Litus): un Cloudflare Workflow `BookingFlow` por reserva
  espera `waitForEvent` (webhook de SumUp `/sumup/webhook`, página `/paid/<id>`, consulta de estado o cancelación lo
  despiertan con `pokeBooking`) con timeout hasta la caducidad de 48 h; luego duerme hasta la purga de datos
  (30 días si no pagó, anonimiza 12 meses tras la actuación si confirmada).
- **Google Calendar** con cuenta de servicio `mcp-reservas@candlenightpiano-mcp.iam.gserviceaccount.com` (proyecto GCP
  `candlenightpiano-mcp`): escribe en el calendario **«Actuaciones»** (permiso «Make changes and see
  all event details»; eventos amarillos ⏳ PENDIENTE → verdes ✅ CONFIRMADA) y lee solo libre/ocupado del principal
  «Litus P». Los bloqueos personales de Litus (eventos «Ocupado») también restan disponibilidad.
- **Avisos a Litus**: los emails nativos de Google Calendar (en «Actuaciones» → Otras notificaciones: nuevos, cambiados
  y cancelados por email). La descripción del evento lleva el enlace de pago de la señal.
- **Emails al cliente** (`src/mail.ts`, textos en `src/mail-i18n.ts`, 10 idiomas): al reservar, recordatorio 12 h antes de caducar,
  al pagar y al caducar. Los envía el Workflow de cada reserva con **Resend** (plan gratis), desde `NOTIFY_FROM`, con respuesta a
  `CLIENT_REPLY_TO`. Sin el secreto `RESEND_API_KEY` no sale ninguno. El canal ChatGPT no los recibe. Nada de lo que escribe el
  visitante entra en el email, salvo nombre y ciudad si son solo letras (evita que lo usen para spam). Prueba: `node test/mail.mjs`.
- **SumUp REAL** (comercio `MAKNHZN2`, clave «MCP Candle Night Piano») con Hosted Checkout; existe además un entorno de
  prueba `M5S35SEG` con su clave «Test MCP…» (ya no se usa).
- **Canal ChatGPT** (`/chatgpt/mcp`): mismas herramientas, pero `request_booking` y `get_booking_status` no devuelven el
  enlace de pago (OpenAI prohíbe vender servicios y enlazar a checkout); Litus lo reenvía desde el email de Google.
- D1 `candlenightpiano-mcp` (id en `wrangler.jsonc`): `schema.sql` + `migrations/`.
- **Service binding `SITE`** → Worker de la web `candlenightpiano-site`: `get_media` lee por ahí las fotos que incrusta.
  Un Worker no puede pedir por la URL pública otro Worker de la misma cuenta (fallaba en silencio desde que la web pasó
  a Worker el 19-dic; arreglado el 22-dic). Si se renombra el Worker de la web, cambiar `services` en `wrangler.jsonc`.

## Páginas en vivo y descubrimiento por agentes (v1.2.0, 19-dic-2026)

Para asistentes que **navegan** sin tener el MCP instalado (ChatGPT, Claude, Grok, Perplexity, Gemini): `src/web.ts`.
- `/availability` (`/disponibilidad`): fechas libres en vivo (60 días, `?service=&hours=&from=&to=`), con enlace
  «Book» prerrellenado por día. Caché de 5 min en el edge (no martillear Google). `/quote` (`/presupuesto`).
- **Página de reserva para personas: `https://candlenightpiano.com/reservar/`** (repo de la web: `reservar/index.html`,
  `assets/js/reservar.js`, `assets/js/reservar-i18n.js`, `assets/css/reservar.css`). Cuatro pasos, 10 idiomas, fecha guardada
  15 min con cuenta atrás; `?ref=CNP-…` enseña una reserva (vuelta de SumUp y enlace para pagar más tarde). Usa tres rutas de
  este Worker: `POST /api/hold` y `POST /api/book` (solo con `Origin` = `SITE_URL`) y `GET /api/booking/<id>` (sin datos de contacto).
  Los bloqueos viven en la tabla `holds` (D1), caducan al comparar la hora, sin cron, y restan en `loadBusy`, o sea también en el
  conector MCP. Reglas en `BOOKING_RULES` (`form_hold_minutes`, `max_holds_*`).
- `/book` (`/reservar`): con JavaScript lleva a esa página; sin él, o con `?plain=1`, formulario web simple para asistentes → `requestBooking(..., "web")` → página con botón de pago SumUp. Canal
  `web` en D1 y en el evento del calendario. Honeypot `website`; mismos límites antiabuso.
- `/api/availability`, `/api/quote` (JSON, CORS abierto), `/openapi.json`.
- Todas las páginas responden en Markdown con `Accept: text/markdown` (`/`, `/availability`, `/quote`) y llevan
  cabecera `Link` (api-catalog, ai-catalog, service-desc, service-doc, describedby) y `Vary: Accept`.
- Descubrimiento (`src/agent.ts`): `/robots.txt` (Content-Signal todo `yes`, Agentmap), `/sitemap.xml`, `/llms.txt`,
  `/mcp/server-card` (SEP-2127; también `/.well-known/mcp/server-card.json` y `/.well-known/mcp.json`),
  `/.well-known/ai-catalog.json` (ARD), `/.well-known/api-catalog` (RFC 9727), `/.well-known/agent-skills/index.json`
  + `book-litus-piano/SKILL.md` (digest calculado al vuelo).
- Cloudflare Agent Readiness (`curl -X POST https://isitagentready.com/api/scan -H 'Content-Type: application/json'
  -d '{"url":"https://mcp.candlenightpiano.com"}'`): **nivel 4/5** (antes 0). El 5 pediría OAuth/A2A/Web Bot Auth: no
  aplica a un servidor sin login. La web también está en **nivel 4** desde el 19-dic-2026 (ver abajo).

## Web candlenightpiano.com: Worker `candlenightpiano-site` (vive en el repo de la web)

Desde el 19-dic-2026 la web **ya no está en GitHub Pages**: la sirve el Worker `candlenightpiano-site` con Static
Assets, cuyo código y config están en el repo de la web (`_web/wrangler.jsonc`, `_web/worker/index.ts`; ver su
`CLAUDE.md`). Despliega en cada push a `main` con Workers Builds (`npm run deploy` = `wrangler deploy` + IndexNow).
Añade `Link` + `Vary: Accept`, negociación Markdown, `/.well-known/api-catalog` (copia la del MCP), www→apex,
http→https y rangos de bytes para el vídeo. La carpeta `site/` de este repo (el Worker que iba delante de Pages) se
retiró. Los registros DNS de la web siguen **proxied** (SSL «Full»); sin proxy, el Worker no actúa.
AI Crawl Control: ningún bot bloqueado y «Bot Preference Sync» apagado (no tocar: reescribiría robots.txt).

## Secretos (Cloudflare, `npx wrangler secret put NAME`)

`GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_CALENDAR_ID` (Actuaciones), `GOOGLE_BUSY_CALENDAR_IDS` (principal),
`SUMUP_API_KEY`, `SUMUP_MERCHANT_CODE`, `RESEND_API_KEY`, `CLIENT_REPLY_TO`. Las claves las teclea Litus; nunca en el repo ni en el chat.
`secrets/` (ignorado por git, 700): clave JSON de la cuenta de servicio, `calendar-id.txt` (ID de Actuaciones) y clave
ed25519 del registro MCP.

## Comandos

```bash
npm install
npx wrangler d1 execute candlenightpiano-mcp --local --file schema.sql   # tras rm -rf .wrangler/state
npm run dev -- --port 8790                     # la web local va en 8787 y espera el MCP en 8790. .dev.vars: SITE_URL=http://localhost:8787, ALLOW_NO_CALENDAR, FAKE_PAYMENTS (DEV_HOLD_SECONDS=60 para probar caducidad)
node test/smoke.mjs http://localhost:8787/mcp                 # completo (crea reservas fake)
node test/smoke.mjs https://mcp.candlenightpiano.com/mcp --read-only   # producción (también /chatgpt/mcp)
node test/web-booking.mjs http://localhost:8790 http://localhost:8787   # bloqueo de 15 min + /api/book, solo en local
node scripts/call.mjs <url> <tool> '<json>'   # llamar a una herramienta como cliente
node scripts/gcal.mjs selftest | delete <eventId>             # comprobar/limpiar el calendario Actuaciones
npm run deploy
```

Probar `request_booking` en producción crea evento y checkout REALES: cancelar justo después con
`cancel_booking_request` (desactiva el enlace) y, si hace falta, borrar filas D1 y
`npx wrangler workflows instances terminate candlenightpiano-booking <id>`.

`wrangler login` caduca a los ~2 min: lanzarlo con `--browser=false` y abrir la URL en el navegador del propietario
(cómo se entra en la cuenta de Cloudflare: en la memoria privada de Claude, no aquí).

## Publicación

- **Registro oficial MCP:** `com.candlenightpiano/booking` v1.3.0, verificado por dominio (clave pública en
  `https://candlenightpiano.com/.well-known/mcp-registry-auth`). Nueva versión: subir `version` en `server.json` y
  `mcp-publisher login http --domain candlenightpiano.com --private-key-file secrets/mcp-registry-ed25519.hex && mcp-publisher publish`.
  Ojo: el buscador de Plugins de claude.ai **no** consulta este registro.
- **Web** (v1.9.0 de `b1nmar/LitusPiano`): sección «Reserva con tu asistente de IA» (10 idiomas), JSON-LD, `llms.txt`,
  `robots.txt`, `sitemap.xml`.
- **Directorio de Claude:** enviado el 22-dic-2026 desde la cuenta «Litus Piano» (Pro de prueba con un pase de
  invitado), **aprobado el mismo día como «community connector» (revisión automática) y publicado**. Ficha pública:
  `https://claude.ai/directory/connectors/candle-night-piano` (tarda hasta 1 h en aparecer). Gestión: `https://claude.ai/directory/manage/candle-night-piano` (slug `candle-night-piano`,
  sin autenticación, categorías Productivity · Media & Entertainment · Travel · Creative). Respuestas de Anthropic al
  email de esa cuenta. Textos usados en `docs/directory-claude.md`. El formulario pide `annotations.title` en cada
  herramienta (añadido el 22-dic). Ojo: al volver al paso «Origen» se puso solo «Always required + OAuth»; revisar que
  quede «Ninguna» antes de enviar cualquier cambio.
- **ChatGPT:** plugin `candle-night-piano` v1.0.2 **en revisión desde el 23-dic-2026** (https://platform.openai.com/plugins, cuenta de Litus
  Piano). Paquete en `chatgpt/` (`build.sh` hace el ZIP), vídeo en `public/review/` (lo sirve `src/video.ts` por tramos), token de dominio en
  `OPENAI_APPS_CHALLENGE` (`wrangler.jsonc`, es público). Requisitos, riesgo de rechazo y qué hacer con la respuesta: `docs/chatgpt-directory.md`.

## Pendientes (al 23-dic-2026)

1. Verificar por vídeo el Perfil de Empresa en Google (creado; sin verificar no sale en Maps). Detalle en `_web/docs/seo-ia.md`.
2. Resto de perfiles fuera de la web: Bodas.net completo (22-dic; Claude saca de ahí a los pianistas de BCN
   ante una pregunta genérica), GigHeaven activa desde el 23-dic, Eventzone publicada
   (https://eventzone.es/litus-piano), Artistealo publicada el 23-dic (https://www.artistealo.com/profesional/litus-piano/) (Zankyou ya no existe: redirige a
   Bodas.net). Faltan Apple Business Connect, Bing Places y las bios de YouTube/TikTok.
3. Directorio de Claude: publicado el 22-dic-2026 («community»). **Hacia el 15-ene-2027: mirar el panel de Uso y pedir el
   sello «Verified»** (borrador y contexto en `docs/directory-claude.md`); revisar también Search Console → Rendimiento. **Cancelar el Pro de prueba de «Litus Piano»
   (Ajustes → Facturación) antes del 28-dic-2026**; si los revisores llegan a reservar, sus pruebas caducan solas en 48 h.
4. ChatGPT: en revisión desde el 23-dic-2026. Si lo aprueban, pulsar «Publish plugin»; si no, ver `docs/chatgpt-directory.md`.
5. IndexNow comprobado el 22-dic-2026 (56 avisos en Bing Webmaster Tools). Estado de Google, Bing y Brave en
   `_web/docs/seo-ia.md`: en Google ya sale la web; en Brave Search (y en la búsqueda de Claude), todavía no.
6. Sin comprobar si en Workers Builds quedó desactivado «Builds for non-production branches» (las ramas `release/*`
   solo subirían versiones de vista previa, sin efecto con `preview_urls: false`).

**Bloqueo de LaLiga**: durante los partidos los operadores españoles bloquean IP compartidas de Cloudflare; la web y el
MCP no abren desde España en esos operadores (sí desde fuera y para los bots de IA). Decidido aceptarlo. Antes de
depurar un «no carga» en fin de semana, mirar https://hayahora.futbol.
