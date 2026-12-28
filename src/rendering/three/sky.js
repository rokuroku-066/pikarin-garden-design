import * as THREE from '../../vendor/three.module.js';
import { seasonInfo } from '../../simulation/time.js';
import { isSnowing } from '../../simulation/seasons.js';
import { TICKS_PER_DAY, clamp } from '../../core/config.js';
import { moonPhase } from '../moonlight.js';
import { hash } from '../hash.js';
import { createHorizon } from './horizon.js';

const RAIN_TRANSITION_TICKS = 12;

// world は同じオブジェクトのまま更新されるため、切り替え前の空は描画側だけに残す。
function weatherState(world, tick, previous) {
  const type = isSnowing(world) ? 'snow' : world.weather;
  const weather = { type, tick: world.tick, rain: Number(type === 'rain'), sunny: Number(type === 'sunny'),
    clear: type === 'sunny' ? 1 : type === 'cloudy' ? .36 : .12 };
  if (!previous || type === 'snow' || previous.type === 'snow') return weather;
  let change = previous.change;
  if (previous.type !== type) {
    if (previous.type !== 'rain' && type !== 'rain') return weather;
    // 数 tick まとめて進んだ場合も、天気が変わった時刻から数える。
    const start = world.diary.findLast(e => e.type === 'weather' && e.tick > previous.tick)?.tick ?? world.tick;
    change = { start, clear: previous.clear, sunny: previous.sunny, rain: previous.rain };
  }
  if (change && tick - change.start < RAIN_TRANSITION_TICKS) {
    const blend = THREE.MathUtils.smoothstep(tick - change.start, 0, RAIN_TRANSITION_TICKS);
    weather.change = change;
    weather.clear = THREE.MathUtils.lerp(change.clear, weather.clear, blend);
    weather.sunny = THREE.MathUtils.lerp(change.sunny, weather.sunny, blend);
    weather.rain = THREE.MathUtils.lerp(change.rain, weather.rain, blend);
  }
  return weather;
}

// 庭は朝6時から始まる。時刻欄の分に丸めず、日の長さと光の向きを同じ表示時刻から求める。
export function skyState(world, fraction = 0, previous) {
  const tick = world.tick + fraction;
  const hour = (tick + TICKS_PER_DAY / 4) % TICKS_PER_DAY * 24 / TICKS_PER_DAY;
  const { dayLength } = seasonInfo({ tick, config: world.config });
  const arc = (hour - 13) / dayLength * Math.PI;
  const altitude = Math.cos(arc);
  const weather = weatherState(world, tick, previous);
  return { arc, altitude, day: arc > 0 ? THREE.MathUtils.smoothstep(altitude, -.085, .32)
    : THREE.MathUtils.smoothstep(altitude, -.29, .045),
    weather, clear: weather.clear, wet: weather.type === 'snow' ? 1 : weather.rain };
}

// 水面の反射、影、木漏れ日は同じ光線に合わせる。夜は月光を斜め後方から当てる。
export function sunDirection(out, arc, altitude) {
  const moon = 1 - THREE.MathUtils.smoothstep(altitude, -.24, -.02);
  return out.set(Math.sin(arc) * .72 * (1 - moon) + moon * .68,
    .68 + Math.max(0, altitude) * 1.25 + .31 * moon, -.82 + .46 * Math.max(0, altitude)).normalize();
}

// 光源から見た横・縦の軸で、地図の中心からの移動量を影の1画素単位にそろえる。
function alignShadow(target, axis, step) {
  const distance = target.dot(axis);
  target.addScaledVector(axis, Math.round(distance / step) * step - distance);
}

function precipitation(scene) {
  const count = 2300;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  const snow = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: 0xffffff, transparent: true, opacity: .87, size: .096, depthWrite: false,
  }));
  const rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: 0xe0f5ff, transparent: true, opacity: .26, depthWrite: false,
  }));
  const face = new THREE.Vector4();
  const rainfall = { value: 0 };
  // レンズ直前の大粒を弱め、奥には大気の霧をそのまま使う。
  for (const { material } of [rain, snow]) {
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying float visibility;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        visibility = smoothstep(.9, 4.8, -mvPosition.z);`);
      shader.fragmentShader = 'varying float visibility;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        diffuseColor.a *= visibility;
        #include <opaque_fragment>`);
      if (material.isPointsMaterial) {
        shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', `
          gl_PointSize = min(17., gl_PointSize * (.82 + .69 * fract(float(gl_VertexID)*.618)));
          #include <logdepthbuf_vertex>`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_particle_fragment>', `
          float radius = length(gl_PointCoord - .5);
          diffuseColor.a *= 1. - smoothstep(.14,.5,radius);`);
      } else {
        shader.uniforms.face = { value: face };
        shader.uniforms.rainfall = rainfall;
        shader.vertexShader = 'uniform vec4 face; uniform float rainfall;\n' + shader.vertexShader.replace('#include <logdepthbuf_vertex>', `
          // 一本の雨筋の両端に同じ出始めを割り当て、まばらな小雨から本降りにする。
          float start = .64 * fract(float(gl_VertexID / 2) * .618034);
          visibility *= smoothstep(start, start + .36, rainfall);
          if (face.w > 0. && mvPosition.z > face.z) {
            vec2 delta = mvPosition.xy * face.z / min(-.01, mvPosition.z) - face.xy;
            visibility *= mix(.08, 1., smoothstep(.42, .77, length(delta) / face.w));
          }
          // 雨筋の上端は薄くして、明るい一本線を残さない。
          visibility *= (gl_VertexID % 2 == 0) ? 1. : .12;
          #include <logdepthbuf_vertex>`);
      }
    };
  }
  snow.frustumCulled = rain.frustumCulled = false;
  scene.add(snow, rain);
  const seeds = Array.from({ length: count }, (_, i) =>
    [0, 1, 2, 3].map(k => hash(i, k, 173) / 4294967296));
  return ({ weather, center, time, camera, residents, day }) => {
    snow.visible = weather.type === 'snow';
    rain.visible = weather.rain > 0;
    if (!snow.visible && !rain.visible) return;
    if (rain.visible) {
      rainfall.value = weather.rain;
      rain.material.opacity = (.16 + day * .18) * (.6 + .4 * weather.rain);
      const subject = residents.find(r => r.figure.focused);
      if (subject && !camera.isOrthographicCamera) {
        const { x, z, size, actor } = subject;
        face.set(x, size * (actor.character.action === 'sleep' ? .34 : .55), z, 1).applyMatrix4(camera.matrixWorldInverse);
        face.w = size;
      } else face.w = 0;
    }
    const span = camera.isOrthographicCamera ? 54 : 24;
    const wrap = (x, c) => x - span * Math.floor((x - c) / span + .5);
    const fall = snow.visible ? 1.1 : 10;
    for (let i = 0; i < count; i++) {
      const [u, v, w, phase] = seeds[i];
      const age = v + time * fall * (.8 + .4 * phase) / 9;
      const y = 9 * (1 - (age % 1));
      const x = wrap(u * span + (snow.visible ? .38 * Math.sin(age * 6 + phase * 10) : -.09 * y), center.x);
      const z = wrap(w * span, center.z);
      if (snow.visible) positions.setXYZ(i, x, y, z);
      else {
        positions.setXYZ(2 * i, x, y, z);
        const length = .112 + .102 * phase;
        positions.setXYZ(2 * i + 1, x - .09 * length, y + length, z);
      }
    }
    geometry.setDrawRange(0, snow.visible ? count : count * 2);
    positions.needsUpdate = true;
  };
}

export function createSky(scene) {
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0xeeeecc, 12, 35);
  const sun = new THREE.DirectionalLight();
  const ambient = new THREE.HemisphereLight();
  const heart = new THREE.PointLight(0xffac42, 0, 5, 2);
  const hand = new THREE.PointLight(0xff9329, 0, 3.5, 2);
  const rim = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.radius = 2;
  sun.shadow.normalBias = .018;
  sun.shadow.bias = -.00022;
  sun.shadow.camera.far = 110;
  // 東を上に取り、太陽が真上に近づいても影の画素の並びが大きく回転しないようにする。
  sun.shadow.camera.up.set(1, 0, 0);
  const right = new THREE.Vector3(), up = new THREE.Vector3(), origin = new THREE.Vector3();
  scene.add(ambient, sun, sun.target, heart, hand, rim);
  rim.target = sun.target;
  const weather = precipitation(scene);
  const horizon = createHorizon(scene, sun);
  const tint = new THREE.Color();
  const clearSky = new THREE.Color(0xb7d4df), snowSky = new THREE.Color(0xe7effc);
  const twilight = new THREE.Color(0xffdcb1), sunset = new THREE.Color(0xffb758);
  function positionSun({ world, center, arc, altitude }, radius) {
    const { camera, mapSize } = sun.shadow;
    const direction = sunDirection(sun.position, arc, altitude);
    right.crossVectors(camera.up, direction).normalize();
    up.crossVectors(direction, right);
    origin.set(world.width / 2, 0, world.height / 2);
    const target = sun.target.position.set(center.x, 0, center.z).sub(origin);
    alignShadow(target, right, 2 * radius / mapSize.x);
    alignShadow(target, up, 2 * radius / mapSize.y);
    target.add(origin);
    sun.position.multiplyScalar(50).add(target);
    rim.position.set(4.8, 3.1, 3.4).add(target);
    Object.assign(camera, { left: -radius, right: radius, top: radius, bottom: -radius });
    camera.updateProjectionMatrix();
  }
  return function update(frame) {
    const { camera, world, day, residents, arc, altitude, clear } = frame;
    const wide = camera.isOrthographicCamera;
    const moon = moonPhase(world.tick);
    const warmth = (1 - clamp(altitude * 1.65)) * clear;
    ambient.color.set(0x909fca).lerp(tint.set(0xf1f3ff), day);
    ambient.groundColor.set(0x303153).lerp(tint.set(0xc4a37c), day);
    ambient.intensity = .36 + day * (1.22 + .69 * (1 - clear));
    sun.color.set(0x93caff).lerp(tint.set(0xfff4da).lerp(sunset, warmth * .62), day);
    sun.intensity = (.69 + moon.fraction * .6) * (1 - day) + (4.95 - .64 * warmth) * day * clear;
    rim.color.set(0x7eaafe).lerp(tint.set(0xffebbf), day);
    rim.intensity = .24 + day * .76;
    positionSun(frame, wide ? 34 : Math.max(9, frame.distance * .96));
    const subject = residents.find(r => r.figure.focused);
    if (subject) {
      const light = subject.actor.character.light / 100;
      heart.position.set(subject.x, subject.size * .45, subject.z);
      heart.intensity = (1 - day) * light * 10.5;
    } else heart.intensity = 0;
    hand.intensity = 0;
    if (frame.gift) {
      hand.color.set(0xff9329);
      const { origin, flower, strength } = frame.gift;
      hand.position.copy(origin).lerp(flower, .19);
      hand.position.y += .19;
      hand.intensity = 3.3 * strength;
      heart.position.lerp(flower, .84 * strength);
      heart.position.z += .23 * strength;
      heart.intensity = THREE.MathUtils.lerp(heart.intensity, 1.35, strength);
    } else if (frame.birth) {
      const { target, progress, gathering } = frame.birth;
      hand.color.set(0xffb651);
      hand.position.set(target.x, .86, target.z);
      hand.intensity = gathering ? 1.3 + 2.6 * progress : 3.9 * (1 - progress) ** 2;
    } else if (frame.watchedGuest) {
      // 夜の紹介では、手元用の光源をカメラ側からの淡い補助光に使う。
      const { x, y, z } = frame.watchedGuest;
      hand.position.set(x, y + .86, z).lerp(camera.position, .15);
      hand.color.set(0xcfe6ff);
      hand.intensity = 1.68 * (1 - day);
    }
    const dusk = arc > 0 ? 1 - THREE.MathUtils.smoothstep(altitude, .01, .29) : 0;
    // 霧の奥は空と同じ色にし、樹冠の隙間に明るい断片が残るのを防ぐ。
    tint.set(0x849da4).lerp(clearSky, clear)
      .lerp(snowSky, world.seasons.snow * .62).lerp(twilight, warmth * .76);
    scene.background.set(0x132941).lerp(tint, day * (1 - .86 * dusk));
    scene.fog.color.copy(scene.background);
    scene.fog.near = wide ? 65 : frame.distance * 1.23;
    scene.fog.far = wide ? 100 : frame.distance + 37 + clear * 23;
    horizon(frame);
    weather(frame);
  };
}
