import assert from 'node:assert/strict';
import { TICK_MS } from '../../src/core/config.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { waitUntil } from '../support/wait-until.js';
import { saveOnLeave } from './saved-garden.mjs';

// Chrome で実際に復号・ミックスした波形を測り、スピーカーに届く直前で消音する。
function monitorAudio() {
  const meters = [];
  window.actionSounds = [];
  window.actionClips = [];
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
    async decodeAudioData(bytes) {
      const buffer = await super.decodeAudioData(bytes);
      if (buffer.numberOfChannels === 1) {
        const data = buffer.getChannelData(0);
        const rate = buffer.sampleRate;
        for (let i = 0; i < Math.round(buffer.duration); i++) {
          const samples = data.subarray(i * rate, (i + 1) * rate);
          const audible = value => Math.abs(value) > .001;
          window.actionClips.push(samples.subarray(0, .04 * rate).some(audible)
            && !samples.subarray(.9 * rate).some(audible));
        }
      }
      return buffer;
    }
    createBufferSource() {
      const source = super.createBufferSource();
      const start = source.start.bind(source);
      source.start = (...args) => {
        start(...args);
        if (source.loop) return;
        window.actionSounds.push(args.slice(1));
      };
      return source;
    }
  };
  window.gardenAudible = () => meters.some(meter => {
    if (meter.context.state !== 'running') return false;
    const samples = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return samples.some(value => Math.abs(value) > 0.00001);
  });
}

export async function actionSoundCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  while (world.tick < 600 && !(world.character.action === 'gather' && world.character.actionTicks === 4)) stepWorld(world);
  assert.equal(world.character.action, 'gather');
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, initScript: monitorAudio });
  try {
    const sounds = () => page.evaluate(() => window.actionSounds);
    await page.locator('#watch').click();
    await waitUntil(() => page.evaluate(() => window.actionClips.length), '採取の効果音を復号できません。');
    assert.deepEqual(await page.evaluate(() => window.actionClips), Array(30).fill(true),
      'すべての効果音がすぐに立ち上がり、次の音の前に無音に戻る');
    await page.clock.fastForward(TICK_MS);
    assert.deepEqual(await sounds(), []);
    await page.clock.fastForward(TICK_MS);
    assert.deepEqual(await sounds(), [[10, 1]], '葉を採るときに一つの区間だけ再生する');
    await page.keyboard.press('h');
    await page.keyboard.press('m');
    await page.keyboard.press('m');
    assert.deepEqual(await sounds(), [[10, 1]], '同じ時刻の再描画や消音解除で鳴らし直さない');
    stepWorld(world, 2);
    assert.deepEqual(await saveOnLeave(page), world);
  } finally { await context.close(); }
}

export async function actionLoadingCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, initScript: monitorAudio });
  const loading = Promise.withResolvers();
  try {
    await page.route('**/assets/audio/actions.ogg', async route => {
      await loading.promise;
      await route.continue();
    });
    await page.locator('#watch').click();
    await waitUntil(() => page.evaluate(() => window.gardenAudible()), '効果音の読み込みが環境音を止めています。');
    await page.clock.fastForward(2 * TICK_MS);
    await page.clock.fastForward(1.6 * TICK_MS);
    await page.keyboard.press('m');
    loading.resolve();
    await waitUntil(() => page.evaluate(() => window.actionClips.length), '消音中に効果音を復号できません。');
    await page.keyboard.press('m');
    assert.deepEqual(await page.evaluate(() => window.actionSounds), [], '最初の一歩は後追いしない');
    const count = () => page.evaluate(() => window.actionSounds.length);
    await page.clock.fastForward(1.4 * TICK_MS);
    assert.equal(await count(), 1, '次の一歩から鳴らす');
    await page.clock.fastForward(1.2 * TICK_MS);
    assert.equal(await count(), 1, 'まだ足が浮いている');
    await page.clock.fastForward(.4 * TICK_MS);
    assert.equal(await count(), 2, '同じtickの途中で反対の足が着く');
    await page.keyboard.press('h');
    assert.equal(await count(), 2, '同じコマを再描画しても鳴らし直さない');
    assert.deepEqual(await saveOnLeave(page), stepWorld(world, 6));
  } finally {
    loading.resolve();
    await context.close();
  }
}

export async function ambienceCase(isolatedPage, screenshot, width) {
  const world = createWorld();
  const { page, context } = await isolatedPage({ width, height: 800 }, { world, initScript: monitorAudio });
  try {
    const toggle = page.getByRole('button', { name: /環境音/ });
    const sound = expected => waitUntil(async () => await page.evaluate(() => window.gardenAudible()) === expected,
      expected ? '観察の環境音が聞こえません。' : '環境音が止まりません。');
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource')
      .some(entry => entry.name.includes('/assets/audio/'))), false);
    await page.locator('#watch').click();
    await sound(true);
    assert.equal(await toggle.count(), 0);
    await screenshot(page, 'ambience');
    await page.keyboard.press('m');
    await sound(false);
    await page.keyboard.press('m');
    await sound(true);
    await page.keyboard.press('h');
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
    assert.equal(await toggle.count(), 0);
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
    await page.keyboard.press('m');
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
