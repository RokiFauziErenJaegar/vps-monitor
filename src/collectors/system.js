'use strict';
const si = require('systeminformation');

let staticCache = null;

/** Info statis yang cukup diambil sekali (OS, CPU brand, dll). */
async function getStaticInfo() {
  if (staticCache) return staticCache;
  const [osInfo, cpu, mem, system] = await Promise.all([
    si.osInfo(),
    si.cpu(),
    si.mem(),
    si.system(),
  ]);
  staticCache = {
    hostname: osInfo.hostname,
    platform: osInfo.platform,
    distro: osInfo.distro,
    release: osInfo.release,
    arch: osInfo.arch,
    cpuBrand: `${cpu.manufacturer} ${cpu.brand}`.trim(),
    cpuCores: cpu.cores,
    cpuPhysicalCores: cpu.physicalCores,
    cpuSpeedGhz: cpu.speed,
    memTotalBytes: mem.total,
    virtual: system.virtual,
    manufacturer: system.manufacturer,
  };
  return staticCache;
}

/** Metrik real-time yang berubah terus. */
async function getMetrics() {
  const [load, mem, fs, net, temp, procs, time] = await Promise.all([
    si.currentLoad(),
    si.mem(),
    si.fsSize(),
    si.networkStats(),
    si.cpuTemperature().catch(() => ({ main: null })),
    si.processes().catch(() => ({ list: [], all: 0 })),
    Promise.resolve(si.time()),
  ]);

  const disks = (fs || [])
    .filter((d) => d.size > 0)
    .map((d) => ({
      mount: d.mount,
      fs: d.fs,
      type: d.type,
      sizeBytes: d.size,
      usedBytes: d.used,
      usePercent: round(d.use),
    }));

  const netAgg = (net || []).reduce(
    (acc, n) => {
      acc.rxSec += n.rx_sec || 0;
      acc.txSec += n.tx_sec || 0;
      acc.rxBytes += n.rx_bytes || 0;
      acc.txBytes += n.tx_bytes || 0;
      return acc;
    },
    { rxSec: 0, txSec: 0, rxBytes: 0, txBytes: 0 }
  );

  const topProcs = (procs.list || [])
    .slice()
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 8)
    .map((p) => ({
      pid: p.pid,
      name: p.name,
      cpu: round(p.cpu),
      memPercent: round(p.mem),
    }));

  return {
    ts: Date.now(),
    uptimeSec: time.uptime,
    cpu: {
      loadPercent: round(load.currentLoad),
      userPercent: round(load.currentLoadUser),
      systemPercent: round(load.currentLoadSystem),
      perCore: (load.cpus || []).map((c) => round(c.load)),
      tempC: temp.main ?? null,
    },
    mem: {
      totalBytes: mem.total,
      usedBytes: mem.active, // 'active' = pemakaian nyata (tanpa cache)
      freeBytes: mem.available,
      usePercent: round((mem.active / mem.total) * 100),
      swapTotalBytes: mem.swaptotal,
      swapUsedBytes: mem.swapused,
    },
    disks,
    net: {
      rxSec: Math.round(netAgg.rxSec),
      txSec: Math.round(netAgg.txSec),
      rxTotalBytes: netAgg.rxBytes,
      txTotalBytes: netAgg.txBytes,
    },
    procs: {
      total: procs.all || 0,
      running: procs.running || 0,
      top: topProcs,
    },
  };
}

function round(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return 0;
  return Math.round(n * 100) / 100;
}

module.exports = { getStaticInfo, getMetrics };
