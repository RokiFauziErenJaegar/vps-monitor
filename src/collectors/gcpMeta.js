'use strict';
const http = require('http');

const BASE = 'http://metadata.google.internal/computeMetadata/v1';
const HEADERS = { 'Metadata-Flavor': 'Google' };

function fetchMeta(pathSuffix) {
  return new Promise((resolve) => {
    const req = http.get(
      `${BASE}${pathSuffix}`,
      { headers: HEADERS, timeout: 1500 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return resolve(null);
        }
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve(data.trim()));
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

let cache = null;
/** Ambil info instance dari metadata server GCP (null jika bukan di GCP). */
async function getInstanceInfo() {
  if (cache) return cache;
  const [projectId, machineTypeRaw, zoneRaw, name] = await Promise.all([
    fetchMeta('/project/project-id'),
    fetchMeta('/instance/machine-type'),
    fetchMeta('/instance/zone'),
    fetchMeta('/instance/name'),
  ]);

  if (!machineTypeRaw) {
    cache = { onGcp: false };
    return cache;
  }

  cache = {
    onGcp: true,
    projectId,
    machineType: machineTypeRaw.split('/').pop(),
    zone: zoneRaw ? zoneRaw.split('/').pop() : null,
    name,
  };
  return cache;
}

module.exports = { getInstanceInfo };
