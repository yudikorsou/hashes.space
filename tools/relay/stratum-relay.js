#!/usr/bin/env node
'use strict';
/*
 * Stratum relay for hashes.space (step 1: it only records).
 *
 * Your miner connects here instead of to the pool port; every byte is passed on to the pool port unchanged,
 * and a copy of the stratum messages (jobs and shares) is written to a log file. It holds no keys, changes
 * nothing and adds no logic: stop it, point the miner back at the pool port, and everything is as before.
 *
 *   node stratum-relay.js <pool-host> <pool-port> [listen-port=23340] [log-file=stratum-log.jsonl]
 *
 * Miner pool address while it runs:  <this-machine's-ip>:<listen-port>   (same worker name as before)
 * The worker password is never written to the log.
 */
const net = require('net');
const fs = require('fs');

const [host, portArg, listenArg, logArg] = process.argv.slice(2);
if (!host || !portArg) {
  console.log('Usage: node stratum-relay.js <pool-host> <pool-port> [listen-port=23340] [log-file=stratum-log.jsonl]');
  process.exit(1);
}
const upstreamPort = Number(portArg);
const listenPort = Number(listenArg || 23340);
const logFile = logArg || 'stratum-log.jsonl';
const log = fs.createWriteStream(logFile, { flags: 'a' });

function record(dir, line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg && msg.method === 'mining.authorize' && Array.isArray(msg.params)) msg = { ...msg, params: [msg.params[0], '*'] };
  log.write(JSON.stringify({ t: Date.now(), dir, msg }) + '\n');
  if (dir === 'miner' && msg.method === 'mining.submit') console.log(new Date().toLocaleTimeString() + ' share submitted ' + JSON.stringify(msg.params).slice(0, 140));
  if (dir === 'pool' && msg.method === 'mining.notify') console.log(new Date().toLocaleTimeString() + ' new job ' + String(msg.params && msg.params[0]));
}

function lines(dir) {
  let buf = '';
  return (chunk) => {
    buf += chunk.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) record(dir, line);
    }
    if (buf.length > 1 << 20) buf = '';
  };
}

net.createServer((miner) => {
  const peer = miner.remoteAddress;
  console.log('miner connected from ' + peer);
  const pool = net.connect(upstreamPort, host);
  const fromMiner = lines('miner');
  const fromPool = lines('pool');
  miner.on('data', (d) => { pool.write(d); fromMiner(d); });
  pool.on('data', (d) => { miner.write(d); fromPool(d); });
  const end = () => { miner.destroy(); pool.destroy(); };
  miner.on('error', end); pool.on('error', (e) => { console.log('pool error: ' + e.message); end(); });
  miner.on('close', () => { console.log('miner disconnected'); end(); });
  pool.on('close', end);
}).listen(listenPort, () => {
  console.log(`relay listening on :${listenPort}, forwarding to ${host}:${upstreamPort}, logging to ${logFile}`);
});
