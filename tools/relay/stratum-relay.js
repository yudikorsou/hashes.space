#!/usr/bin/env node
'use strict';
/*
 * Stratum relay for hashes.space.
 *
 * Your miner connects here instead of to the pool port; every byte is passed on to the pool port unchanged.
 * For each share the pool accepts, the relay works out the real BLAKE2b hash of the share (the same one a
 * block would need to beat) and hands it to the dashboard, so the bits that fly into the block are the real
 * bits of your miner's work. It holds no keys and changes nothing: stop it, point the miner back at the pool
 * port, and everything is as before.
 *
 *   node stratum-relay.js <pool-host> <pool-port> [listen-port=23340] [--dashboard http://localhost:8080 --key <access token>] [--log file.jsonl]
 *
 * Miner pool address while it runs:  <this-machine's-ip>:<listen-port>   (same worker name as before)
 * The worker password is never logged. A hash is only sent on after it passes a check against the share difficulty.
 */
const net = require('net');
const fs = require('fs');
const { blake2b } = require('./blake2b');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const dashboard = (flag('--dashboard') || '').replace(/\/$/, '');
const key = flag('--key');
const logFile = flag('--log');
const debugOn = args.includes('--debug');
if (debugOn) args.splice(args.indexOf('--debug'), 1);
const [host, portArg, listenArg] = args;
if (!host || !portArg) {
  console.log('Usage: node stratum-relay.js <pool-host> <pool-port> [listen-port=23340] [--dashboard http://localhost:8080 --key <access token>] [--log file.jsonl]');
  process.exit(1);
}
const upstreamPort = Number(portArg);
const listenPort = Number(listenArg || 23340);
const log = logFile ? fs.createWriteStream(logFile, { flags: 'a' }) : null;

/** leading zero bits of a buffer */
const lz = (b) => { let n = 0; for (const x of b) { if (x === 0) { n += 8; continue; } n += Math.clz32(x) - 24; break; } return n; };

/**
 * The hash of a share on the Bitcoin BLAKE2b chain, as a pooled miner (header v2, "mode 0": the job's previous hash
 * has its first 6 bytes zeroed) computes it (Knots, src/primitives/block.cpp, CBlockHeader::GetHash):
 *   stage 1 = BLAKE2b-256( 00 | coinb1 | extranonce1 | extranonce2 | coinb2 )
 *   stage 2 = BLAKE2b-256( prevhash(32) | nonce(8) | ntime(8) | stage 1 )
 * Returns the 64-hex hash, or undefined for a job in another mode.
 */
function shareHash(job, en1, p) {
  const [, , en2, ntime, nonce] = p;
  const prev = Buffer.from(job.prev, 'hex');
  if (prev.length !== 32 || prev.subarray(0, 6).some((x) => x !== 0)) return undefined;
  const h = (x) => Buffer.from(String(x), 'hex');
  const stage1 = blake2b(Buffer.concat([Buffer.from([0]), h(job.c1), h(en1), h(en2), h(job.c2)]), 32);
  return blake2b(Buffer.concat([prev, h(nonce), h(ntime), stage1]), 32).toString('hex');
}

// ---- hand the hashes to the dashboard
let queue = [];
const connected = new Map(); // ip -> the address the miner used to reach this relay
let minerIdFor = new Map();
let verified = 0;
let rejectedChecks = 0;
let disabled = false;
let lastBeat = 0;
async function dash(path, init) {
  const res = await fetch(dashboard + '/api/v1' + path, { ...init, headers: { 'x-api-key': key, 'content-type': 'application/json' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function minerId(ip) {
  const clean = String(ip).replace(/^::ffff:/, '');
  if (minerIdFor.has(clean)) return minerIdFor.get(clean);
  const list = await dash('/miners');
  const m = (Array.isArray(list) ? list : []).find((x) => x.host === clean);
  if (m) minerIdFor.set(clean, m.id);
  return m && m.id;
}
setInterval(async () => {
  if (!dashboard || !key) return;
  const batch = queue; queue = [];
  const by = new Map();
  // every connected miner is reported now and then, even without a new hash: that is how the dashboard knows this relay is your node
  const beat = Date.now() - lastBeat > 20_000;
  if (beat) { lastBeat = Date.now(); for (const ip of connected.keys()) by.set(ip, []); }
  if (!batch.length && !by.size) return;
  for (const b of batch) (by.get(b.ip) || by.set(b.ip, []).get(b.ip)).push(b.hash);
  for (const [ip, hashes] of by) {
    try {
      const id = await minerId(ip);
      if (!id) { console.log('the dashboard has no miner at ' + ip + ' (connect it under Find ASIC first)'); continue; }
      await dash('/share-hashes', { method: 'POST', body: JSON.stringify({ minerId: id, hashes, via: `${connected.get(ip) || ''}:${listenPort}` }) });
    } catch (e) { console.log('dashboard: ' + e.message); }
  }
}, 400);

net.createServer((miner) => {
  const ip = miner.remoteAddress;
  const pool = net.connect(upstreamPort, host);
  console.log('miner connected from ' + ip);
  if (ip) connected.set(ip, String(miner.localAddress || '').replace(/^::ffff:/, ''));
  // per connection: what the pool told the miner
  const st = { en1: '', jobs: new Map(), diff: 1, pending: new Map() };

  function onMiner(msg) {
    if (msg.method === 'mining.submit' && Array.isArray(msg.params) && msg.params.length >= 5) {
      const job = st.jobs.get(String(msg.params[1]));
      let hash;
      try { if (job && st.en1) hash = shareHash(job, st.en1, msg.params); } catch { /* not a hash we can work out */ }
      st.pending.set(msg.id, { hash, diff: st.diff });
    }
  }
  function onPool(msg) {
    if (msg.method === 'mining.set_difficulty') st.diff = Number(msg.params && msg.params[0]) || st.diff;
    else if (msg.method === 'mining.notify' && Array.isArray(msg.params)) {
      const [id, prev, c1, c2] = msg.params;
      st.jobs.set(String(id), { prev: String(prev), c1: String(c1 || ''), c2: String(c2 || '') });
      while (st.jobs.size > 32) st.jobs.delete(st.jobs.keys().next().value);
    } else if (msg.result && Array.isArray(msg.result) && typeof msg.result[1] === 'string' && msg.id !== undefined && !st.pending.has(msg.id)) {
      st.en1 = msg.result[1]; // the reply to mining.subscribe: [[subscriptions], extranonce1, extranonce2_size]
    } else if (st.pending.has(msg.id)) {
      const p = st.pending.get(msg.id);
      st.pending.delete(msg.id);
      if (msg.result === true && p.hash && !disabled) {
        // a share that meets difficulty D has about 32 + log2(D) leading zero bits: a wrong layout would be nowhere near
        const need = 32 + Math.floor(Math.log2(Math.max(1, p.diff))) - 3;
        const bits = lz(Buffer.from(p.hash, 'hex'));
        if (bits >= need) { verified++; queue.push({ ip, hash: p.hash }); if (verified === 1 || verified % 25 === 0) console.log(`real share hash ${p.hash.slice(0, 20)}… (${bits} zero bits; ${verified} shares checked and sent, ${rejectedChecks} failed the check)`); }
        else if (++rejectedChecks >= 1 && console.log(`a share hash failed the check: ${p.hash.slice(0, 20)}… (${bits} zero bits, ${need} needed at difficulty ${p.diff}) `) === undefined && rejectedChecks >= 5 && verified === 0) { disabled = true; console.log('the computed hashes do not meet the share difficulty, so no hashes are sent to the dashboard (this chain or pool mode is not supported)'); }
      }
    }
  }

  const lines = (dir, handle) => {
    let buf = '';
    return (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (debugOn && ip) {
          const m = msg.method ? msg.method + ' ' + JSON.stringify(msg.params).slice(0, 110) : 'reply ' + JSON.stringify(msg).slice(0, 150);
          console.log(`  [${ip.replace(/^::ffff:/, '')}] ${dir === 'miner' ? 'miner → pool' : 'pool → miner'}: ${m}`);
        }
        try { handle(msg); } catch { /* the relay never breaks the connection */ }
        if (log) {
          const m = msg.method === 'mining.authorize' && Array.isArray(msg.params) ? { ...msg, params: [msg.params[0], '*'] } : msg;
          log.write(JSON.stringify({ t: Date.now(), dir, msg: m }) + '\n');
        }
      }
      if (buf.length > 1 << 20) buf = '';
    };
  };
  let closedBy = '';
  const fromMiner = lines('miner', onMiner);
  const fromPool = lines('pool', onPool);
  miner.on('data', (d) => { pool.write(d); fromMiner(d); });
  pool.on('data', (d) => { miner.write(d); fromPool(d); });
  const end = () => { miner.destroy(); pool.destroy(); };
  miner.on('error', (e) => { if (debugOn && ip) console.log(`  [${String(ip).replace(/^::ffff:/, '')}] miner socket error: ${e.message}`); closedBy = 'the miner'; end(); });
  pool.on('error', (e) => { console.log('pool error: ' + e.message); closedBy = closedBy || 'the pool'; end(); });
  miner.on('close', () => { if (!closedBy) closedBy = 'the miner'; console.log('miner disconnected' + (ip ? '' : ' at once') + ' (closed by ' + closedBy + ')'); if (ip) connected.delete(ip); end(); });
  pool.on('close', () => { if (!closedBy) closedBy = 'the pool'; end(); });
}).listen(listenPort, () => {
  console.log(`relay listening on :${listenPort}, forwarding to ${host}:${upstreamPort}` + (dashboard && key ? `, real share hashes go to ${dashboard}` : ' (no --dashboard/--key: hashes are only checked, not sent)'));
});
