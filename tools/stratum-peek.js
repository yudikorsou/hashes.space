#!/usr/bin/env node
// Listens to what your pool port sends to a miner, for 20 seconds, and prints it.
// It only reads: it asks for work like a miner would, and never sends a share.
// Usage: node tools/stratum-peek.js 192.168.2.107 23339
const net = require('net');
const [host, port] = [process.argv[2], Number(process.argv[3])];
if (!host || !port) { console.log('Usage: node tools/stratum-peek.js <umbrel-ip> <port>'); process.exit(1); }
const s = net.connect(port, host);
let buf = '';
const send = (o) => { console.log('>> ' + JSON.stringify(o)); s.write(JSON.stringify(o) + '\n'); };
s.on('connect', () => {
  console.log('connected to ' + host + ':' + port);
  send({ id: 1, method: 'mining.subscribe', params: ['hashes-peek/0.1'] });
  setTimeout(() => send({ id: 2, method: 'mining.authorize', params: ['peek', 'x'] }), 500);
});
s.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line) console.log('<< ' + (line.length > 1200 ? line.slice(0, 1200) + '… (' + line.length + ' chars)' : line));
  }
});
s.on('error', (e) => console.log('error: ' + e.message));
s.on('close', () => console.log('closed'));
setTimeout(() => { console.log('done'); process.exit(0); }, 20000);
