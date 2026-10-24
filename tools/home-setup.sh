#!/bin/bash
# hashes.space: set up the dashboard for YOUR miners in one go, then start it.
#   ./tools/home-setup.sh              ask a few questions, write the two config files, start the dashboard
#   ./tools/home-setup.sh --no-start   only write the files
# Run it on a computer in the same network as your miners. Needs Node.js 20 or newer.
# It writes backend/tenants.home.json and backend/miners.home.json (and asks before replacing them).
set -eo pipefail
cd "$(dirname "$0")/.."
command -v node >/dev/null || { echo "Node.js 20 or newer is needed: https://nodejs.org"; exit 1; }

ask() { # ask "question" "default" -> sets REPLY
  local d="$2"; read -r -p "$1${d:+ [$d]}: " REPLY; REPLY="${REPLY:-$d}"
}

T=backend/tenants.home.json; M=backend/miners.home.json
if [ -f "$T" ] || [ -f "$M" ]; then
  ask "backend/tenants.home.json or miners.home.json already exist. Replace them? (y/n)" "n"
  [ "$REPLY" = "y" ] || { echo "Kept them. Start with: ./start.sh home"; [ "$1" = "--no-start" ] || exec ./start.sh home; exit 0; }
fi

echo
echo "Which miner do you want to connect? (add more later in $M)"
ask "Miner IP address (find it in your router's device list)" ""
IP="$REPLY"; [[ "$IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "\"$IP\" is not an IP address like 192.168.1.50"; exit 1; }
ask "Brand: 1 = Goldshell, 2 = other (Antminer, Whatsminer, Avalon, Braiins, ...)" "1"
if [ "$REPLY" = "1" ]; then FW="intminer (Goldshell)"; DALGO="blake2b"; else FW=""; DALGO="sha256"; fi
ask "Hash function (blake2b, sha256, scrypt, kheavyhash, ...)" "$DALGO"
ALGO="$REPLY"
ask "Name on the dashboard" "Rig 01"
NAME="$REPLY"
ask "Rated hashrate of this miner in TH/s (Goldshell SC Box II: 1.4)" "1.4"
THS="$REPLY"
echo
echo "Your node or pool: the stratum address your miner should send its shares to."
ask "Node computer IP address (UmbrelOS, StartOS, ...), or leave empty to set it later" ""
NODEIP="$REPLY"
if [ -n "$NODEIP" ]; then
  ask "Stratum port of your node for $ALGO" "23335"
  PORT="$REPLY"
fi

IP="$IP" FW="$FW" ALGO="$ALGO" NAME="$NAME" THS="$THS" NODEIP="$NODEIP" PORT="${PORT:-}" T="$T" M="$M" node -e '
const fs = require("fs"), crypto = require("crypto"), e = process.env;
const key = crypto.randomBytes(24).toString("hex");
const tenant = { id: "home", name: "hashes.space", apiKey: key, accentColor: "#f7931a", expectedPoolHosts: e.NODEIP ? [e.NODEIP] : [], nodes: e.NODEIP ? { [e.ALGO]: `stratum+tcp://${e.NODEIP}:${e.PORT}` } : {} };
const miner = { id: `home:${e.IP}`, tenantId: "home", name: e.NAME, host: e.IP, port: 4028, algo: e.ALGO, nominalThs: Number(e.THS) || undefined };
if (e.FW) miner.firmware = e.FW;
fs.writeFileSync(e.T, JSON.stringify([tenant], null, 2) + "\n");
fs.writeFileSync(e.M, JSON.stringify([miner], null, 2) + "\n");
'
echo
echo "Written: $T and $M"
echo "Next in the dashboard: Find ASIC > Manage on your miner > set its login > Mempool > Connect node."
echo
[ "$1" = "--no-start" ] || exec ./start.sh home
