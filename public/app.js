'use strict';

// ---------- util ----------
const $ = (id) => document.getElementById(id);
const fmtBytes = (b) => {
  if (!b || b < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(i ? 1 : 0)} ${u[i]}`;
};
const fmtRate = (bps) => fmtBytes(bps) + '/s';
const fmtUsd = (n) => (n == null ? '–' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtUptime = (s) => {
  if (s == null) return '';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return `${d}h ${h}j ${m}m`;
};
const fmtDate = (iso) => {
  if (!iso) return '–';
  const d = new Date(iso);
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// ---------- chart ----------
const MAX_POINTS = 60;
let lineChart;
function initChart() {
  const ctx = $('lineChart').getContext('2d');
  lineChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        { label: 'CPU %', data: [], borderColor: '#58a6ff', backgroundColor: '#58a6ff22', fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2 },
        { label: 'RAM %', data: [], borderColor: '#3fb950', backgroundColor: '#3fb95022', fill: true, tension: 0.35, pointRadius: 0, borderWidth: 2 },
      ],
    },
    options: {
      responsive: true, animation: false,
      scales: {
        y: { min: 0, max: 100, ticks: { color: '#8b98a9' }, grid: { color: '#283040' } },
        x: { ticks: { color: '#8b98a9', maxTicksLimit: 6 }, grid: { display: false } },
      },
      plugins: { legend: { labels: { color: '#e6edf3' } } },
    },
  });
}
function pushPoint(cpu, mem) {
  const t = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const d = lineChart.data;
  d.labels.push(t);
  d.datasets[0].data.push(cpu);
  d.datasets[1].data.push(mem);
  if (d.labels.length > MAX_POINTS) {
    d.labels.shift(); d.datasets[0].data.shift(); d.datasets[1].data.shift();
  }
  lineChart.update('none');
}

// ---------- render ----------
function setBar(barId, pct) {
  const el = $(barId);
  el.style.width = Math.min(100, pct) + '%';
  el.style.background = pct > 90 ? 'var(--danger)' : pct > 75 ? 'linear-gradient(90deg,#d29922,#f85149)' : 'linear-gradient(90deg,#58a6ff,#3fb950)';
}

function renderStatic(s) {
  $('hostInfo').textContent = `${s.hostname} · ${s.distro} ${s.release} · ${s.cpuBrand} (${s.cpuCores} vCPU)`;
  $('footInfo').textContent = `${s.manufacturer || ''} ${s.virtual ? '· Virtual Machine' : ''}`.trim();
}

function renderMetrics(m) {
  // CPU
  $('cpuPct').textContent = m.cpu.loadPercent.toFixed(0) + '%';
  setBar('cpuBar', m.cpu.loadPercent);
  $('cpuCores').textContent = `${m.cpu.perCore.length} core` + (m.cpu.tempC ? ` · ${m.cpu.tempC}°C` : '');
  // RAM
  $('memPct').textContent = m.mem.usePercent.toFixed(0) + '%';
  setBar('memBar', m.mem.usePercent);
  $('memDetail').textContent = `${fmtBytes(m.mem.usedBytes)} / ${fmtBytes(m.mem.totalBytes)}`;
  // Disk (ambil disk terbesar / sistem)
  const disk = (m.disks || []).slice().sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
  if (disk) {
    $('diskPct').textContent = disk.usePercent.toFixed(0) + '%';
    setBar('diskBar', disk.usePercent);
    $('diskDetail').textContent = `${disk.mount} · ${fmtBytes(disk.usedBytes)} / ${fmtBytes(disk.sizeBytes)}`;
  }
  // Net
  $('netRx').textContent = fmtRate(m.net.rxSec);
  $('netTx').textContent = fmtRate(m.net.txSec);
  $('netNow').textContent = fmtRate(m.net.rxSec + m.net.txSec);
  $('netTotal').textContent = `total ▼${fmtBytes(m.net.rxTotalBytes)} ▲${fmtBytes(m.net.txTotalBytes)}`;
  // uptime
  $('uptime').textContent = '⏱ ' + fmtUptime(m.uptimeSec);
  // cores
  renderCores(m.cpu.perCore);
  // procs
  renderProcs(m.procs.top);
  // chart
  pushPoint(m.cpu.loadPercent, m.mem.usePercent);
  $('lastUpdate').textContent = new Date().toLocaleTimeString('id-ID');
}

function renderCores(cores) {
  const box = $('cores');
  if (box.children.length !== cores.length) {
    box.innerHTML = cores.map((_, i) =>
      `<div class="core"><small>#${i}</small><div class="cbar"><i></i></div><small class="cval">0%</small></div>`).join('');
  }
  cores.forEach((v, i) => {
    const el = box.children[i];
    const bar = el.querySelector('i');
    bar.style.width = v + '%';
    bar.style.background = v > 85 ? '#f85149' : v > 60 ? '#d29922' : '#58a6ff';
    el.querySelector('.cval').textContent = v.toFixed(0) + '%';
  });
}

function renderProcs(list) {
  const tb = $('procTable').querySelector('tbody');
  tb.innerHTML = (list || []).map((p) =>
    `<tr><td>${p.pid}</td><td>${escapeHtml(p.name)}</td><td>${p.cpu.toFixed(1)}</td><td>${p.memPercent.toFixed(1)}</td></tr>`).join('');
}

function renderBilling(b) {
  const badge = $('billingSource');
  if (b.source === 'bigquery') { badge.textContent = 'BigQuery · akurat'; badge.className = 'badge bq'; }
  else { badge.textContent = b.fallback ? 'Estimasi (BigQuery belum siap)' : 'Estimasi'; badge.className = 'badge est'; }

  $('remaining').textContent = fmtUsd(b.remainingUsd);
  $('creditTotal').textContent = fmtUsd(b.creditTotalUsd);
  $('spent').textContent = fmtUsd(b.spentUsd);
  $('burn').textContent = fmtUsd(b.burnPerDayUsd) + '/hari';
  $('daysLeft').textContent = b.daysLeft == null ? '∞' : `${Math.floor(b.daysLeft)} hari`;
  $('exhaust').textContent = b.projectedExhaustion ? fmtDate(b.projectedExhaustion) : '–';
  $('rate').textContent = b.rate ? fmtUsd(b.rate.perHour) + '/jam' : '–';

  const usedPct = b.usedPercent || 0;
  $('creditBar').style.width = Math.min(100, usedPct) + '%';
  $('creditMeta').textContent = `${usedPct.toFixed(1)}% terpakai${b.machineType ? ' · ' + b.machineType : ''}`;
  $('billingNote').textContent = b.note || '';

  // peringatan visual
  const rem = $('remaining');
  rem.className = 'amount';
  if (b.daysLeft != null && b.daysLeft < 5) rem.classList.add('danger-text');
  else if (b.daysLeft != null && b.daysLeft < 14) rem.classList.add('warn-text');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ---------- websocket ----------
let ws, reconnectTimer;
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onopen = () => {
    $('conn').className = 'dot on';
    $('connText').textContent = 'live';
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'static') renderStatic(msg.data);
    else if (msg.type === 'metrics') renderMetrics(msg.data);
    else if (msg.type === 'billing') renderBilling(msg.data);
  };
  ws.onclose = () => {
    $('conn').className = 'dot off';
    $('connText').textContent = 'reconnect…';
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  };
  ws.onerror = () => ws.close();
}

initChart();
connect();
