#!/usr/bin/env bash
# Renders the PNG app icons from icons/icon.svg using headless Chrome.
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME=${CHROME:-google-chrome}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
SVG=$(cat icons/icon.svg)

render() { # name size mode(any|full)
  local name=$1 size=$2 mode=$3 inner
  if [ "$mode" = full ]; then
    # full-bleed background, artwork inside the maskable safe zone
    inner="<div style=\"width:${size}px;height:${size}px;background:radial-gradient(circle at 50% 45%,#2a9160,#14553a 70%);display:flex;align-items:center;justify-content:center\"><div style=\"width:78%;height:78%\">${SVG//rx=\"112\"/rx=\"0\" opacity=\"0\"}</div></div>"
  else
    inner="<div style=\"width:${size}px;height:${size}px\">${SVG}</div>"
  fi
  printf '<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent}svg{width:100%%;height:100%%;display:block}</style></head><body>%s</body></html>' "$inner" > "$TMP/$name.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --window-size="$size,$size" --screenshot="$PWD/icons/$name.png" "file://$TMP/$name.html" 2>/dev/null
}

render icon-192 192 any
render icon-512 512 any
render maskable-512 512 full
render apple-touch-icon 180 full
ls -l icons
