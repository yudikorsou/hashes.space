#!/bin/sh
# Copies the public part of this (private) repository into a clone of the public store repository
# (yudikorsou/blockexplorer): the six Umbrel apps, the store file, the page the site loads, the coin icons,
# the licence and the public README. Everything else (the ASIC dashboard, the page sources, the history) stays here.
# Usage: tools/publish-public.sh /path/to/blockexplorer   (then commit and push there)
set -eu
SRC="$(cd "$(dirname "$0")/.." && pwd)"; DST="${1:?path of the public clone}"
# the public page has no pool security audits: strip them, bundle that copy with the site and pin its SHA-256
python3 "$SRC/tools/strip_audits.py" "$SRC/demo/mempool.html" "$SRC/hashes-site/mempool.html"
H="$(sha256sum "$SRC/hashes-site/mempool.html" | cut -d' ' -f1)"
sed -i -E "s|(\"index.html\": *\")[0-9a-f]{64}|\1$H|" "$SRC/hashes-site/site.py.template"
cd "$DST"; git rm -rq --ignore-unmatch . >/dev/null 2>&1 || true; find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p demo frontend/public/coins
for d in hashes-site hashes-bitcoin-explorer hashes-btcb2-explorer hashes-dogecoin-explorer hashes-monero-explorer hashes-hashrelay; do
  mkdir -p "$d"; for f in "$SRC/$d"/*; do case "$f" in *__pycache__) ;; *) cp -r "$f" "$d/";; esac; done
done
cp "$SRC/umbrel-app-store.yml" "$SRC/LICENSE" .
cp "$SRC/hashes-site/mempool.html" demo/mempool.html
cp "$SRC"/frontend/public/coins/*.png frontend/public/coins/
cp "$SRC/tools/public-README.md" README.md
printf '__pycache__/\n*.pyc\n.DS_Store\n' > .gitignore
# guard: the CPU and ASIC fleet dashboard (backend, frontend, docker, start.sh) never goes to the public repository
for bad in demo/hashes-space-live-demo.html hashes-site/demo.html demo/demo.template.html demo/fleet-dashboard-demo.html backend docker start.sh frontend/src frontend/package.json frontend/angular.json .github; do
  [ -e "$DST/$bad" ] && { echo "REFUSED: $bad must never be in the public repository" >&2; exit 1; }
done
find "$DST/frontend" -type f ! -path "$DST/frontend/public/coins/*" 2>/dev/null | grep -q . && { echo "REFUSED: only the coin icons may be under frontend/" >&2; exit 1; }
exit 0
