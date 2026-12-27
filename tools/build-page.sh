#!/bin/bash
# After changing demo/mempool.html: copies it to hashes-site/mempool.html, the page the site serves,
# and pins its SHA-256 in hashes-site/site.py.template. Usage: ./tools/build-page.sh
set -euo pipefail
cd "$(dirname "$0")/.."
cp demo/mempool.html hashes-site/mempool.html
python3 - <<'PY'
import hashlib, re
h = hashlib.sha256(open('hashes-site/mempool.html', 'rb').read()).hexdigest()
p = 'hashes-site/site.py.template'
s, n = re.subn(r'("index\.html": *")[0-9a-f]{64}', r'\g<1>' + h, open(p, encoding='utf-8').read())
assert n == 1, 'pinned hash not found'
open(p, 'w', encoding='utf-8').write(s)
print('hashes-site/mempool.html written, SHA-256', h)
PY
