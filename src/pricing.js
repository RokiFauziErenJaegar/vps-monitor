'use strict';
/**
 * Estimasi tarif Compute Engine (USD/jam) untuk region us-central1.
 * Sumber: daftar harga publik Google Cloud Compute Engine (on-demand).
 * Dipakai HANYA untuk mode estimasi. Untuk angka akurat gunakan BigQuery.
 *
 * Harga e2 (predefined) us-central1:
 *   vCPU  : $0.021811 / vCPU / jam
 *   Memory: $0.002923 / GB  / jam
 * Lisensi Windows Server (per vCPU/jam):
 *   1 vCPU shared-core : $0.02
 *   >= 4 vCPU          : $0.04
 */

const E2_VCPU_HOUR = 0.021811;
const E2_GB_HOUR = 0.002923;

// Disk persisten (per GB / bulan) -> dikonversi ke per jam.
const PD_STANDARD_GB_MONTH = 0.04;
const PD_BALANCED_GB_MONTH = 0.10;
const HOURS_PER_MONTH = 730;

function windowsLicensePerHour(vcpu) {
  if (vcpu <= 1) return 0.02 * vcpu;
  return 0.04 * vcpu;
}

/**
 * Parse "e2-standard-8" -> { vcpu: 8, ram: 32 }
 * Mendukung standard (4GB/vCPU), highmem (8GB/vCPU), highcpu (1GB/vCPU),
 * dan e2-micro/small/medium (shared core).
 */
function parseMachineType(machineType) {
  if (!machineType) return null;
  const mt = String(machineType).toLowerCase();
  const shared = {
    'e2-micro': { vcpu: 2, ram: 1 },
    'e2-small': { vcpu: 2, ram: 2 },
    'e2-medium': { vcpu: 2, ram: 4 },
    'f1-micro': { vcpu: 1, ram: 0.6 },
    'g1-small': { vcpu: 1, ram: 1.7 },
  };
  if (shared[mt]) return shared[mt];

  const m = mt.match(/^[a-z0-9]+-(standard|highmem|highcpu)-(\d+)$/);
  if (!m) return null;
  const family = m[1];
  const vcpu = parseInt(m[2], 10);
  const ramPerVcpu = family === 'highmem' ? 8 : family === 'highcpu' ? 1 : 4;
  return { vcpu, ram: vcpu * ramPerVcpu };
}

/**
 * Hitung perkiraan tarif total USD/jam.
 * @param {object} opts
 * @param {string} opts.machineType  contoh "e2-standard-8"
 * @param {number} opts.vcpu         fallback bila machineType tak terparse
 * @param {number} opts.ramGb        fallback bila machineType tak terparse
 * @param {boolean} opts.windows     tambahkan lisensi Windows
 * @param {number} opts.diskGb       ukuran disk persisten (GB)
 */
function estimateHourlyRate(opts = {}) {
  const parsed = parseMachineType(opts.machineType);
  const vcpu = parsed ? parsed.vcpu : opts.vcpu || 1;
  const ram = parsed ? parsed.ram : opts.ramGb || 1;

  const compute = vcpu * E2_VCPU_HOUR + ram * E2_GB_HOUR;
  const windows = opts.windows ? windowsLicensePerHour(vcpu) : 0;
  const diskGb = opts.diskGb || 0;
  const disk = (diskGb * PD_BALANCED_GB_MONTH) / HOURS_PER_MONTH;

  const total = compute + windows + disk;
  return {
    vcpu,
    ram,
    components: {
      compute: round(compute),
      windows: round(windows),
      disk: round(disk),
    },
    perHour: round(total),
    perDay: round(total * 24),
    perMonth: round(total * HOURS_PER_MONTH),
  };
}

function round(n) {
  return Math.round(n * 1e6) / 1e6;
}

module.exports = { estimateHourlyRate, parseMachineType };
