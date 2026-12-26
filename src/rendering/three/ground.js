import * as THREE from '../../vendor/three.module.js';
import { hashString } from '../../core/random.js';
import { clamp } from '../../core/config.js';
import { CREEK_DEPTH } from '../../simulation/landscape.js';
import { seasonInfo } from '../../simulation/time.js';
import { isSnowing } from '../../simulation/seasons.js';
import { hash } from '../hash.js';
import { seasonBlend } from '../seasons.js';
import { PATH_WEAR } from '../path-clover.js';
import { moonlight } from '../moonlight.js';
import { createMeadow, WOODLAND_DISTANCE } from './meadow-grass.js';
import { sunDirection } from './sky.js';
import { branchTips } from './grove.js';
import { treeScale } from './botany.js';
import { createGroundDetails } from './meadow-details.js';

// 池・浅瀬・水たまり・溝は同じ高さの水面と土の交線を岸にする。
// 草も同じ標高を読む。地図の外には調査対象のない草地が続く。
const SUB = 4;
const WATER = -.025;
const grassColors = [0x70964d, 0x518550, 0xbbaa54, 0x979275];
const soil = new THREE.Color(0xb08a65);
const gravel = new THREE.Color(0x817a5f);
const snow = new THREE.Color(0xe5f1ff);
const dry = new THREE.Color(0xb89957);

function grainTexture() {
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  // 繰り返しの境目をまたいで低周波の色むらと細かい土の粒を重ねる。
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    let value = 180;
    for (let scale = 1; scale <= 64; scale *= 4) {
      const i = Math.floor(x / scale), j = Math.floor(z / scale);
      const wrap = n / scale, u = x / scale - i, v = z / scale - j;
      const a = hash(i, j), b = hash((i + 1) % wrap, j);
      const c = hash(i, (j + 1) % wrap), d = hash((i + 1) % wrap, (j + 1) % wrap);
      const noise = ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) / 4294967296;
      value += (noise - .5) * (scale === 1 ? 143 : 70);
    }
    const index = (z * n + x) * 4;
    data[index] = data[index + 1] = data[index + 2] = Math.min(255, value);
    data[index + 3] = 255;
  }
  // Rの連続した凹凸に加え、Gに砂粒、Bに水底の玉石の陰と明るい上面を刻む。
  for (let k = 1; k <= 2; k++) {
    for (let i = 0; i < (k === 1 ? 2400 : 730); i++) {
      const h = hash(i, 72 + k), cx = h % n, cz = (h >>> 10) % n;
      const angle = h * .012, cosine = Math.cos(angle), sine = Math.sin(angle);
      const radius = (k === 1 ? 1.3 : 4) + ((h >>> 19) % 23) * (k === 1 ? .13 : .57);
      const extent = Math.ceil(radius * 1.3);
      for (let dx = -extent; dx <= extent; dx++) for (let dz = -extent; dz <= extent; dz++) {
        const u = (cosine * dx + sine * dz) / radius, v = (cosine * dz - sine * dx) / (radius * .79);
        const d = u * u + v * v;
        if (d > 1.4) continue;
        const id = (((cz + dz + n) % n) * n + (cx + dx + n) % n) * 4 + k;
        const light = .49 + Math.max(0, 1 - d) * .25 - (.19 * dx + .25 * dz) / radius;
        const shade = .69 + (h % 31) * .015;
        if (d > 1) data[id] *= .58;
        else data[id] = Math.min(255, 240 * light * shade + data[id] * .13);
      }
    }
  }
  // 遠ざかって草の立体を減らしても、草房の葉の筋と根元の陰を残す。
  // αに入れておき、茶色い道と水面には使わない。
  for (let i = 0; i < 23000; i++) {
    const h = hash(i, 41), x = h % n, z = (h >>> 10) % n;
    const angle = h * .001, length = 4 + (h >>> 19) % 11;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    for (let j = 0; j < length; j++) {
      const u = (x + Math.floor(j * dx) + n) % n, v = (z + Math.floor(j * dz) + n) % n;
      data[(v * n + u) * 4 + 3] = 53 + 202 * j / length;
    }
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// 外側の1マスまでは草の根と水際に使う等間隔の格子。林の奥へ行くほど間隔を広げる。
const outskirts = [2, 4, 7, 12, 21, 26, 32, 42];
function terrainCoordinate(i, length) {
  if (i < 0) return -outskirts[-i - 1];
  const beyond = i - (length + 2) * SUB;
  if (beyond > 0) return length + outskirts[beyond - 1];
  return i / SUB - 1;
}

function landscape(width, height, grain) {
  const cols = (width + 2) * SUB + 1, rows = (height + 2) * SUB + 1;
  const margin = outskirts.length, strideX = cols + 2 * margin;
  const geometry = new THREE.PlaneGeometry(1, 1, strideX - 1, rows + 2 * margin - 1);
  const { position, uv } = geometry.attributes;
  const color = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
  geometry.setAttribute('color', color);
  const powder = new THREE.BufferAttribute(new Float32Array(position.count), 1);
  geometry.setAttribute('powder', powder);
  const samples = new Uint8Array(cols * rows * 4);
  const field = new THREE.DataTexture(samples, cols, rows);
  field.magFilter = field.minFilter = THREE.LinearFilter;
  const base = new THREE.Color();
  const tint = new THREE.Color();
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: grain, vertexColors: true }));
  ground.material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float powder; varying float cover, fieldHeight;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n fieldHeight = position.y; cover = powder;');
    shader.fragmentShader = 'varying float cover, fieldHeight;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec4 soilTexture = texture2D(map, vMapUv);
      float dirt = mix(soilTexture.g,soilTexture.b,1. - smoothstep(-.14,-.032,fieldHeight));
      float mat = soilTexture.r * (1. + (soilTexture.a - .76) * .92);
      float frost = .99 + .10 * soilTexture.r;
      diffuseColor.rgb *= mix(mix(dirt,mat,vColor.a),frost,cover);
    `);
  };
  ground.receiveShadow = true;
  for (let i = 0; i < position.count; i++) {
    const x = terrainCoordinate(i % strideX - margin, width);
    const z = terrainCoordinate(Math.floor(i / strideX) - margin, height);
    // 林の足元は平らに保ち、遠くの木立の間にだけ丘の稜線をのぞかせる。
    const outside = Math.max(-x, x - width, -z, z - height);
    const hill = THREE.MathUtils.smoothstep(outside, 21, 42);
    const level = hill ? hill * (7 + 2.6 * Math.sin(x * .21 + z * .13) + 1.7 * Math.cos(z * .38 - x * .27)) : 0;
    position.setXYZ(i, x, level, z);
    uv.setXY(i, x / 5, z / 5);
  }
  const count = width * height, stride = 8;
  const data = new Float32Array((count + 1) * stride);
  data[count * stride] = .52;
  const bedding = new Float32Array(count);
  const index = (x, z) => (x < 0 || x >= width || z < 0 || z >= height ? count : x + z * width) * stride;
  let previousSeed;
  const variation = new Float32Array(position.count);
  const hollows = new Float32Array(position.count);
  const dirty = new Uint8Array(count + 1);
  // 外周のマスから湿りだけを引き継ぐ。四辺では辺に沿って補間し、角では同じマスを読む。
  function edgeMoisture(x, z) {
    const u = clamp(x - .5, 0, width - 1), v = clamp(z - .5, 0, height - 1);
    const a = index(Math.floor(u), Math.floor(v)), b = index(Math.ceil(u), Math.ceil(v));
    return THREE.MathUtils.lerp(data[a + 1], data[b + 1], u % 1 + v % 1);
  }
  let previousColor, previousSnow;
  function update(world, seed, season) {
    const cover = world.seasons.snow;
    const blend = Math.round(seasonBlend(season.progress) * 100) / 100;
    const code = season.index + blend;
    const newSeed = previousSeed !== seed;
    const all = newSeed || previousColor !== code || previousSnow !== cover;
    if (newSeed) {
      for (let i = 0; i < variation.length; i++) {
        const col = i % strideX - margin, row = Math.floor(i / strideX) - margin;
        variation[i] = hash(col, row, seed) / 4294967296 - .5;
        // 雨量は一マス単位。表面のくぼみはマスの境界を越えて連続させる。
        const x = col / 6, z = row / 6;
        const a = Math.floor(x), b = Math.floor(z);
        const u = THREE.MathUtils.smoothstep(x - a, 0, 1), v = THREE.MathUtils.smoothstep(z - b, 0, 1);
        hollows[i] = ((hash(a, b, seed) * (1 - u) + hash(a + 1, b, seed) * u) * (1 - v)
          + (hash(a, b + 1, seed) * (1 - u) + hash(a + 1, b + 1, seed) * u) * v) / 4294967296 - .5;
      }
      previousSeed = seed;
    }
    previousColor = code;
    previousSnow = cover;
    base.setHex(grassColors[season.index]).lerp(tint.setHex(grassColors[(season.index + 1) % 4]), blend);
    dirty.fill(0);
    bedding.fill(0);
    // 敷き葉や火床に草が生えないよう、周りの草までなだらかに低くする。
    const sites = [...world.nests, ...world.abandonedNests];
    if (world.campfire) sites.push(world.campfire);
    for (const site of sites) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const at = index(site.x + dx, site.y + dz) / stride;
        if (at < count) bedding[at] = Math.max(bedding[at], 1 - .33 * (dx * dx + dz * dz));
      }
    }
    let changed = all;
    for (let i = 0; i < count; i++) {
      const t = world.tiles[i], at = i * stride;
      const creek = world.landscape.channels[i];
      const water = t.terrain === 'water' ? 1 : t.shallow;
      // 比較も格納も同じ精度にして、毎フレームの地表再構築を避ける。
      if (!all && data[at] === Math.fround(t.grass) && data[at + 1] === Math.fround(t.moisture)
        && data[at + 2] === Math.fround(t.wear) && data[at + 3] === Math.fround(water)
        && data[at + 4] === Math.fround(t.puddle) && data[at + 5] === Math.fround(creek)
        && data[at + 6] === bedding[i] && data[at + 7] === Math.fround(t.shade)) continue;
      data[at] = t.grass;
      data[at + 1] = t.moisture;
      data[at + 2] = t.wear;
      data[at + 3] = water;
      data[at + 4] = t.puddle;
      data[at + 5] = creek;
      data[at + 6] = bedding[i];
      data[at + 7] = t.shade;
      dirty[i] = 1;
      if (i < width || i >= count - width || i % width === 0 || i % width === width - 1) dirty[count] = 1;
      changed = true;
    }
    if (!changed) return;
    let heightsChanged = newSeed;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i);
      const outside = Math.max(-x, x - width, -z, z - height);
      if (outside > 1) {
        if (!dirty[count]) continue;
        const fade = 1 - THREE.MathUtils.smoothstep(outside, 1, WOODLAND_DISTANCE);
        const dryness = clamp((.48 - edgeMoisture(x, z)) * 2.2);
        powder.setX(i, cover);
        tint.copy(base).lerp(dry, dryness * fade).multiplyScalar(.81 + variation[i] * .36).lerp(snow, cover);
        tint.multiplyScalar(1 - .39 * THREE.MathUtils.smoothstep(outside, 2, 11));
        color.setXYZW(i, tint.r, tint.g, tint.b, .84 * (1 - cover * .92));
        continue;
      }
      const left = Math.floor(x - .5), top = Math.floor(z - .5);
      const a = index(left, top), b = index(left + 1, top);
      const c = index(left, top + 1), d = index(left + 1, top + 1);
      if (!all && !dirty[a / stride] && !dirty[b / stride] && !dirty[c / stride] && !dirty[d / stride]) continue;
      const u = x - .5 - left, v = z - .5 - top;
      const sample = k => (data[a + k] * (1 - u) + data[b + k] * u) * (1 - v)
        + (data[c + k] * (1 - u) + data[d + k] * u) * v;
      const noise = variation[i], grass = sample(0);
      const moisture = outside > -.5 ? edgeMoisture(x, z) : sample(1);
      const cell = index(Math.floor(x), Math.floor(z));
      const channel = data[cell + 5];
      const creek = channel >= CREEK_DEPTH ? clamp((sample(5) / channel - .58) * 4) : 0;
      const wear = data[cell + 2] > PATH_WEAR ? sample(2) : 0;
      const path = clamp((wear + Math.min(wear, .2) * (noise + hollows[i]) - .07) * 3.1);
      const pond = clamp((sample(3) - .32 + noise * .11 + hollows[i] * .24) * 1.55);
      // 地表の水量が増えても、水たまりの間に湿った草や土を残す。
      const damp = sample(4);
      const puddle = data[cell + 4] > .035
        ? clamp((damp * .56 + hollows[i] + noise * .34 - .54) * 4) : 0;
      const wet = Math.max(pond, puddle, data[cell + 4] > .05 ? creek : 0);
      const dirt = Math.max(path, creek, clamp(pond * 3), clamp(wet * .84), clamp(.44 - grass * 1.4));
      const bed = sample(6), shade = sample(7);
      // くぼみから順に草房を雪の下へ収め、一面に縮んだ葉先だけが残るのを防ぐ。
      const exposedGrass = 1 - THREE.MathUtils.smoothstep(cover * (1 + .8 * hollows[i]), .14, .46);
      const growth = clamp((.32 + grass) * (1 - dirt) * exposedGrass * clamp(1 - bed * 1.8));
      const level = -.002 + noise * .022 - pond * .25 - Math.max(0, wet - pond) * .07;
      // 草や足跡だけの変化で地形全体の法線を作り直さないよう、頂点と同じ精度で比べる。
      heightsChanged ||= position.getY(i) !== Math.fround(level);
      position.setY(i, level);
      tint.copy(base).lerp(dry, clamp((.48 - moisture) * 2.2)).lerp(soil, dirt)
        .lerp(gravel, pond).multiplyScalar((.81 + noise * .36) * (1 - wet * .26));
      // 浅いくぼみには雪の白さが残る。水際の位置は水深と同じ地表の高さで決める。
      const blanket = cover * (1 - THREE.MathUtils.smoothstep(WATER - level, -.01, .12)) * (1 - path * .5);
      powder.setX(i, blanket);
      tint.lerp(snow, blanket);
      tint.multiplyScalar((1 - .37 * shade) * (1 - bed * .57) * (1 - .23 * damp));
      color.setXYZW(i, tint.r, tint.g, tint.b, growth);
      const at = ((z + 1) * SUB * cols + (x + 1) * SUB) * 4;
      samples[at] = Math.round(growth * 255);
      samples[at + 1] = Math.round(clamp(.5 - moisture) * 255);
      samples[at + 2] = Math.round(clamp(level + .5) * 255);
      samples[at + 3] = Math.round(shade * 255);
    }
    field.needsUpdate = true;
    color.needsUpdate = powder.needsUpdate = true;
    if (heightsChanged) {
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    }
  }
  return { ground, field, base, update };
}

// 樹影は庭を二度描かずに、幹と実際の枝先を高さ別のマスクへ写す。
// 反射光線と各高さの交点を水面の傾きに応じて読む。
function treeReflection(width, height) {
  const density = 6, w = density * width, h = density * height;
  const data = new Uint8Array(w * h * 4);
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  function cloud(x, z, radius, channel, opacity) {
    const r = radius * density, u = x * density, v = z * density;
    for (let row = Math.max(0, Math.floor(v - r)); row < Math.min(h, v + r); row++) {
      for (let col = Math.max(0, Math.floor(u - r)); col < Math.min(w, u + r); col++) {
        const dist = ((row + .5 - v) ** 2 + (col + .5 - u) ** 2) / (r * r);
        const i = (row * w + col) * 4 + channel;
        data[i] = Math.max(data[i], clamp((1 - dist) * 4) * opacity * 255);
      }
    }
  }
  function update(world) {
    data.fill(0);
    const { foliage } = seasonInfo(world);
    for (const tree of world.trees) {
      const size = treeScale(tree);
      cloud(tree.x + .5, tree.y + .5, size * .29, 0, 1);
      for (const tip of branchTips(tree)) {
        const level = tip.y < 1.4 ? 1 : tip.y < 2.5 ? 2 : 3;
        cloud(tip.x, tip.z, size * (1.07 + .39 * foliage), level, foliage * tree.vitality);
      }
    }
    texture.needsUpdate = true;
  }
  return { texture, update };
}

function waterSurface(width, height, grain, clock, field) {
  const geometry = new THREE.PlaneGeometry(width, height);
  geometry.rotateX(-Math.PI / 2).translate(width / 2, WATER, height / 2);
  const material = new THREE.MeshLambertMaterial({ color: 0x357e78, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  const moon = new THREE.Vector4(), resident = new THREE.Vector4();
  const sky = new THREE.Vector4(), sun = new THREE.Vector3();
  const reflection = treeReflection(width, height);
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      grain: { value: grain }, moon: { value: moon }, resident: { value: resident },
      sky: { value: sky }, sunDirection: { value: sun }, clock,
      groundField: { value: field }, canopy: { value: reflection.texture },
    });
    shader.vertexShader = 'varying vec2 waterPos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n waterPos = position.xz;');
    shader.fragmentShader = `
      varying vec2 waterPos;
      uniform vec4 resident, moon;
      uniform vec4 sky;
      uniform vec3 sunDirection;
      uniform float clock;
      uniform sampler2D grain, groundField, canopy;
      vec4 crown(vec2 pos) {
        vec2 coord = pos / vec2(${width}.,${height}.);
        if (min(coord.x,coord.y) <= 0. || max(coord.x,coord.y) >= 1.) return vec4(0.);
        return texture2D(canopy,coord);
      }
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 uv = waterPos * vec2(.037,.104);
      float ripple = texture2D(grain, uv + vec2(clock * .008,0.), 1.5).r
        + texture2D(grain, uv * .66 - vec2(0., clock * .013), 1.5).r - 1.41;
      vec2 slope = vec2(sin(waterPos.x * 5.5 + clock) * .008 + ripple * .056,
        cos(waterPos.y * 13. - clock * 2.5) * .007 + ripple * .042);
      if (sky.y > 0.) {
        vec2 drop = waterPos * 1.6;
        float phase = texture2D(grain, floor(drop) * .057).r * 13.;
        float age = fract(clock * 1.8 + phase);
        float ring = length(fract(drop) - .5 + .15 * vec2(sin(phase),cos(phase))) - age * .35;
        slope.y += .16 * (1. - age) * exp(-ring * ring * 870.);
      }
      vec3 p = vec3(waterPos.x, ${WATER}, waterPos.y);
      vec3 incident = isOrthographic ? vec3(0., -1., 0.) : normalize(p - cameraPosition);
      vec3 ray = reflect(incident, normalize(vec3(slope.x,1.,slope.y)));
      float fresnel = pow(1. - clamp(ray.y, 0., 1.), 3.);
      float cloud = smoothstep(.69, .82, textureLod(grain, ray.xz * .48 + uv * .055, 4.3).r);
      vec3 reflected = mix(vec3(.007,.022,.067), vec3(.17,.31,.49) + .28 * cloud, sky.x);
      float glint = pow(max(0., dot(ray, sunDirection)), 140.);
      reflected += vec3(1., .91, .73) * glint * sky.x * sky.z * 3.6;
      vec2 offset = ray.xz / max(.14,ray.y);
      float leaves = max(crown(waterPos + offset * 1.08).g,
        max(crown(waterPos + offset * 2.).b, crown(waterPos + offset * 3.).a));
      float bark = 0.;
      for (int i = 0; i < 5; i++) {
        bark = max(bark,crown(waterPos + offset * (.13 + .27 * float(i))).r);
      }
      float detail = texture2D(grain, waterPos * .079 + offset * .24, 1.).r;
      reflected = mix(reflected, vec3(.049,.073,.034) * (.16 + sky.x),
        clamp(bark + leaves * smoothstep(.45,.78,detail), 0., .94));
      if (moon.w > 0.) {
        // 水面に沿った細いさざ波で、月像の縁とその手前の反射を分ける。
        vec2 wave = waterPos * vec2(.055,.38);
        float crest = textureLod(grain, wave + vec2(0.,clock*.037), 1.6).r - .705;
        crest += .18*sin(waterPos.y*36. + sin(waterPos.x*7.) + clock*3.1);
        vec2 d = waterPos - moon.xy + slope * vec2(5., 12.);
        d += vec2(crest*.64, crest*1.44);
        float shape = sqrt(max(0., .34 - d.y * d.y));
        float phase = moon.z > 0. ? d.x : -d.x;
        float lit = smoothstep(-.04,.04, phase - (1. - abs(moon.z) * 2.) * shape);
        lit *= 1. - smoothstep(.55,.6,length(d));
        float trail = exp(-1.2*d.x*d.x - .19*d.y*d.y);
        reflected += vec3(.28,.55,1.) * moon.w * trail * (.24 + 2.2*smoothstep(.14,.33,crest));
        reflected += vec3(.67,.82,1.) * moon.w * (lit * 3. + .46 / (1. + dot(d,d)));
      }
      // 反射光線と追従中の子の丸い体との交差。二度目の庭の描画は不要。
      vec3 delta = resident.xyz - p;
      float along = dot(delta, ray);
      float distance2 = max(0., dot(delta, delta) - along * along);
      if (along > 0. && resident.w > 0.) {
        float silhouette = 1. - smoothstep(.67,1.,distance2 / (resident.w * resident.w));
        reflected = mix(reflected, vec3(1.,.71,.24) * (.43 + .4 * sky.x), silhouette);
      }
      vec2 uvGround = (waterPos * ${SUB}. + ${SUB}.5) / vec2(textureSize(groundField, 0));
      vec4 bottom = texture2D(groundField, uvGround);
      float waterDepth = ${WATER + .5} - bottom.b;
      float depth = smoothstep(.0, .205, waterDepth);
      float shore = 1. - smoothstep(.0, .027, waterDepth);
      outgoingLight = mix(outgoingLight * vec3(.44,.38,.49), reflected, .67 + fresnel * .32);
      outgoingLight *= (1. - .51 * bottom.a) * (1. - .49 * shore);
      diffuseColor.a = clamp(.4 + depth * .26 + fresnel * .44 + glint * .46, 0., .96);
      // 水際は浅いほど地面を透かし、雪の上では広めになじませる。深いところの反射は残す。
      diffuseColor.a *= smoothstep(0., mix(.036, .064, sky.w), waterDepth);
      #include <opaque_fragment>
    `);
  };
  return { mesh, reflection, update({ world, day, residents, arc, altitude, clear }) {
    const light = moonlight(world);
    moon.set(0, 0, 0, 0);
    if (light?.x != null) moon.set(light.x + .5, light.y + .5,
      light.fraction * (light.waxing ? 1 : -1), light.strength);
    sky.set(day, Number(world.weather === 'rain' && !isSnowing(world)), clear, world.seasons.snow);
    sunDirection(sun, arc, altitude);
    const subject = residents.find(r => r.figure.focused);
    if (subject) resident.set(subject.x, subject.size * .52, subject.z, subject.size * .46);
    else resident.set(0, 0, 0, 0);
  } };
}

export function createGround(scene) {
  const grain = grainTexture();
  const clock = { value: 0 };
  const details = createGroundDetails(scene, clock, grain);
  let terrain, grass, water, previous, tick;
  const meshes = [];
  function update(frame) {
    const { world, time } = frame;
    if (!terrain) {
      terrain = landscape(world.width, world.height, grain);
      grass = createMeadow(terrain.field, terrain.base, clock, SUB);
      water = waterSurface(world.width, world.height, grain, clock, terrain.field);
      meshes.push(terrain.ground, grass.mesh, water.mesh);
      scene.add(...meshes);
    }
    if (previous !== world || tick !== world.tick) {
      terrain.update(world, hashString(world.config.seed), seasonInfo(world));
      water.reflection.update(world);
      previous = world;
      tick = world.tick;
    }
    clock.value = time;
    grass.update(frame);
    water.update(frame);
    details.update(frame);
  }
  function dispose() {
    details.dispose();
    grass?.dispose();
    water?.reflection.texture.dispose();
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    terrain?.field.dispose();
    grain.dispose();
  }
  return { update, dispose };
}
