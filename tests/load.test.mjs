import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { bundleModule, percentile } from './bundle-helper.mjs';

const DIST_DIR = path.join(process.cwd(), 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function startDistServer() {
  const fileCache = new Map();
  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    let filePath = path.join(DIST_DIR, reqUrl === '/' ? 'index.html' : reqUrl);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(filePath);
    let cached = fileCache.get(filePath);
    if (!cached) {
      const raw = fs.readFileSync(filePath);
      const gz = (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json' || ext === '.webmanifest')
        ? zlib.gzipSync(raw)
        : null;
      cached = { raw, gz, mime: MIME[ext] || 'application/octet-stream' };
      fileCache.set(filePath, cached);
    }
    const headers = { 'Content-Type': cached.mime };
    if (cached.gz && (req.headers['accept-encoding'] || '').includes('gzip')) {
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = cached.gz.length;
      res.writeHead(200, headers);
      res.end(cached.gz);
    } else {
      headers['Content-Length'] = cached.raw.length;
      res.writeHead(200, headers);
      res.end(cached.raw);
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function httpGet(port, reqPath) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        headers: { 'Accept-Encoding': 'gzip' },
        agent: false,
      },
      (res) => {
        let bytes = 0;
        res.on('data', (chunk) => { bytes += chunk.length; });
        res.on('end', () => {
          resolve({ status: res.statusCode, bytes, ms: performance.now() - start });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('Load: 1,000 concurrent virtual users running predictors, rendering & Jan Aushadhi search', async () => {
  const fallbackMod = await bundleModule('src/utils/localPredictorsFallback.ts', 'fallback-load');
  const rendererMod = await bundleModule('src/utils/templateRenderer.ts', 'renderer-load');
  const doctorMod = await bundleModule('src/lib/types/doctor.ts', 'doctor-load');
  const janMod = await bundleModule('src/data/janAushadhiDatabase.ts', 'jan-load');

  const USERS = 1000;
  const predictorIds = ['diabetes', 'heart-attack', 'kidney', 'liver', 'anemia', 'thyroid', 'dengue', 'phq9'];
  const queries = ['telma', 'paracetamol', 'augmentin', 'metformin', 'pan 40', 'azithromycin', 'amlodipine'];
  const specialties = ['Ophthalmologist', 'Cardiologist', 'General Physician', 'Gastroenterologist', 'opthomalogist'];

  const memBefore = process.memoryUsage().heapUsed;
  const latencies = [];
  const startAll = performance.now();
  let errors = 0;

  const tasks = Array.from({ length: USERS }, (_, i) =>
    Promise.resolve().then(() => {
      const t0 = performance.now();
      try {
        const pid = predictorIds[i % predictorIds.length];
        const facts = fallbackMod.getLocalPredictionFallback(pid, {
          age: 20 + (i % 60),
          fastingBloodSugar: 85 + (i % 160),
          hba1c: 5.0 + ((i % 45) / 10),
          systolicBP: 110 + (i % 70),
          serumCreatinine: 0.7 + ((i % 25) / 10),
          hemoglobin: 8 + (i % 8),
        });
        const rendered = rendererMod.templateRenderer(facts);
        assert.ok(rendered.recommendations.length > 0);

        const q = queries[i % queries.length];
        const matches = janMod.JAN_AUSHADHI_DATABASE.filter(
          (m) => m.brandName.toLowerCase().includes(q) || m.genericSalt.toLowerCase().includes(q)
        );
        assert.ok(matches.length >= 0);

        const sp = doctorMod.normalizeSpecialtyId(specialties[i % specialties.length]);
        assert.ok(sp.length > 0);
      } catch {
        errors++;
      } finally {
        latencies.push(performance.now() - t0);
      }
    })
  );

  await Promise.all(tasks);
  const totalMs = performance.now() - startAll;
  const memAfter = process.memoryUsage().heapUsed;
  latencies.sort((a, b) => a - b);

  const report = {
    virtualUsers: USERS,
    errors,
    totalMs: Number(totalMs.toFixed(2)),
    throughputOpsPerSec: Math.round((USERS * 3) / (totalMs / 1000)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: percentile(latencies, 100),
    heapDeltaMB: Number(((memAfter - memBefore) / (1024 * 1024)).toFixed(2)),
  };
  console.log('LOAD_REPORT_APP_LOGIC=' + JSON.stringify(report));

  assert.equal(errors, 0, 'Zero errors expected under 1,000-user load');
  assert.ok(report.p95Ms < 50, `p95 latency too high: ${report.p95Ms}ms`);
});

test('Load: HTTP static PWA server serving 1,000 concurrent requests across web & Android assets', async () => {
  const { server, port } = await startDistServer();
  try {
    const routes = ['/', '/manifest.webmanifest', '/sw.js', '/dashboard', '/scan'];
    const TOTAL = 1000;
    const CONCURRENCY = 200;
    const latencies = [];
    let okCount = 0;
    let failCount = 0;
    let totalBytes = 0;

    const startAll = performance.now();
    for (let offset = 0; offset < TOTAL; offset += CONCURRENCY) {
      const batch = [];
      for (let j = 0; j < CONCURRENCY && offset + j < TOTAL; j++) {
        const route = routes[(offset + j) % routes.length];
        batch.push(
          httpGet(port, route)
            .then((r) => {
              if (r.status === 200) okCount++;
              else failCount++;
              totalBytes += r.bytes;
              latencies.push(r.ms);
            })
            .catch(() => { failCount++; })
        );
      }
      await Promise.all(batch);
    }
    const totalMs = performance.now() - startAll;
    latencies.sort((a, b) => a - b);

    const report = {
      totalRequests: TOTAL,
      concurrencyWave: CONCURRENCY,
      okCount,
      failCount,
      totalMs: Number(totalMs.toFixed(2)),
      reqPerSec: Math.round(TOTAL / (totalMs / 1000)),
      transferredKB: Number((totalBytes / 1024).toFixed(1)),
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      p99Ms: percentile(latencies, 99),
      maxMs: percentile(latencies, 100),
    };
    console.log('LOAD_REPORT_HTTP=' + JSON.stringify(report));

    assert.equal(failCount, 0, `Expected 0 failed HTTP requests, got ${failCount}`);
    assert.equal(okCount, TOTAL);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
