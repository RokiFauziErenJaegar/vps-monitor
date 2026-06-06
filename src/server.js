'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const basicAuth = require('express-basic-auth');
const { WebSocketServer } = require('ws');

const config = require('./config');
const system = require('./collectors/system');
const { getBilling } = require('./collectors/billing');

const app = express();

// ---- Basic Auth (lindungi semua route) ----
const authMiddleware = basicAuth({
  users: { [config.auth.user]: config.auth.pass },
  challenge: true,
  realm: 'VPS Monitor',
});
app.use(authMiddleware);

// ---- Static frontend ----
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---- REST API ----
app.get('/api/info', async (req, res) => {
  try {
    res.json(await system.getStaticInfo());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/metrics', async (req, res) => {
  try {
    res.json(await system.getMetrics());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/billing', async (req, res) => {
  try {
    res.json(await getBilling());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// ---- HTTP + WebSocket server ----
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

// Verifikasi Basic Auth saat upgrade ke WebSocket.
function checkWsAuth(req) {
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  return user === config.auth.user && pass === config.auth.pass;
}

server.on('upgrade', (req, socket, head) => {
  if (!checkWsAuth(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', async (ws) => {
  // Kirim info statis segera setelah konek.
  try {
    ws.send(JSON.stringify({ type: 'static', data: await system.getStaticInfo() }));
    ws.send(JSON.stringify({ type: 'billing', data: lastBilling || (await getBilling()) }));
  } catch (e) {
    /* ignore */
  }
});

function broadcast(payload) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach((c) => {
    if (c.readyState === 1) c.send(msg);
  });
}

// ---- Loop pengumpulan metrik ----
let metricsTimer = null;
let billingTimer = null;
let lastBilling = null;

async function metricsTick() {
  try {
    const data = await system.getMetrics();
    broadcast({ type: 'metrics', data });
  } catch (e) {
    console.error('[metrics] error:', e.message);
  }
}

async function billingTick() {
  try {
    lastBilling = await getBilling();
    broadcast({ type: 'billing', data: lastBilling });
  } catch (e) {
    console.error('[billing] error:', e.message);
  }
}

server.listen(config.port, config.host, () => {
  console.log('============================================');
  console.log('  VPS MONITOR aktif');
  console.log(`  URL    : http://${config.host}:${config.port}`);
  console.log(`  Login  : ${config.auth.user} / (sesuai .env)`);
  console.log(`  Billing: sumber "${config.billing.source}"`);
  console.log('============================================');
  metricsTick();
  billingTick();
  metricsTimer = setInterval(metricsTick, config.metricsIntervalMs);
  billingTimer = setInterval(billingTick, config.billingRefreshMs);
});

function shutdown() {
  console.log('\nMematikan server...');
  clearInterval(metricsTimer);
  clearInterval(billingTimer);
  wss.clients.forEach((c) => c.close());
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
