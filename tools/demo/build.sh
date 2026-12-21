#!/bin/sh
# Baut die Demo-Seite: tools/demo/dist/boho-demo.js (unminifiziert) + index.html.
set -e
cd "$(dirname "$0")"
mkdir -p dist
../../node_modules/.bin/esbuild entry.ts --bundle --format=iife --global-name=Boho --platform=browser \
  --target=es2022 --conditions=source --legal-comments=none --outfile=dist/boho-demo.js --log-level=warning
cp index.html dist/index.html
echo "Demo gebaut: $(pwd)/dist"
