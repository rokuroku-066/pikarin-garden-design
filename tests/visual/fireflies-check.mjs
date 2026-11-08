import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { firefliesCase } from './fireflies.mjs';
import { waitUntil } from '../support/wait-until.js';
import { loadWorld, SAVE_KEY } from '../../src/persistence/storage.js';

const root = process.cwd(), port = Number(process.env.VISUAL_PORT || 4206);
const output = resolve(root, 'test-results/fireflies');
const playwright = await import(pathToFileURL(resolve(root, 'test-results/browser/node_modules/playwright/index.mjs')));
await mkdir(output, { recursive: true });
const natural = [];
for (const climate of ['mild', 'dry', 'wet']) {
  try {
    const raw = await readFile(resolve(output, `natural-${climate}-first-glow.json`), 'utf8');
    const restored = loadWorld({ getItem: key => key === SAVE_KEY ? raw : null });
    assert.ok(restored.world, `${climate}: 自然保存の移行 ${restored.error}`);
    natural.push({ name: climate, world: restored.world });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const server = spawn(process.execPath, [resolve(root, 'scripts/serve.mjs')], {
  cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let browser, ready = false, serverError;
server.stdout.on('data', chunk => { if (String(chunk).includes(`127.0.0.1:${port}`)) ready = true; });
server.stderr.on('data', chunk => process.stderr.write(chunk));
server.on('error', error => { serverError = error; });
try {
  await waitUntil(() => {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw new Error(`server exit ${server.exitCode}`);
    return ready;
  }, 'server timeout');
  browser = await playwright.chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/index.html', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>Firefly verification</title>' }));
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
  const checks = await firefliesCase(page, output, natural);
  await writeFile(resolve(output, 'browser-errors.json'), JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }));
} finally {
  if (browser) await browser.close();
  server.kill();
}
