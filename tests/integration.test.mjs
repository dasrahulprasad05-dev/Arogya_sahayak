import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bundleModule, bundleSyncQueueWithMock } from './bundle-helper.mjs';

// Minimal browser environment shim for syncQueue integration testing
function setupBrowserShim(initialOnline = true) {
  const store = new Map();
  const events = [];
  const listeners = new Map();

  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: initialOnline },
    configurable: true,
    writable: true,
  });
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: (ev, cb) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(cb);
    },
  };
  globalThis.window = {
    dispatchEvent: (ev) => { events.push(ev.type); },
    addEventListener: (ev, cb) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(cb);
    },
  };

  return { store, events, setOnline: (v) => { globalThis.navigator.onLine = v; } };
}

test('Integration: end-to-end predictor -> templateRenderer -> specialist doctor referral pipeline', async () => {
  const fallbackMod = await bundleModule('src/utils/localPredictorsFallback.ts', 'fallback-int');
  const rendererMod = await bundleModule('src/utils/templateRenderer.ts', 'renderer-int');
  const doctorMod = await bundleModule('src/lib/types/doctor.ts', 'doctor-int');

  const scenarios = [
    {
      predictorId: 'diabetes',
      inputs: { age: 55, fastingBloodSugar: 210, hba1c: 8.5, polyuria: true },
      expectedSpecialty: 'diabetologist',
    },
    {
      predictorId: 'heart-attack',
      inputs: { age: 62, systolicBP: 175, cholesterol: 290, smoking: true, chestPain: true },
      expectedSpecialty: 'cardiologist',
    },
    {
      predictorId: 'kidney',
      inputs: { age: 60, serumCreatinine: 2.8, egfr: 28, albuminuria: 350 },
      expectedSpecialty: 'nephrologist',
    },
    {
      predictorId: 'diabetic_retinopathy',
      inputs: { age: 58, diabetesDuration: 14, blurredVision: true },
      expectedSpecialty: 'ophthalmologist',
    },
  ];

  for (const s of scenarios) {
    const facts = fallbackMod.getLocalPredictionFallback(s.predictorId, s.inputs);
    const rendered = rendererMod.templateRenderer(facts);
    const mapped = doctorMod.PREDICTOR_SPECIALTY_MAP[s.predictorId];
    const resolvedSpecialty = doctorMod.normalizeSpecialtyId(mapped?.[0]);

    assert.ok(rendered.reasoning.length > 0, `${s.predictorId}: empty reasoning`);
    assert.ok(rendered.recommendations.length > 0, `${s.predictorId}: empty recommendations`);
    assert.equal(resolvedSpecialty, s.expectedSpecialty, `${s.predictorId}: specialty mismatch`);
  }
});

test('Integration: offline enqueue -> reconnect flush -> idempotent upsert & local history sync', async () => {
  const shim = setupBrowserShim(false);
  const { syncMod, mockState } = await bundleSyncQueueWithMock();
  mockState.reset();

  // Enqueue 3 health logs while offline
  syncMod.enqueueLog('water', { glasses: 2 }, 'user-123');
  syncMod.enqueueLog('sleep', { hours: 7.5 }, 'user-123');
  syncMod.enqueueLog('mood', { score: 4 }, 'user-123');

  assert.equal(syncMod.getLocalHistory().length, 3);
  assert.equal(syncMod.getSyncQueue().length, 3);
  assert.equal(mockState.calls.length, 0, 'Should not call Supabase while offline');

  // Reconnect and flush
  shim.setOnline(true);
  const ok = await syncMod.triggerSync();
  assert.equal(ok, true);
  assert.equal(syncMod.getSyncQueue().length, 0, 'Queue should be empty after successful sync');
  assert.equal(mockState.upsertedRows.length, 3);
  assert.ok(mockState.calls[0].options?.onConflict === 'id');
  assert.ok(shim.events.includes('arogya_local_update'));
  assert.ok(shim.events.includes('arogya_sync_status'));
});

test('Integration: syncQueue isolates bad CHECK-constraint row without losing valid rows', async () => {
  const shim = setupBrowserShim(false);
  const { syncMod, mockState } = await bundleSyncQueueWithMock();
  mockState.reset();

  syncMod.enqueueLog('water', { glasses: 1 }, 'user-abc');
  syncMod.enqueueLog('invalid_type', { broken: true }, 'user-abc');
  syncMod.enqueueLog('sleep', { hours: 8 }, 'user-abc');

  const queue = syncMod.getSyncQueue();
  assert.equal(queue.length, 3);
  const badId = queue[1].id;
  mockState.perItemFailIds.add(badId);

  shim.setOnline(true);
  const ok = await syncMod.triggerSync();
  assert.equal(ok, true);
  assert.equal(mockState.upsertedRows.length, 2, 'Two valid items must still sync');
  assert.equal(syncMod.getSyncQueue().length, 1, 'Only the bad item should remain isolated');
  assert.equal(syncMod.getSyncQueue()[0].id, badId);
});

test('Integration: PWA build artifacts, icons, manifest, and Vercel cache headers', () => {
  const distDir = path.join(process.cwd(), 'dist');
  assert.ok(fs.existsSync(path.join(distDir, 'index.html')), 'dist/index.html missing');
  assert.ok(fs.existsSync(path.join(distDir, 'manifest.webmanifest')), 'dist/manifest.webmanifest missing');
  assert.ok(fs.existsSync(path.join(distDir, 'sw.js')), 'dist/sw.js missing');

  const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Arogya Sahayak');
  assert.equal(manifest.short_name, 'Arogya Sahayak');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 4, 'Manifest needs app shortcuts');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'Manifest needs 192 & 512 icons');
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(distDir, icon.src)), `Missing icon in dist: ${icon.src}`);
  }

  const swText = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
  assert.ok(swText.includes('skipWaiting'), 'sw.js must enable skipWaiting for auto-updates');
  assert.ok(swText.includes('clientsClaim'), 'sw.js must enable clientsClaim for instant takeover');

  const vercel = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
  assert.ok(Array.isArray(vercel.rewrites) && vercel.rewrites.length > 0, 'SPA rewrite missing');
  const swHeader = vercel.headers.find(h => h.source === '/sw.js');
  assert.ok(swHeader && swHeader.headers.some(x => x.key === 'Cache-Control' && x.value.includes('no-cache')), 'sw.js must have no-cache header');
  const modelHeader = vercel.headers.find(h => h.source === '/models/(.*)');
  assert.ok(modelHeader && modelHeader.headers.some(x => x.key === 'Cache-Control' && x.value.includes('immutable')), 'models must have immutable cache');
});
