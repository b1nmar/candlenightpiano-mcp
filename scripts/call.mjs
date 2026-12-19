// Calls one tool of the MCP server, as a client would.
//   node scripts/call.mjs <url> <tool> ['<json args>']
//   node scripts/call.mjs https://mcp.candlenightpiano.com/mcp check_availability '{"service":"candle_night","date_from":"2027-05-01","date_to":"2027-05-31"}'
// ⚠️ request_booking against production creates a real calendar event and a real SumUp checkout:
//    cancel it right after with cancel_booking_request.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const [url, tool, json] = process.argv.slice(2);
if (!url || !tool) {
  console.error("usage: node scripts/call.mjs <url> <tool> ['<json args>']");
  process.exit(2);
}
const client = new Client({ name: "call", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
const r = await client.callTool({ name: tool, arguments: json ? JSON.parse(json) : {} });
for (const c of r.content ?? []) console.log(c.type === "text" ? c.text : `[${c.type}]`);
await client.close();
process.exit(r.isError ? 1 : 0);
