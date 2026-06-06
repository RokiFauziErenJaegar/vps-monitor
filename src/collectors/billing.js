'use strict';
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');
const config = require('../config');
const { estimateHourlyRate } = require('../pricing');
const { getInstanceInfo } = require('./gcpMeta');

const STATE_FILE = path.join(__dirname, '..', '..', 'data', 'state.json');

// ---------------------------------------------------------------------------
// State lokal (mis. tanggal mulai billing untuk mode estimasi)
// ---------------------------------------------------------------------------
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}
function saveState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error('[billing] gagal simpan state:', e.message);
  }
}

function getBillingStart() {
  if (config.billing.billingStart) {
    return new Date(config.billing.billingStart);
  }
  const state = loadState();
  if (!state.billingStart) {
    state.billingStart = new Date().toISOString();
    saveState(state);
  }
  return new Date(state.billingStart);
}

// ---------------------------------------------------------------------------
// MODE ESTIMASI — biaya = tarif/jam x lama berjalan
// ---------------------------------------------------------------------------
async function getEstimate() {
  const inst = await getInstanceInfo();
  let diskGb = 0;
  try {
    const fsSizes = await si.fsSize();
    diskGb = Math.round(
      fsSizes.reduce((s, d) => s + (d.size || 0), 0) / 1e9
    );
  } catch {
    /* abaikan */
  }

  const rate = config.billing.rateOverride
    ? buildRateFromOverride(config.billing.rateOverride, inst)
    : estimateHourlyRate({
        machineType: inst.onGcp ? inst.machineType : null,
        windows: process.platform === 'win32',
        diskGb,
      });

  const start = getBillingStart();
  const now = Date.now();
  const hoursElapsed = Math.max(0, (now - start.getTime()) / 3.6e6);
  const spent = rate.perHour * hoursElapsed;
  const total = config.billing.creditTotalUsd;
  const remaining = Math.max(0, total - spent);
  const hoursLeft = rate.perHour > 0 ? remaining / rate.perHour : Infinity;
  const exhaustDate =
    hoursLeft === Infinity ? null : new Date(now + hoursLeft * 3.6e6);

  return {
    source: 'estimate',
    accurate: false,
    note: config.billing.assumeAlwaysOn
      ? 'Estimasi asumsi VM nyala 24/7 sejak tanggal mulai (perkiraan biaya maksimum).'
      : 'Estimasi berbasis tarif x lama berjalan.',
    machineType: inst.onGcp ? inst.machineType : 'tidak terdeteksi',
    zone: inst.onGcp ? inst.zone : null,
    rate,
    creditTotalUsd: round(total),
    spentUsd: round(spent),
    remainingUsd: round(remaining),
    usedPercent: round((spent / total) * 100),
    burnPerDayUsd: round(rate.perDay),
    daysLeft: hoursLeft === Infinity ? null : round(hoursLeft / 24),
    billingStart: start.toISOString(),
    projectedExhaustion: exhaustDate ? exhaustDate.toISOString() : null,
    updatedAt: new Date(now).toISOString(),
  };
}

function buildRateFromOverride(perHour, inst) {
  return {
    vcpu: null,
    ram: null,
    components: { compute: perHour, windows: 0, disk: 0 },
    perHour,
    perDay: round(perHour * 24),
    perMonth: round(perHour * 730),
  };
}

// ---------------------------------------------------------------------------
// MODE BIGQUERY — query biaya & kredit dari billing export
// ---------------------------------------------------------------------------
let bqClient = null;
function getBqClient() {
  if (bqClient) return bqClient;
  const { BigQuery } = require('@google-cloud/bigquery');
  const opts = {};
  if (config.billing.projectId) opts.projectId = config.billing.projectId;
  if (config.billing.keyFile) opts.keyFilename = config.billing.keyFile;
  bqClient = new BigQuery(opts);
  return bqClient;
}

async function getFromBigQuery() {
  const { projectId, dataset, table, creditName } = config.billing;
  if (!projectId || !dataset || !table) {
    throw new Error(
      'Konfigurasi BigQuery belum lengkap (GCP_PROJECT_ID / BQ_DATASET / BQ_TABLE).'
    );
  }

  const fullTable = '`' + `${projectId}.${dataset}.${table}` + '`';
  // cost = biaya kotor; credits.amount bernilai negatif (kredit yang dipakai).
  const query = `
    SELECT
      SUM(cost) AS gross_cost,
      SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS total_credits,
      SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c
                  WHERE LOWER(c.name) LIKE LOWER(@creditName)
                     OR LOWER(c.type) = 'promotion'), 0)) AS free_trial_credits,
      MAX(export_time) AS last_export
    FROM ${fullTable}
  `;

  const client = getBqClient();
  const [rows] = await client.query({
    query,
    params: { creditName: `%${creditName}%` },
  });
  const r = rows[0] || {};
  const gross = Number(r.gross_cost) || 0;
  // kredit free trial yang sudah terpakai (jadikan positif)
  const ftUsed = Math.abs(Number(r.free_trial_credits) || 0);
  const netCost = gross + (Number(r.total_credits) || 0);

  const total = config.billing.creditTotalUsd;
  const spent = ftUsed > 0 ? ftUsed : gross; // pakai kredit free trial bila ada
  const remaining = Math.max(0, total - spent);

  // burn rate dari 7 hari terakhir untuk proyeksi
  const burnPerDay = await getRecentBurnRate(client, fullTable);
  const daysLeft = burnPerDay > 0 ? remaining / burnPerDay : null;
  const exhaustDate =
    daysLeft != null ? new Date(Date.now() + daysLeft * 8.64e7) : null;

  return {
    source: 'bigquery',
    accurate: true,
    note: 'Data dari BigQuery billing export (akurat, jeda hingga ~24 jam).',
    creditTotalUsd: round(total),
    grossCostUsd: round(gross),
    netCostUsd: round(netCost),
    spentUsd: round(spent),
    remainingUsd: round(remaining),
    usedPercent: round((spent / total) * 100),
    burnPerDayUsd: round(burnPerDay),
    daysLeft: daysLeft != null ? round(daysLeft) : null,
    projectedExhaustion: exhaustDate ? exhaustDate.toISOString() : null,
    lastExport: r.last_export ? r.last_export.value || r.last_export : null,
    updatedAt: new Date().toISOString(),
  };
}

async function getRecentBurnRate(client, fullTable) {
  try {
    const q = `
      SELECT SUM(cost) AS cost7
      FROM ${fullTable}
      WHERE DATE(usage_start_time) >= DATE_SUB(CURRENT_DATE(), INTERVAL 7 DAY)
    `;
    const [rows] = await client.query({ query: q });
    const cost7 = Number(rows[0] && rows[0].cost7) || 0;
    return cost7 / 7;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Entry point — pilih sumber, fallback otomatis ke estimasi
// ---------------------------------------------------------------------------
async function getBilling() {
  if (config.billing.source === 'bigquery') {
    try {
      return await getFromBigQuery();
    } catch (e) {
      const est = await getEstimate();
      est.fallback = true;
      est.fallbackReason = e.message;
      est.note =
        'BigQuery belum siap, memakai estimasi sementara. (' + e.message + ')';
      return est;
    }
  }
  return getEstimate();
}

function round(n) {
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

module.exports = { getBilling };
