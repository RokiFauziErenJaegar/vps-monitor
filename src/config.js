'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function bool(v, def) {
  if (v === undefined || v === '') return def;
  return String(v).toLowerCase() === 'true' || v === '1';
}
function num(v, def) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

module.exports = {
  port: num(process.env.PORT, 8080),
  host: process.env.HOST || '0.0.0.0',

  auth: {
    user: process.env.AUTH_USER || 'admin',
    pass: process.env.AUTH_PASS || 'admin',
  },

  metricsIntervalMs: num(process.env.METRICS_INTERVAL_MS, 2000),
  billingRefreshMs: num(process.env.BILLING_REFRESH_MS, 300000),

  billing: {
    creditTotalUsd: num(process.env.CREDIT_TOTAL_USD, 300),
    source: (process.env.BILLING_SOURCE || 'estimate').toLowerCase(),
    // BigQuery
    projectId: process.env.GCP_PROJECT_ID || '',
    dataset: process.env.BQ_DATASET || '',
    table: process.env.BQ_TABLE || '',
    keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
    creditName: process.env.BQ_CREDIT_NAME || 'Free Trial',
    // Estimate
    billingStart: process.env.BILLING_START || '',
    rateOverride: process.env.RATE_OVERRIDE_USD_PER_HOUR
      ? Number(process.env.RATE_OVERRIDE_USD_PER_HOUR)
      : null,
    assumeAlwaysOn: bool(process.env.ASSUME_ALWAYS_ON, true),
  },
};
