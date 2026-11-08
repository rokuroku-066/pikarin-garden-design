import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gardenClearingsCase } from './garden-clearings.mjs';
import { waitUntil } from '../support/wait-until.js';

const root = process.cwd(), port = Number(process.env.VISUAL_PORT || 4198);
const output = resolve(root, 'test-results/garden-clearings/visual');
const playwright = await import(pathToFileURL(resolve(root, 'test-results/browser/node_modules/playwright/index.mjs')));
await mkdir(output, { recursive: true });
const natural = [];
try {
  const world = JSON.parse(await readFile(resolve(root, 'test-results/nest-roof/natural/dry/day-120.json'), 'utf8'));
  natural.push({ name: 'dry-day120-display-only', world });
} catch (error) { if (error.code !== 'ENOENT') throw error; }
for (const version of ['old38', 'new39']) for (const climate of ['mild', 'dry', 'wet']) for (const day of [120, 240]) {
  try {
    const naturalRoot = version === 'new39' && process.env.VISUAL_CURRENT_NATURAL_ROOT
      ? process.env.VISUAL_CURRENT_NATURAL_ROOT : 'test-results/garden-clearings/natural';
    const world = JSON.parse(await readFile(resolve(root, `${naturalRoot}/${version}/${climate}/day-${day}.json`), 'utf8'));
    natural.push({ name: `${version}-${climate}-day${day}-natural`, world, direct: true });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const server = spawn(process.execPath, [resolve(root, 'scripts/serve.mjs')], {
  cwd: root, env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let browser, ready = false, serverError = null;
server.stdout.on('data', chunk => { if (String(chunk).includes(`127.0.0.1:${port}`)) ready = true; });
server.stderr.on('data', chunk => process.stderr.write(chunk));
server.on('error', error => { serverError = error; });
try {
  await waitUntil(() => { if (serverError) throw serverError; if (server.exitCode !== null) throw new Error(`server exit ${server.exitCode}`); return ready; }, 'server timeout');
  browser = await playwright.chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/index.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>Garden clearings verification</title>' }));
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
  const checks = await gardenClearingsCase(page, output, natural);
  if (process.env.VISUAL_GATHER === '1') {
    const { plantLeafGatheringCase } = await import('./plant-leaf-gathering.mjs');
    console.log(JSON.stringify({ plantGathering: await plantLeafGatheringCase(page, output) }));
  }
  if (process.env.VISUAL_UI === '1') {
    const { gardenClearingsUiCase } = await import('./garden-clearings-ui.mjs');
    console.log(JSON.stringify({ ui: await gardenClearingsUiCase(browser, `http://127.0.0.1:${port}`, output, natural.find(item => item.world.simulationVersion === 38)?.world) }));
  }
  if (process.env.VISUAL_RELATED) {
    const cases = [['tree-fruit', 'treeFruitCase'], ['tree-decline', 'treeDeclineCase'],
      ['tree-branch-visibility', 'treeBranchVisibilityCase'], ['nest-roof', 'nestRoofCase'],
      ['nest-work', 'nestWorkCase'], ['woodcutting', 'woodcuttingCase']];
    const selected = process.env.VISUAL_RELATED === '1' ? cases.slice(0, 4)
      : cases.filter(([file]) => process.env.VISUAL_RELATED.split(',').includes(file));
    if (!selected.length) throw new Error('VISUAL_RELATEDに該当する検証がありません。');
    for (const [file, name] of selected) {
      const module = await import(`./${file}.mjs`);
      await module[name](page, output);
      console.log(`PASS ${name}`);
    }
  }
  await writeFile(resolve(output, 'browser-errors.json'), JSON.stringify(errors));
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(JSON.stringify({ checks, errors, naturalDisplayComparison: natural.length }));
} finally {
  if (browser) await browser.close();
  server.kill();
}
