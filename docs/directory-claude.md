# Solicitud al directorio de conectores de Claude

Portal: https://claude.ai/directory/manage → *Submit new* → *MCP connector*. Dudas de revisión: mcp-review@anthropic.com.
Los textos van en inglés (el directorio es global). Límites entre paréntesis.

## Connection

- **Server URL:** `https://mcp.candlenightpiano.com/mcp` (Streamable HTTP)
- **Authentication:** none (public data; booking requests are identified by booking ID + the client's email)

## Listing

- **Server name** (≤100): `Candle Night Piano`
- **One-liner** (≤200): `Check the rates and live availability of Barcelona pianist Litus Piano, get an exact quote and request a booking for candlelit concerts, events or residencies.`
- **Description** (≤2000):

  > Candle Night Piano is the official connector of Litus Piano, a pianist based in Barcelona who performs across
  > Spain and Europe. Ask Claude to find a pianist for a wedding, a corporate dinner, a hotel lounge or a candlelit
  > concert, and it can answer with real data instead of guesses:
  >
  > - Services and rates: the 45-minute candlelit show, live piano ambience, piano by the hour and resident pianist
  >   sessions, with travel fees by zone, working hours and the cancellation policy.
  > - Live availability: free dates and start times read from the artist's own calendar (Europe/Madrid).
  > - Exact quotes: a deterministic breakdown of performance fee, travel, deposit and balance.
  > - Booking requests: once the client confirms the details and accepts the cancellation policy, Claude can file a
  >   non-binding request that holds the date for 48 hours. The artist is notified and the client receives a link to
  >   the artist's own SumUp payment page to pay a deposit that confirms the date. The connector never handles card
  >   data and never charges anything by itself.
  > - Status and cancellation of unpaid requests.
  >
  > No account or sign-in is needed. Only the contact details the client chooses to give for a booking request are
  > stored, and they are deleted or anonymised automatically (see the privacy policy).
- **Categories** (1–5): Lifestyle / Entertainment · Events · Productivity (elegir los más parecidos que ofrezca el portal)
- **Documentation URL:** https://mcp.candlenightpiano.com/
- **Privacy policy URL:** https://mcp.candlenightpiano.com/privacy
- **Terms:** https://mcp.candlenightpiano.com/terms
- **Support contact:** https://candlenightpiano.com/#reserva (si pide email: decidir cuál; la web no publica el email en claro)
- **Icon:** https://mcp.candlenightpiano.com/icon.png (512×512) · fichero `public/icon.png`
- **URL slug** (permanente): `candle-night-piano`

## Use cases / example prompts

1. "Is Litus Piano free on a Saturday evening in May for a wedding in Sitges? How much would it cost?"
2. "We need live background piano for a corporate dinner in Barcelona on 12 March, 2 hours from 20:00. Give me a quote."
3. "Find a free Friday in February for a 45-minute candlelit concert in Girona and book it for me." (Claude asks for
   the contact details and the acceptance of the cancellation policy before calling `request_booking`)
4. "Our hotel wants a resident pianist every Thursday at 19:00 for six weeks starting in April. Is that possible and
   what's the total?"
5. "What's the status of booking CNP-XXXXXXXXXX for anna@example.com?" / "Cancel it, we found another date."

## Company / contact

- **Company name:** Litus Piano (artista individual)
- **Website:** https://candlenightpiano.com
- **Primary contact:** el titular de la cuenta de Claude personal con la que se envía

## Data handling

- Own API (Cloudflare Worker) that calls Google Calendar (artist's calendar) and SumUp (artist's merchant account).
- No health data, no sponsored content, no conversation data collected beyond tool arguments.

## Tools (title + annotations, all explicit)

| Tool | Title | readOnly | destructive | openWorld |
|---|---|---|---|---|
| get_artist_info | Get artist info | true | false | false |
| get_media | Get photos and demo video | true | false | false |
| list_services_and_rates | List services and rates | true | false | false |
| check_availability | Check availability | true | false | false |
| quote_performance | Quote a performance | true | false | false |
| request_booking | Request a booking | false | false | true |
| get_booking_status | Get booking status | true | false | false |
| cancel_booking_request | Cancel a booking request | false | true | true |

## Test & launch

Probado el 19-dic-2026 de punta a punta contra producción (calendario real, SumUp sandbox): `test/smoke.mjs` y una
reserva real con pago de prueba que confirmó la fecha por webhook + Workflow.

## Punto a aclarar antes de enviar (política «financial transactions»)

Los usos no admitidos incluyen «transfer money, cryptocurrency, or other financial assets». El conector no transfiere
dinero: crea una solicitud de reserva y devuelve el enlace a la página de pago del propio comerciante (SumUp Hosted
Checkout) para una señal de 100 € por un servicio; el usuario paga allí, fuera de Claude. Borrador de consulta a
mcp-review@anthropic.com:

> Subject: Pre-submission question: booking connector that returns a merchant payment link
>
> Hello, I'm about to submit "Candle Night Piano" (https://mcp.candlenightpiano.com/mcp), an authless remote MCP
> server for a self-employed pianist. Read-only tools return rates, live availability and quotes. One write tool,
> request_booking, holds a date for 48 hours and returns a link to the artist's own SumUp hosted checkout page, where
> the client pays a 100 EUR deposit for the performance. The connector never handles card data, never moves money
> itself and never charges without the user completing payment on SumUp's page. Does this fall under the
> "financial transactions" restriction, or is it acceptable? If not, would a version that only files the request
> (and the artist sends the payment link personally) be acceptable?
> Thank you.

## Sello «Verified» (pendiente, a partir del 15-ene-2027)

Publicado como *community connector* el 22-dic-2026. «Verified» no se solicita con formulario: Anthropic escala solo los
conectores que su sistema ve muy útiles (revisión manual, prueban cada herramienta), pero se puede pedir respondiendo al
email de aprobación o escribiendo a directory@anthropic.com. Decidido esperar a mediados de enero para tener uso en el
panel (claude.ai/directory/manage/candle-night-piano → Uso) y citar cifras si las hay. Borrador:

> Subject: Verified review request – Candle Night Piano (candle-night-piano)
>
> Hello Directory team,
>
> Thank you for approving Candle Night Piano as a community connector. I'd like to ask for a Verified review.
>
> It's an authless remote MCP server for a self-employed pianist in Barcelona: live availability from the artist's own
> calendar, exact quotes, and booking requests that hold a date for 48 hours. All 8 tools carry titles and
> read-only/destructive annotations.
>
> The only write path, request_booking, returns a link to the artist's own SumUp hosted checkout for a 100 EUR deposit;
> the connector never moves money or handles card data, and unpaid requests expire on their own or can be cancelled
> with cancel_booking_request. Reviewers can test it end to end with any name and email (please don't pay the deposit).
>
> Listing: https://claude.ai/directory/connectors/candle-night-piano
> Server: https://mcp.candlenightpiano.com/mcp
>
> Happy to provide anything else you need.
>
> Best regards,
> Litus Piano
