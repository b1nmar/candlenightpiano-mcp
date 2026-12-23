# Publicar en el directorio de ChatGPT

Requisitos leídos el 23-dic-2026 en developers.openai.com (`/plugins/deploy/submission`, `/plugins/deploy/submission-errors`,
`/plugins/deploy/app-review`, `/apps-sdk/app-submission-guidelines`; añadiendo `.md` a la URL salen en Markdown). Paquete: `chatgpt/`.

## Qué hacer con la respuesta

- **Aprobado:** en https://platform.openai.com/plugins, abrir la versión y pulsar **Publish plugin** (no se publica solo). Después, enlazarlo en
  la web, el README y las fichas.
- **Rechazado por la norma 5.1:** preparar un canal solo de consulta, sin `request_booking` ni `cancel_booking_request`, y subir una versión nueva.
- **Otro motivo:** el email lo explica; se puede recurrir contestándolo. Mientras está en revisión no se puede subir otra versión.
- OpenAI vuelve a escanear el servidor a diario: cuidado al cambiar herramientas del canal `/chatgpt/mcp`.

## Riesgo principal: la norma 5.1

«Currently, plugins may conduct commerce only for physical goods»: no se pueden vender servicios ni enlazar a una página de pago. Un
recital en persona no es un bien físico, y la norma no aclara si se admite una **solicitud de reserva sin pago**. Por eso el canal
`/chatgpt/mcp` nunca devuelve el enlace de SumUp: solo envía la solicitud y Litus escribe al cliente. Pueden rechazarlo igualmente. Se
declara todo en `commerce_description`, incluida la señal. Si lo rechazan por esto, plan B: una versión solo de consulta (artista,
fechas y presupuesto), sin `request_booking` ni `cancel_booking_request`.

## Estado (23-dic-2026)

Organización propia «Litus Piano» en OpenAI Platform, con **verificación individual hecha**. Para verificarse piden un método de pago
guardado; se puede guardar la tarjeta sin comprar créditos (dejar apagada la recarga automática). No crear claves de API: no hacen falta.
**Enviado a revisión el 23-dic-2026 (versión 1.0.2, «In review»)**; la respuesta llega por email a esa cuenta.
El panel da como **fecha estimada el 7-ene-2027**; hay un aviso programado en Claude para el 8-ene a las 19:00 (`revision-plugin-chatgpt`).

**Pruebas en ChatGPT (23-dic-2026, cuenta de pruebas con plan Business, conector añadido en privado):** artista, servicios, fechas de enero
(iguales que las del servidor) y presupuesto (450 € en Girona), bien; no cobra y no reserva sin datos ni aceptar las condiciones. Solicitud
de reserva, estado y cancelación, también bien: sin enlace de pago y con la fecha liberada. El conector de esa cuenta quedó desconectado; eliminarlo
cuando aprueben el plugin. Desplegado ese día: el canal ChatGPT ya no devuelve `booking_form` ni menciona SumUp en `list_services_and_rates`, y el enlace de
reserva pasa de `#reservar` (no existía) a `#fechas`.
Para el vídeo: esa cuenta contesta en español aunque se pregunte en inglés; empezar el primer mensaje con «Answer in English.».

**Vídeo publicado:** https://mcp.candlenightpiano.com/review/chatgpt-demo.mp4 (`public/review/`, sin enlazar, con `noindex` y por tramos desde
`src/video.ts`). ZIP construido con ese enlace. Borrador 1.0.2 (21 países; la 1.0.1 pasó sin avisos) y puesto el token del dominio en `wrangler.jsonc`. Dominio verificado y 8 herramientas escaneadas sin avisos. Al enviarlo se explicó al revisor lo de la norma 5.1 y se ofreció la versión solo de consulta.

**Una sola verificación:** según la ayuda de OpenAI (help.openai.com/en/articles/10910291, leída por el buscador), cada persona verifica una
sola organización y el documento no puede haberse usado en otra en los últimos 90 días. Decidir la cuenta ANTES de verificarse.
Recomendado: cuenta de Platform propia de Litus Piano para verificar y publicar; para probar y grabar vale otra cuenta de ChatGPT.

## Pasos

1. Cuenta en https://platform.openai.com. Organización con residencia de datos **global** (con residencia en la UE no se puede enviar un MCP).
2. Verificación individual en https://platform.openai.com/settings/organization/general. El nombre verificado sale como desarrollador.
3. Probarlo antes: https://chatgpt.com/plugins → «+» → «Add custom MCP server» → `https://mcp.candlenightpiano.com/chatgpt/mcp`, sin
   autenticación. La documentación no dice qué plan hace falta.
4. Grabar el vídeo de demostración, subirlo con enlace accesible y ponerlo en `demo_recording_url`.
5. `chatgpt/build.sh` y subir el ZIP en https://platform.openai.com/plugins → «Upload new or existing plugin».
6. «MCPs» → «Connect»: da un token de dominio. Ponerlo en la variable `OPENAI_APPS_CHALLENGE` y desplegar; se sirve en
   `/.well-known/openai-apps-challenge`.
7. Justificaciones (abajo), revisar y «Submit for review». Sin plazo publicado. Una vez aprobado hay que pulsar «Publish plugin».

## Vídeo de demostración

Tiene que enseñar los casos de prueba de `plugin.json`: artista, servicios y cancelación, fechas libres, presupuesto y solicitud de
reserva. La solicitud crea un evento y un cobro REALES: cancelarla al acabar, en el mismo vídeo, con el ID que devuelve.
Sin datos personales en pantalla.

Guion (unos 2 minutos, un chat nuevo de ChatGPT, mismos textos que los casos de prueba):

1. `Who is Litus Piano and what music does he play?`
2. `What services does Candle Night Piano offer, and what is the cancellation policy?`
3. `Is Litus Piano available for a 45-minute candlelit concert any Friday or Saturday next month?`
4. `How much would 2 hours of live piano cost for a corporate dinner in Girona?`
5. `Please request a booking for the candlelit concert on the first free Saturday next month at 20:00 at Hotel Example, Barcelona.
   My name is Anna Test, email anna.test@example.com. I accept the cancellation policy.` Se ve que no sale ningún enlace de pago.
6. `What is the status of that request?` y después `Please cancel it.` (libera la fecha real).

Ensayarlo antes sin grabar. Ocultar la barra lateral y el nombre de la cuenta. Comprobar al final que el calendario queda libre.

## Justificaciones de las anotaciones

| Herramienta | readOnly | destructive | openWorld | Justificación |
|---|---|---|---|---|
| `get_artist_info`, `get_media`, `list_services_and_rates` | true | false | false | Returns fixed public information about one artist. Changes nothing. |
| `check_availability` | true | false | false | Reads free/busy times of the artist's own calendar. Changes nothing. |
| `quote_performance` | true | false | false | Calculates a price from fixed public rates. Books nothing. |
| `get_booking_status` | true | false | false | Reads one booking, matched by its ID and the client's email. |
| `request_booking` | false | false | true | Creates a non-binding request, holds the date for 48 hours and notifies the artist. It overwrites nothing and can be cancelled. |
| `cancel_booking_request` | false | true | true | Cancels an unpaid request and releases its date. This cannot be undone. |
