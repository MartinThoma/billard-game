#!/usr/bin/env bash
# Builds the deployable site into _site/ and stamps version and build id.
#   BUILD  unique id of this build (default: short git commit hash)
#   OUT    output directory (default: _site)
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=${OUT:-_site}
VERSION=$(tr -d '[:space:]' < VERSION)
BUILD=${BUILD:-$(git rev-parse --short=8 HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}
# Uncommitted changes must not reuse the id of the last commit.
if [ -z "${CI:-}" ] && ! git diff --quiet HEAD -- 2>/dev/null; then
  BUILD="$BUILD-dirty$(date -u +%H%M%S)"
fi
DATE=$(git log -1 --format=%cd --date=format:%Y-%m-%d 2>/dev/null || date -u +%Y-%m-%d)

rm -rf "$OUT"
mkdir -p "$OUT"
cp -r index.html sw.js manifest.webmanifest version.json css js icons "$OUT/"
touch "$OUT/.nojekyll"

for f in "$OUT/index.html" "$OUT/version.json" "$OUT/js/version.js"; do
  sed -i.bak -e "s/__VERSION__/$VERSION/g" -e "s/__BUILD__/$BUILD/g" -e "s/__DATE__/$DATE/g" "$f"
  rm "$f.bak"
done

if grep -rq "__BUILD__\|__VERSION__" "$OUT/index.html" "$OUT/version.json" "$OUT/js/version.js"; then
  echo "placeholder left in build output" >&2
  exit 1
fi
echo "Built version $VERSION (build $BUILD, $DATE) into $OUT/"
