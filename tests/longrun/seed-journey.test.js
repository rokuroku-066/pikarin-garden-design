import test from 'node:test';
import assert from 'node:assert/strict';
import { DAYS_PER_SEASON, DEFAULT_CONFIG, ENVIRONMENT_INTERVAL, MAX_FLOWERS, SEASONS, TICKS_PER_DAY } from '../../src/core/config.js';
import { FLOWER_SEED_LIFETIME, MAX_FLOWER_SEEDS } from '../../src/simulation/dispersal.js';
import { MAX_RESIDENTS } from '../../src/simulation/population.js';
import { distance } from '../../src/simulation/spatial.js';
import { createWorld, stepWorld } from '../../src/simulation/world.js';
import { validateWorld } from '../../src/persistence/storage.js';

const year = DAYS_PER_SEASON * SEASONS.length * TICKS_PER_DAY;
const point = ({ x, y }) => ({ x, y });
const allActors = world => [...world.characters, ...world.population.history];

// 放たれた種をIDごとに追う。手で拾い直した種は旅を終えるが、発芽か寿命までは総数に含める。
function survey(world) {
  const live = new Map(), riding = new Map(), sprouts = new Map(), latest = new Map();
  const trips = { taken: 0, returned: 0, lost: 0, landed: 0, nextGeneration: 0, afterFounder: 0,
    sprouted: 0, bloomed: 0, posthumous: 0, expired: 0, blownAway: 0 };
  const initial = world.flowers.length;
  let peakResidents = 0, peakFlowers = 0, peakSeeds = 0, fullDays = 0;
  for (let tick = 1; tick <= year; tick++) {
    const held = world.characters.flatMap(a => a.social.seed ? [a.social.seed.id] : []);
    stepWorld(world);
    const update = tick % ENVIRONMENT_INTERVAL === 0;
    if (!update && !riding.size && !held.length && !world.characters.some(a => a.travellingSeed || a.social.seed)) continue;
    const seeds = [...world.flowerSeeds];
    for (const actor of world.characters) {
      const { seed } = actor.social;
      if (seed) {
        seeds.push(seed);
        assert.equal(seed.journey, undefined);
        delete live.get(seed.id).journey;
      }
      if (actor.travellingSeed) seeds.push(actor.travellingSeed);
    }
    // 手で運ぶ間は加齢せず、植え終えたときだけ発芽までの日数を数え直す。
    for (const id of held) {
      const item = live.get(id);
      const seed = seeds.find(s => s.id === id);
      assert.deepEqual(seed.heritage, item.heritage);
      if (seed.plantedBy === 'pikarin') {
        assert.equal(seed.age, 0);
        item.born = tick - tick % ENVIRONMENT_INTERVAL;
      } else if (update) item.born += ENVIRONMENT_INTERVAL;
    }
    if (update) {
      const ids = new Set(seeds.map(s => s.id));
      assert.equal(ids.size, seeds.length);
      for (const [id, item] of live) {
        if (ids.has(id)) continue;
        const flower = world.flowers.find(f => f.originSeedId === id);
        if (flower) {
          assert.deepEqual(flower.journey, item.journey);
          if (item.journey) {
            assert.deepEqual(point(flower), item.to);
            assert.deepEqual(flower.heritage, item.heritage);
            assert.equal(flower.plantedBy, 'wild');
            assert.equal(flower.phase, 'sprout');
            sprouts.set(flower.id, { ...item.journey, flowerId: flower.id, ...item.to, color: item.heritage.color });
            trips.sprouted++;
          }
        } else if (tick - item.born >= FLOWER_SEED_LIFETIME) {
          trips.expired++;
          if (riding.delete(id)) trips.lost++;
        } else {
          assert.ok(item.flying, '地面や毛に残った種は失われない');
          trips.blownAway++;
        }
        live.delete(id);
      }
      for (const seed of seeds) {
        if (!live.has(seed.id)) {
          assert.equal(seed.age, 0);
          live.set(seed.id, { born: tick, heritage: structuredClone(seed.heritage) });
        }
        const item = live.get(seed.id);
        item.flying = seed.flight > 0;
        assert.equal(seed.age, tick - item.born);
      }
      assert.equal(world.stats.windSeedsReleased, live.size + trips.expired + trips.blownAway + world.stats.flowersSeeded);
      assert.equal(world.flowers.length, initial + world.stats.flowersSeeded - world.stats.flowersWithered);
      peakResidents = Math.max(peakResidents, world.characters.length);
      peakFlowers = Math.max(peakFlowers, world.flowers.length);
      peakSeeds = Math.max(peakSeeds, seeds.length);
    }
    assert.equal(seeds.length, live.size);
    for (const [id, journey] of riding) {
      const actor = world.characters.find(a => a.id === journey.actorId);
      if (actor?.travellingSeed?.id === id) continue;
      riding.delete(id);
      const seed = seeds.find(s => s.id === id);
      const item = live.get(id);
      assert.deepEqual(seed.heritage, item.heritage);
      assert.equal(seed.age, tick - tick % ENVIRONMENT_INTERVAL - item.born);
      if (!distance(seed, journey.from)) {
        if (world.flowerSeeds.includes(seed)) assert.equal(seed.journey, undefined);
        trips.returned++;
        continue;
      }
      const carrier = actor ?? world.population.history.find(a => a.id === journey.actorId);
      const body = actor?.character ?? carrier;
      // 前のtickの群れの再編で道が途切れたなら、次の一歩より先に落とす。
      assert.ok(distance(seed, body) <= 1 || distance(seed, { x: body.previousX, y: body.previousY }) <= 1);
      item.journey = { ...journey, landedTick: tick };
      item.to = point(seed);
      assert.deepEqual(seed.journey, item.journey);
      trips.landed++;
      if (carrier.generation > 0) trips.nextGeneration++;
      if (world.population.history.some(a => a.origin === 'founder')) trips.afterFounder++;
    }
    for (const actor of world.characters) {
      const seed = actor.travellingSeed;
      if (!seed || riding.has(seed.id)) continue;
      const journey = { actorId: actor.id, tick, from: point(actor.character) };
      assert.deepEqual(seed.journey, journey);
      assert.deepEqual(point(seed), journey.from);
      assert.ok(!seed.flight && !seed.plantedBy && !live.get(seed.id).journey);
      assert.ok(!world.flowerSeeds.some(s => s.id === seed.id));
      riding.set(seed.id, journey);
      trips.taken++;
    }
    if (!update) continue;
    const opened = [];
    for (const flower of world.flowers) {
      const record = sprouts.get(flower.id);
      if (!record || record.bloomTick || flower.phase !== 'bloom') continue;
      assert.ok(tick > record.landedTick);
      record.bloomTick = tick;
      opened.push(flower.id);
      latest.set(record.actorId, record);
      trips.bloomed++;
      if (world.population.history.some(a => a.id === record.actorId && a.deathTick < tick)) {
        trips.posthumous++;
      }
    }
    const notes = world.diary.filter(e => e.tick === tick && e.type === 'seed-bloom');
    assert.deepEqual(notes.map(e => e.flowerId), opened);
    for (const note of notes) {
      const flower = sprouts.get(note.flowerId);
      assert.equal(note.actorId, flower.actorId);
      assert.equal(note.color, flower.color);
      assert.deepEqual(point(note), point(flower));
    }
    if (opened.length || !(tick % TICKS_PER_DAY)) {
      for (const actor of allActors(world)) assert.deepEqual(actor.seedBloom, latest.get(actor.id));
    }
    if (!(tick % TICKS_PER_DAY)) {
      if (world.flowers.length === MAX_FLOWERS) fullDays++;
      assert.deepEqual(validateWorld(world), { ok: true });
    }
  }
  assert.equal(trips.taken, trips.returned + trips.lost + trips.landed + riding.size);
  assert.ok(peakSeeds <= MAX_FLOWER_SEEDS && peakFlowers <= MAX_FLOWERS && peakResidents < MAX_RESIDENTS);
  assert.ok(fullDays < year / TICKS_PER_DAY && world.stats.flowersSeeded > 0);
  return { trips, peakResidents, peakFlowers, peakSeeds, now: summary(world, fullDays), seeds: live.size };
}

function summary(world, fullDays) {
  return { residents: world.characters.length, births: world.population.births, deaths: world.population.history.length,
    generation: Math.max(...allActors(world).map(a => a.generation)), meals: world.stats.meals,
    flowers: world.flowers.length, fullDays, sprouts: world.stats.flowersSeeded, blooms: world.stats.flowersBloomed,
    withered: world.stats.flowersWithered, released: world.stats.windSeedsReleased };
}

test('風の種が毛から地面、株、開花の記録へ移る様子を2つのたねと3気候で1年間追う', context => {
  let bloomed = 0, nextGeneration = 0, afterFounder = 0;
  const settings = ['mild', 'dry', 'wet'].map(climate => ({ seed: DEFAULT_CONFIG.seed, climate }));
  settings.push({ seed: 'ふと似てきたところ', climate: 'mild' });
  for (const config of settings) {
    const world = createWorld(config);
    const result = survey(world);
    context.diagnostic(JSON.stringify({ ...config, tick: year, ...result }));
    assert.ok(result.trips.landed > 0 && world.characters.length > 0);
    nextGeneration += result.trips.nextGeneration;
    afterFounder += result.trips.afterFounder;
    bloomed += result.trips.bloomed;
  }
  assert.ok(nextGeneration > 0 && afterFounder > 0, '庭で生まれた子も運び、最初の子が光に還った後にも旅が続く');
  assert.ok(bloomed > 0, '旅先で実際に花が咲く');
});
