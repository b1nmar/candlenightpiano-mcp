#!/bin/sh
# Builds the ChatGPT plugin ZIP (plugin.json at the root). Fill demo_recording_url first.
set -e
cd "$(dirname "$0")"
grep -q REPLACE_WITH_DEMO_VIDEO_URL plugin.json && echo "⚠️  demo_recording_url is still a placeholder" >&2
rm -f ../candle-night-piano-chatgpt.zip
zip -q -r ../candle-night-piano-chatgpt.zip plugin.json mcp.json assets
echo "Built $(cd .. && pwd)/candle-night-piano-chatgpt.zip"
