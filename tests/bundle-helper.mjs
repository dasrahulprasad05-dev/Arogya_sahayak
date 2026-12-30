import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const OUT_DIR = path.join(os.tmpdir(), 'arogya-tests-build');

export async function bundleModule(relEntry, outName, external = []) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outfile = path.join(OUT_DIR, `${outName}.mjs`);

  await build({
    entryPoints: [path.join(ROOT, relEntry)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outfile,
    external,
    logLevel: 'silent',
  });

  const url = `${pathToFileURL(outfile).href}?t=${Date.now()}`;
  return import(url);
}

export async function bundleSyncQueueWithMock() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mockSupabasePath = path.join(OUT_DIR, 'mock-supabase.mjs');
  fs.writeFileSync(
    mockSupabasePath,
    `
    const state = (globalThis.__arogyaMockState ||= {
      calls: [],
      shouldFail: false,
      failError: null,
      perItemFailIds: new Set(),
      latencyMs: 0,
      upsertedRows: [],
      reset() {
        this.calls = [];
        this.shouldFail = false;
        this.failError = null;
        this.perItemFailIds = new Set();
        this.latencyMs = 0;
        this.upsertedRows = [];
      }
    });

    export const mockState = state;

    export const supabase = {
      from(table) {
        return {
          async upsert(payload, options) {
            state.calls.push({ table, payload, options, ts: Date.now() });
            if (state.latencyMs > 0) {
              await new Promise(r => setTimeout(r, state.latencyMs));
            }
            if (state.shouldFail) {
              return { error: state.failError || { code: 'NETWORK', message: 'Simulated network failure' } };
            }
            if (Array.isArray(payload)) {
              const hasBad = payload.some(row => state.perItemFailIds.has(row.id));
              if (hasBad) {
                return { error: { code: '23514', message: 'CHECK constraint violation' } };
              }
              state.upsertedRows.push(...payload);
              return { error: null };
            }
            if (state.perItemFailIds.has(payload.id)) {
              return { error: { code: '23514', message: 'CHECK constraint violation for item ' + payload.id } };
            }
            state.upsertedRows.push(payload);
            return { error: null };
          }
        };
      }
    };
    `
  );

  const outfile = path.join(OUT_DIR, 'syncQueue.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'src/utils/syncQueue.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outfile,
    plugins: [
      {
        name: 'mock-supabase',
        setup(b) {
          b.onResolve({ filter: /integrations\/supabase\/client/ }, () => ({
            path: mockSupabasePath,
          }));
        },
      },
    ],
    logLevel: 'silent',
  });

  const mockMod = await import(`${pathToFileURL(mockSupabasePath).href}?t=${Date.now()}`);
  const syncMod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  return { syncMod, mockState: mockMod.mockState };
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}
