#!/usr/bin/env bash
set -euo pipefail

for function_name in bot-webhook check-closures news-digest; do
  npx --yes esbuild@0.25.0 \
    "supabase/functions/${function_name}/index.ts" \
    --bundle \
    --platform=neutral \
    --format=esm \
    --external:npm:* \
    --minify \
    --outfile="supabase/functions/${function_name}/index.bundle.js"
done
