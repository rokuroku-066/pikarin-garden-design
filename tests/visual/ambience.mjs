import assert from 'node:assert/strict';
import { createWorld } from '../../src/simulation/world.js';
import { waitUntil } from '../support/wait-until.js';
import { saveOnLeave } from './saved-garden.mjs';

// Chrome で実際に復号・ミックスした波形を測り、スピーカーに届く直前で消音する。
function monitorAudio() {
  const meters = [];
  window.AudioContext = class extends AudioContext {
    constructor(options) {
      super(options);
      const meter = this.createAnalyser();
      const mute = this.createGain();
      mute.gain.value = 0;
      meter.connect(mute).connect(this.destination);
      Object.defineProperty(this, 'destination', { value: meter });
      meters.push(meter);
    }
  };
  window.gardenAudible = () => meters.some(meter => {
    if (meter.context.state !== 'running') return false;
    const samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return samples.some(value => Math.abs(value) > 0.00001);
  });
}

export async function ambienceCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, initScript: monitorAudio });
  try {
    const toggle = page.locator('#ambience-toggle');
    const sound = expected => waitUntil(async () => await page.evaluate(() => window.gardenAudible()) === expected,
      expected ? '観察の環境音が聞こえません。' : '環境音が止まりません。');
    assert.ok(await toggle.isHidden());
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(entry => entry.name.includes('/assets/audio/'))), false);
    await page.locator('#watch').click();
    await sound(true);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await screenshot(page, 'ambience');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await sound(false);
    await page.keyboard.press('m');
    await sound(true);
    await page.keyboard.press('h');
    assert.ok(await toggle.isHidden());
    await sound(true);
    await page.keyboard.press('Escape');
    await sound(false);
    await page.locator('#settings').click();
    const volume = page.locator('#ambience-volume');
    assert.equal(await volume.inputValue(), '35');
    await screenshot(page, 'ambience-settings');
    await volume.press('Home');
    await volume.press('ArrowRight');
    assert.equal(await volume.inputValue(), '1');
    await page.getByRole('button', { name: '自動観察', exact: true }).click();
    await sound(true);
    await page.keyboard.press('m');
    await sound(false);
    await page.keyboard.press('Escape');
    await page.locator('#settings').click();
    assert.equal(await volume.inputValue(), '0');
    assert.deepEqual(await saveOnLeave(page), world);
    await page.reload();
    await page.locator('#settings').click();
    assert.equal(await volume.inputValue(), '0');
    await page.locator('#close-sheet').click();
    await page.locator('#watch').click();
    await sound(false);
    await toggle.click();
    await sound(true);
    await page.keyboard.press('Escape');
    await page.locator('#settings').click();
    assert.equal(await volume.inputValue(), '1');
  } finally { await context.close(); }
}

export async function ambienceFailureCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, initScript: monitorAudio });
  try {
    const watch = page.locator('#watch');
    const warning = page.locator('#ambience-warning');
    const pattern = '**/assets/audio/*.ogg';
    await page.route(pattern, route => route.fulfill({ status: 503 }));
    await watch.click();
    await warning.waitFor();
    assert.equal(await page.evaluate(() => window.gardenAudible()), false);
    assert.ok(await page.locator('#current-action').isVisible());
    await page.keyboard.press('Escape');
    await page.unroute(pattern);
    await watch.click();
    await waitUntil(() => page.evaluate(() => window.gardenAudible()), '再び観察しても環境音が戻りません。');
    assert.ok(await warning.isHidden());
    assert.deepEqual(await saveOnLeave(page), world);
    await waitUntil(() => page.evaluate(() => !window.gardenAudible()), 'ページを離れても音が聞こえます。');
  } finally { await context.close(); }
}
