#!/bin/sh
# Copies the public part of this (private) repository into a clone of the public store repository
# (yudikorsou/blockexplorer): the five Umbrel apps, the store file, the two pages the site loads, the coin icons,
# the licence and the public README. Everything else (the ASIC dashboard, the page sources, the history) stays here.
# Usage: tools/publish-public.sh /path/to/blockexplorer   (then commit and push there)
set -eu
SRC="$(cd "$(dirname "$0")/.." && pwd)"; DST="${1:?path of the public clone}"
cd "$DST"; git rm -rq --ignore-unmatch . >/dev/null 2>&1 || true; find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
mkdir -p demo frontend/public/coins
for d in hashes-site hashes-bitcoin-explorer hashes-btcb2-explorer hashes-dogecoin-explorer hashes-monero-explorer; do
  mkdir -p "$d"; for f in "$SRC/$d"/*; do case "$f" in *__pycache__) ;; *) cp -r "$f" "$d/";; esac; done
done
cp "$SRC/umbrel-app-store.yml" "$SRC/LICENSE" .
cp "$SRC/demo/mempool.html" "$SRC/demo/hashes-space-live-demo.html" demo/
cp "$SRC"/frontend/public/coins/*.png frontend/public/coins/
cp "$SRC/tools/public-README.md" README.md
printf '__pycache__/\n*.pyc\n.DS_Store\n' > .gitignore
