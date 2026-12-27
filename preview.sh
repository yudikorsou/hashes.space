#!/bin/bash
# Shows the mempool page on this computer: ./preview.sh, then open http://localhost:4083/mempool.html (stop with Ctrl+C)
cd "$(dirname "$0")/hashes-site"
echo "The mempool page runs at http://localhost:${PORT:-4083}/mempool.html  (stop with Ctrl+C)"
exec python3 -m http.server "${PORT:-4083}" --bind 127.0.0.1
