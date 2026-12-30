import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleModule, bundleSyncQueueWithMock, percentile } from './bundle-helper.mjs';

test('Stress: 5,000 rapid bursts with adversarial/boundary inputs produce 0 crashes and bounded scores', async () => {
  const fallbackMod = await bundleModule('src/utils/localPredictorsFallback.ts', 'fallback-stress');
  const rendererMod = await bundleModule('src/utils/templateRenderer.ts', 'renderer-stress');
  const doctorMod = await bundleModule('src/lib/types/doctor.ts', 'doctor-stress');

  const predictors = [
    'diabetes', 'heart-attack', 'ecg', 'kidney', 'liver', 'anemia', 'thyroid',
    'cancer', 'phq9', 'gad7', 'hypertension', 'stroke', 'tuberculosis', 'dengue',
    'malaria', 'pregnancy_risk', 'diabetic_retinopathy', 'dental_health', 'skin_fungal',
  ];

  const badInputs = [
    {},
    { age: -999, fastingBloodSugar: -50, hba1c: 999, systolicBP: 9999 },
    { age: NaN, fastingBloodSugar: Infinity, hba1c: -Infinity, serumCreatinine: 'invalid' },
    { age: null, fastingBloodSugar: undefined, polyuria: 'true', chestPain: 1 },
    { notes: '<script>alert(1)</script>'.repeat(50), age: 0, hemoglobin: 0 },
  ];

  const ITERATIONS = 5000;
  const latencies = [];
  let crashes = 0;
  let invalidScores = 0;
  const memBefore = process.memoryUsage().heapUsed;
  const startAll = performance.now();

  for (let i = 0; i < ITERATIONS; i++) {
    const t0 = performance.now();
    try {
      const pid = predictors[i % predictors.length];
      const inp = badInputs[i % badInputs.length];
      const facts = fallbackMod.getLocalPredictionFallback(pid, inp);
      const rendered = rendererMod.templateRenderer(facts);
      if (!Number.isFinite(facts.riskScore) || facts.riskScore < 0 || facts.riskScore > 100) {
        invalidScores++;
      }
      assert.ok(rendered.risk && Array.isArray(rendered.recommendations));
      doctorMod.normalizeSpecialtyId(typeof inp.notes === 'string' ? inp.notes : 'opthomalogist');
    } catch {
      crashes++;
    } finally {
      latencies.push(performance.now() - t0);
    }
  }

  const totalMs = performance.now() - startAll;
  const memAfter = process.memoryUsage().heapUsed;
  latencies.sort((a, b) => a - b);

  const report = {
    iterations: ITERATIONS,
    crashes,
    invalidScores,
    totalMs: Number(totalMs.toFixed(2)),
    opsPerSec: Math.round(ITERATIONS / (totalMs / 1000)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: percentile(latencies, 100),
    heapDeltaMB: Number(((memAfter - memBefore) / (1024 * 1024)).toFixed(2)),
  };
  console.log('STRESS_REPORT_COMPUTE=' + JSON.stringify(report));

  assert.equal(crashes, 0, 'Zero crashes expected under adversarial stress');
  assert.equal(invalidScores, 0, 'Zero NaN/out-of-bounds risk scores expected');
});

test('Stress: offline sync queue flood (1,200 logs) stays bounded and handles reconnect storm safely', async () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
    writable: true,
  });
  globalThis.document = { visibilityState: 'visible', addEventListener: () => {} };
  globalThis.window = { dispatchEvent: () => {}, addEventListener: () => {} };

  const { syncMod, mockState } = await bundleSyncQueueWithMock();
  mockState.reset();

  const FLOOD_COUNT = 1200;
  const t0 = performance.now();
  for (let i = 0; i < FLOOD_COUNT; i++) {
    syncMod.enqueueLog('water', { ml: 250, seq: i }, 'stress-user');
  }
  const enqueueMs = performance.now() - t0;

  const historyLen = syncMod.getLocalHistory().length;
  const queueLen = syncMod.getSyncQueue().length;

  // Trigger concurrent reconnect storm
  globalThis.navigator.onLine = true;
  mockState.latencyMs = 15;
  const stormStart = performance.now();
  const results = await Promise.all([
    syncMod.triggerSync(),
    syncMod.triggerSync(),
    syncMod.triggerSync(),
    syncMod.triggerSync(),
    syncMod.triggerSync(),
  ]);
  const stormMs = performance.now() - stormStart;

  const report = {
    floodCount: FLOOD_COUNT,
    historyLengthAfterCap: historyLen,
    queueLengthBeforeSync: queueLen,
    queueLengthAfterSync: syncMod.getSyncQueue().length,
    supabaseBatchCalls: mockState.calls.length,
    upsertedRows: mockState.upsertedRows.length,
    concurrentSyncResults: results,
    enqueueMs: Number(enqueueMs.toFixed(2)),
    stormMs: Number(stormMs.toFixed(2)),
  };
  console.log('STRESS_REPORT_SYNC=' + JSON.stringify(report));

  assert.ok(historyLen <= 500, `Local history must be capped <= 500, got ${historyLen}`);
  assert.ok(queueLen <= 500, `Sync queue must be capped <= 500, got ${queueLen}`);
  assert.equal(mockState.calls.length, 10, `Expected 10 chunked batches of 50 for 500 items, got ${mockState.calls.length}`);
  assert.equal(syncMod.getSyncQueue().length, 0, 'Queue should drain cleanly after storm');
  assert.equal(mockState.upsertedRows.length, queueLen, 'Every queued item must sync exactly once');
  // Reconnect lock should prevent duplicate simultaneous flushes!
  assert.equal(results.filter(Boolean).length, 1, 'Only 1 concurrent triggerSync should execute at a time');
});
