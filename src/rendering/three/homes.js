import * as THREE from '../../vendor/three.module.js';
import { mixColor } from '../../core/color.js';
import { actorView } from '../../simulation/actors.js';
import { baseNestMaterials, furnishingsOf, FURNISHING_CAPACITY } from '../../simulation/nest-furnishing.js';
import { roofFlowers, roofLeaves } from '../../records/roof-flowers.js';
import { daylight } from '../../simulation/time.js';
import { groupMarks } from '../group-map.js';
import { villageFeatures } from '../village.js';
import { PATH_WEAR } from '../path-clover.js';
import { homeLights } from '../home-lights.js';
import { nestDecoration } from '../outings.js';
import { shelfContents } from '../treasures.js';
import { fraction, offset, point, radial, tau } from './botany.js';

const wood = ['#815030', '#ba8347', '#9e6a38', '#654330'];
const greens = ['#57752b', '#879934', '#75882d', '#9aa646'];
const willow = ['#664028', '#af794c', '#844f2c', '#724626', '#bd8954', '#8e613c'];
const bedding = ['#6d9737', '#86ab41', '#959f38', '#639036'];

// 寝床を編むときと、下草が敷き葉や宝物台を突き抜けるか調べるときの共通の配置。
export function nestFootprint(world, nest, abandoned) {
  const origin = point(nest.x + .5, 0, nest.y + .5);
  const { leaves, twigs } = baseNestMaterials(nest);
  const radius = .93 + Math.min(2, twigs + leaves) * .216;
  const spread = .93 + .23 * nest.architecture.aspect;
  const group = !abandoned && world.groups.find(g => g.nestId === nest.id);
  const actor = group && world.characters.find(a => a.groupId === group.id);
  const shelves = actor ? shelfContents(actorView(world, actor)).map((stack, i) => ({
    stack, foot: offset(origin, [-1.31, 1.31, 0][i], .12, i === 2 ? 1.31 : .9), radius: .39,
  })) : [];
  return { origin, leaves, twigs, radius, spread, depth: .86, actor, shelves };
}

function treasures(parts, shelves) {
  for (const { foot, stack, radius } of shelves) {
    parts.rod(offset(foot, 0, -.12, 0), foot, radius, wood[0]);
    parts.oval(foot, wood[1], .303, .045, .303);
    stack.forEach((item, j) => {
      const p = offset(foot, [0, -.11, .11][j], .105 + j * .058, j ? -.04 : .09);
      if (item.kind === 'stone') parts.oval(p, '#ffffff', .17, .11, .135, 'stone');
      else parts.leaf(offset(p, -.17, -.062, 0), 1.4, .35, .4, .36,
        item.kind === 'leaf' ? '#aeca35' : item.color ?? '#ffb0c7');
      item.beads?.forEach((bead, k, all) => {
        const x = (k - (all.length - 1) / 2) * .073;
        const end = offset(p, x, -.054, .14);
        parts.rod(offset(p, x, .018, .02), end, .009, wood[0]);
        parts.oval(end, bead.color, .034);
      });
    });
  }
}

const lampSpan = 1.55, frameSpan = 1.22, frameZ = -.41;
const cord = (nest, u) => point(nest.x + .5 + u * lampSpan, .69 + u * u * .48, nest.y - .47);

// 灯りの列を横切るときだけ、支柱とひもを灯りごと退ける。
export function crossesLanterns(nest, { x, z, size }) {
  const u = THREE.MathUtils.clamp((x - nest.x - .5) / lampSpan, -1, 1);
  const p = cord(nest, u);
  return Math.hypot(x - p.x, z - p.z) < size * .46;
}

export function lanternsBlockFace(nest, covers) {
  for (let i = -5; i <= 5; i++) {
    const top = cord(nest, i / 5);
    if (Math.abs(i) === 5 && covers(offset(top, 0, -.53, 0))) return true;
    if (covers(top)) return true;
  }
  return false;
}

// 奥側から寝床に入る子の顔を、組みかけの低い梁や支柱で分断しない。
export function crossesFrame(nest, { x, z, size }) {
  const dx = Math.abs(x - nest.x - .5);
  const dz = z - (nest.y + .5 + frameZ);
  return Math.hypot(dx - frameSpan, dz) < .45 * size
    || (dx <= frameSpan && dz <= 0 && dz > -.56 * size);
}

// 空けた中央から寝顔を見せる。外側の灯りは支柱のすぐ内側につなぐ。
export function nestLanterns(world, nest) {
  const lamps = homeLights(world, nest);
  const darkness = 1 - daylight(world);
  return lamps.map(({ stage, light, color }, i) => {
    const u = i < Math.ceil(lamps.length / 2) ? -.86 + i * .21 : .86 - (lamps.length - 1 - i) * .21;
    const top = cord(nest, u);
    return { top, center: offset(top, 0, -.19, 0), stage, color, glow: Math.sqrt(light * darkness) };
  });
}

function lanterns(parts, nest, lamps) {
  if (!lamps.length) return;
  for (const side of [-1, 1]) {
    const top = cord(nest, side);
    parts.rod(offset(top, 0, -top.y, 0), top, .043, wood[2]);
    parts.leaf(top, side * 1.52, .68, .32, .25, greens[2]);
  }
  for (let i = 0; i < 10; i++) parts.rod(cord(nest, i / 5 - 1), cord(nest, (i + 1) / 5 - 1), .015, wood[1]);
  for (const { top, center: p, stage, color, glow } of lamps) {
    const r = stage === 'baby' ? .072 : stage === 'young' ? .096 : .117;
    parts.rod(top, p, .012, wood[1]);
    parts.oval(offset(p, 0, .124, 0), '#d49a40', r * .67, .033, r * .67);
    parts.oval(p, mixColor(color, '#fff7be', glow), r, .136, r, glow > .1 ? 'lantern' : 'berry');
    if (stage === 'elder') parts.oval(offset(p, 0, -.16, 0), '#eda934', .042);
  }
}

function nestRoof(parts, world, nest, origin, f) {
  const height = .19 + Math.min(1, f.frame / .24) * 1.65;
  const post = x => offset(origin, x, height, frameZ);
  if (f.frame) {
    for (const side of [-1, 1]) {
      const top = post(side * frameSpan);
      parts.rod(offset(top, 0, -height, 0), top, .086, wood[0]);
      parts.rod(top, offset(post(0), 0, .54, 0), .062, wood[2]);
    }
    parts.rod(post(-1.28), post(1.28), .064, wood[2]);
  }
  if (!f.roof) return;
  for (let i = 0; i < roofLeaves(f.roof); i++) {
    const x = (.5 + Math.floor(i / 2)) * .23 * (i % 2 ? -1 : 1);
    const p = offset(post(x), 0, .58 - Math.abs(x) * .42, -.81);
    const snow = fraction(nest.id, i, 13) < world.seasons.snow;
    parts.leaf(p, x * .19, -.22, 1.92, .57, snow ? '#f0f6fa' : greens[i % 4], x * -.36);
  }
  const marks = roofFlowers(world, nest, f.roof);
  marks.forEach(({ flower, id }, i) => {
    const x = (i - (marks.length - 1) / 2) * .48;
    const p = offset(post(x), 0, -.03 - Math.abs(x) * .42, 1.04);
    parts.bloom(p, flower.color, .153, 4, 1, 1.1);
    if (!world.characters.some(a => a.id === id)) {
      parts.rod(p, offset(p, 0, -.23, 0), .018, '#e7ad38');
      parts.oval(offset(p, 0, -.22, 0), flower.color, .056);
    }
  });
}

// 枕をたたく手にも、敷き葉の上で実際に使う中心と半径を渡す。
export function nestPillow(nest, f = furnishingsOf(nest)) {
  if (!f.pillow) return;
  const size = f.pillow / FURNISHING_CAPACITY.pillow;
  // 両端で眠る子も使えるよう、手前に細く敷いて、材料が増えると厚みを持たせる。
  return { center: point(nest.x + .5, .16, nest.y + .5 + .69),
    width: .82 + .25 * size, height: .08 + .095 * size + .08 * f.loft, depth: .08 + size * .19 };
}

export function pillowContact(nest, x, size) {
  const pillow = nestPillow(nest);
  if (!pillow) return;
  const { center, width, height } = pillow;
  const hand = x + (x < center.x ? 1 : -1) * size * .24;
  const u = THREE.MathUtils.clamp((hand - center.x) / width, -.86, .86);
  return offset(center, u * width, height * Math.sqrt(1 - u * u), 0);
}

function nestShape(parts, world, nest, target, abandoned, hideFrame) {
  const { origin, leaves, twigs, radius, spread, depth, actor, shelves } = nestFootprint(world, nest, abandoned);
  const f = furnishingsOf(nest);
  const { weave, rim } = nest.architecture;
  const wet = world.tiles[nest.y * world.width + nest.x].puddle;
  const tint = color => mixColor(color, '#61543e', abandoned ? .69 : wet * .54);
  target(nest, offset(origin, 0, .17, 0), radius);
  if (leaves + twigs > .02) parts.shade(origin, radius * spread * 1.5, radius * 1.33);
  // 交互に内外へ曲がる輪を少しずつずらして編む。縁の手入れと材料の量を別々に反映する。
  const loops = twigs > 0 ? Math.min(15, Math.ceil(Math.sqrt(twigs) * 10) + 3) : 0;
  // 寝床の両脇を低く編み、端で眠る子の頬に枝や葉先をかけない。
  const rise = a => abandoned ? 1 : 1 - .76 * Math.sin(a) ** 2;
  const edgePoint = (a, r, height) => offset(origin, Math.sin(a) * r * spread, height * rise(a), Math.cos(a) * r * depth);
  if (!abandoned && loops) for (let j = 0; j < 18; j++) {
    const a = tau * j / 18;
    parts.rod(edgePoint(a - .06, radius - .018, .002), edgePoint(a + .07, radius + loops * .015,
      loops * .036 + .056 * fraction(nest.id, j, 3)), .02, tint(willow[j % 6]));
  }
  // 太い枝の隙間にも細い蔓を渡す。端は一周してから交差させ、短く外へ逃がす。
  const strands = abandoned ? loops : loops * 2 + Math.ceil(loops / 2);
  for (let i = 0; i < strands; i++) {
    const count = abandoned ? Math.ceil(32 * Math.min(1, twigs)) : 51;
    const fine = i >= loops;
    const layer = fine ? (i * .742 % 1) * loops : i;
    const phase = tau * fraction(nest.id, i, 5);
    const tone = tint(willow[(i + Math.floor(i / 3)) % willow.length]);
    const girth = (fine ? .014 : .028) * (.87 + .31 * fraction(nest.id, i, 7));
    let last;
    for (let j = 0; j <= count; j++) {
      const a = j / 48 * tau + phase;
      const edge = rim[Math.floor(a / tau * 4) % 4];
      const loose = Math.max(0, (j - 48) / 3);
      const braid = 9 * a + i * Math.PI + .5 * Math.sin(a * 4);
      const r = radius + layer * .014 + (.036 + .022 * weave) * Math.cos(braid)
        + .023 * Math.sin(3 * a + phase) + (fine ? .037 : 0) + .088 * loose;
      const height = .042 + layer * (.036 + .012 * edge) + .026 * Math.sin(a * 5 + phase)
        + .022 * Math.sin(braid) + .035 * Math.cos(a * 2 + phase);
      const p = edgePoint(a, r, abandoned ? height * .31 : height);
      if (last) parts.rod(last, p, girth * (1 - .59 * loose), tone);
      last = p;
    }
  }
  // 内側の敷き葉は寝る子の足元に収め、縁の葉先だけを編み枝に沿わせて起こす。
  const count = Math.ceil(Math.sqrt(leaves) * 31);
  for (let i = 0; i < count; i++) {
    const angle = i * 2.4;
    const p = radial(origin, angle, -.12, .036 + f.loft * .012 + i * .0007);
    parts.leaf(p, angle, .026 + .026 * fraction(nest.x, nest.y, i),
      radius * (1 + .096 * fraction(nest.y, i, 18)), .82 + nest.materialTraits.leafWidth * .51,
      tint(bedding[i % 4]), .036 * Math.sin(i), 1.2, .21);
    if (!abandoned) {
      const incline = (.18 + .043 * loops + .12 * Math.sin(i)) * rise(angle);
      parts.leaf(edgePoint(angle, .58 * radius, .07), angle + .45 * Math.sin(i), incline,
        radius * (.57 + .094 * Math.cos(i)), .52, tint(bedding[(i + 1) % 4]), .26 * Math.sin(i), 1.23, .74);
    }
  }
  if (abandoned) return;
  const pillow = nestPillow(nest, f);
  if (pillow) parts.oval(pillow.center, '#acb761', pillow.width, pillow.height, pillow.depth);
  for (let i = 0; i < Math.ceil(f.mat * 40); i++) {
    const p = offset(origin, 0, .087, radius * .89 + i * .069);
    parts.rod(offset(p, -.47, 0, 0), offset(p, .47, 0, 0), .043, wood[i % 3]);
  }
  for (let i = 0; i < Math.ceil(f.decor * 80); i++) {
    parts.leaf(radial(origin, i * 2.4, radius, loops * .036 * rise(i * 2.4)), i * 2.4, .24, .38, .34, greens[i % 4]);
  }
  if (!hideFrame) nestRoof(parts, world, nest, origin, f);
  if (actor) {
    treasures(parts, shelves);
    const gift = nestDecoration(world, actor);
    if (gift) parts.bloom(offset(origin, .74, .36, .73), gift.color, .29, 5, 1, .76);
  }
}

// 来訪者の胴からカメラまでを調べる。見張り台の階段は本体より手前まで張り出す。
export function blocksGuest(site, camera, guest) {
  if (!site.parts.length) return false;
  const origin = point(guest.x, guest.y + .32, guest.z);
  const ray = new THREE.Ray(origin, point().subVectors(camera.position, origin).normalize());
  const x = site.x + .5, z = site.y + .5;
  const box = new THREE.Box3(), hit = point();
  function crosses(left, right, bottom, top, back, front) {
    box.min.set(x + left, bottom, z + back);
    box.max.set(x + right, top, z + front);
    return box.containsPoint(origin) || ray.intersectBox(box, hit) !== null &&
      hit.distanceToSquared(origin) < camera.position.distanceToSquared(origin);
  }
  const complete = site.parts.length >= 3;
  const arch = site.kind === 'arch', tower = site.kind === 'lookout';
  if (arch || !complete) {
    const height = complete ? 1.8 : .68;
    const depth = arch ? .25 : .85;
    return crosses(-1.18, -.68, 0, height, -depth, depth) || crosses(.68, 1.18, 0, height, -depth, depth)
      || complete && crosses(-1, 1, height, 2.5, -depth, depth);
  }
  return crosses(-1.18, 1.18, 0, 2.56, -.94, .94) || tower && crosses(-.56, .56, 0, 1.55, .85, 2.22);
}

function building(parts, site, flag, target) {
  const at = (dx, h, dz) => point(site.x + .5 + dx, h, site.y + .5 + dz);
  const stage = site.parts.length;
  const tower = site.kind === 'lookout', arch = site.kind === 'arch';
  const height = stage < 3 ? .68 : tower ? 2.46 : 1.8;
  if (stage) parts.shade(at(0, 0, 0), 1.78, 1.38);
  target(site, at(0, height / 2, 0), 1.07);
  for (const side of [-1, 1]) {
    parts.plank(at(side * .93, .1, 0), .29, .19, stage ? 1.55 : .38, wood[1]);
    if (!stage) continue;
    for (const z of arch ? [0] : [-.65, .65]) {
      const p = at(side * .93, height, z);
      parts.rod(at(side * .93, 0, z), p, .094 + site.materialTraits.branchSpread * .04, wood[2]);
      if (stage >= 2) parts.leaf(at(side * .93, .23, z), side, .68, .45, .32, greens[0]);
      if (!arch && !tower && stage >= 3) {
        for (let i = 0; i < 9; i++) {
          const y = .12 + i * .195;
          if (z > 0) parts.rod(at(side * .93, y, -.7), at(side * .93, y, .7), .112, wood[i % 3]);
          else parts.rod(at(-1, y, z), at(1, y, z), .112, wood[i % 3]);
        }
      }
    }
  }
  if (stage < 3) return;
  if (arch) {
    for (let i = 0; i < 12; i++) {
      const curve = t => at(.93 * Math.cos(t * Math.PI / 12), height + .62 * Math.sin(t * Math.PI / 12), 0);
      parts.rod(curve(i), curve(i + 1), .105, wood[0]);
      if (stage === 4) {
        parts.leaf(curve(i), i, .71, .48, .42, greens[2]);
        parts.bloom(offset(curve(i), 0, .036, .118), [flag, '#fe9182', '#fffdf1'][i % 3], .18, 5, 1, .91);
      }
    }
  } else if (tower) {
    parts.plank(at(0, 1.62, 0), 2.26, .154, 1.68, wood[1]);
    for (let i = 0; i < 8; i++) parts.plank(at(0, 1.47 - .19 * i, .91 + .17 * i), .81, .113, .245, wood[i % 3]);
    for (const z of [-.65, .65]) parts.rod(at(-1.09, height, z), at(1.09, height, z), .085, wood[0]);
  } else {
    parts.plank(at(0, .075, 0), 1.96, .141, 1.51, wood[1]);
    for (let i = 0; i < 9; i++) {
      const y = .113 + i * .196;
      parts.rod(at(i > 6 ? -1 : .04, y, .66), at(1, y, .66), .107, wood[i % 3]);
    }
    parts.plank(at(.49, .99, .77), .51, .54, .07, '#e7a03c');
    if (stage === 4) {
      for (let i = 0; i < 10; i++) for (const side of [-1, 1]) {
        parts.leaf(at(0, 2.52, i * .211 - .96), side * Math.PI / 2, -.41, 1.51, .63, greens[i % 3]);
      }
    }
  }
  if (stage === 4 && !arch) {
    parts.rod(at(0, height, 0), at(0, 3.04, 0), .03, wood[0]);
    parts.plank(at(.21, 2.9, 0), .42, .24, .026, flag);
  }
  for (const { slot } of site.renovations) {
    if (slot === 0) parts.plank(at(0, .137, 1.08), 2.52, .162, .75, wood[2]);
    if (slot === 1) for (let i = -4; i <= 4; i++) parts.leaf(at(i * .24, 1.88, .64), 0, -.21, .74, .62, greens[2]);
    if (slot === 2) for (const s of [-1, 1]) parts.bloom(at(s * .93, 1.26, .81), flag, .21, 5, 1, 1);
  }
  const use = site.usage?.kind;
  if (use === 'shelter') parts.plank(at(0, 1.52, .9), 1.79, .113, .84, '#469a95');
  if (use === 'store') parts.plank(at(.52, .34, 1.01), .8, .56, .61, wood[1]);
  if (use === 'meeting') for (const s of [-1, 1]) parts.oval(at(s * .93, 1.41, .84), '#ffd38a', .146, .19, .146, 'lantern');
}

function drawVillage(parts, world, near) {
  const village = villageFeatures(world);
  if (!village) return;
  const { paths, features } = village;
  for (const [i, tile] of world.tiles.entries()) {
    const feature = features.get(i);
    if ((!paths[i] && !feature) || tile.terrain !== 'land' || tile.shallow || tile.puddle > .12) continue;
    const x = i % world.width + .5, z = Math.floor(i / world.width) + .5;
    if (!near({ x, y: z })) continue;
    const p = point(x, 0, z);
    if (feature?.square) {
      for (const s of [-1, 1]) {
        parts.plank(offset(p, 0, .012, .246 * s), .985, .042, .475, s > 0 ? '#bda37f' : '#cfac81');
      }
      if (feature.flag) parts.plank(offset(p, 0, .036, 0), .29, .015, .29, feature.flag, .78);
    } else if (feature) {
      const h = feature.flower ? .18 : .59;
      parts.plank(offset(p, 0, h * .75, .41), .87, .086, .065, wood[1]);
      for (const s of [-1, 1]) {
        const foot = offset(p, s * .4, 0, .41);
        const top = offset(foot, 0, h, 0);
        parts.rod(foot, top, .065, wood[0]);
        parts.oval(top, feature.color, .063);
      }
    } else if (tile.wear > PATH_WEAR) {
      parts.oval(p, '#c1aa8b', .37, .041, .354);
      for (let j = 0; j < 4; j++) if (paths[i] & (1 << j)) {
        const a = j * Math.PI / 2;
        parts.oval(offset(p, Math.sin(a) * .42, 0, -Math.cos(a) * .42), '#cbb594', .14, .029, .141);
      }
    }
  }
}

export function drawLanterns(parts, world, near, hiddenLanterns) {
  const lights = [];
  for (const nest of world.nests) if (near(nest)) {
    if (hiddenLanterns.has(nest)) continue;
    const lamps = nestLanterns(world, nest);
    lanterns(parts, nest, lamps);
    lights.push(...lamps);
  }
  return lights;
}

export function drawHomes(parts, world, near, target, hiddenFrames) {
  drawVillage(parts, world, near);
  for (const nest of world.nests) if (near(nest)) nestShape(parts, world, nest, target, false, hiddenFrames.has(nest));
  for (const nest of world.abandonedNests) if (near(nest)) nestShape(parts, world, nest, target, true);
  const marks = groupMarks(world.groups);
  for (const site of world.settlements) if (near(site)) building(parts, site, marks.get(site.groupId)?.color ?? '#ffe49a', target);
}
