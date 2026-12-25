import * as THREE from '../../vendor/three.module.js';
import { dayInfo, seasonInfo } from '../../simulation/time.js';
import { isSnowing } from '../../simulation/seasons.js';
import { clamp } from '../../core/config.js';
import { moonPhase } from '../moonlight.js';
import { hash } from '../pixels.js';
import { createHorizon } from './horizon.js';

// 太陽の高さは季節で変化する。曇天と雨では直射を弱め、空からの散乱光を増やす。
export function skyState(world) {
  const { hour, minute } = dayInfo(world);
  const { dayLength } = seasonInfo(world);
  const arc = (hour + minute / 60 - 13) / dayLength * Math.PI;
  const altitude = Math.cos(arc);
  return { arc, altitude, day: THREE.MathUtils.smoothstep(altitude, -.32, .08),
    clear: world.weather === 'sunny' ? 1 : world.weather === 'rain' ? .12 : .36 };
}

function precipitation(scene) {
  const count = 2300;
  const positions = new THREE.BufferAttribute(new Float32Array(count * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  const snow = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: 0xffffff, transparent: true, opacity: .84, size: .074, depthWrite: false,
  }));
  const rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: 0xe0f5ff, transparent: true, opacity: .26, depthWrite: false,
  }));
  snow.frustumCulled = rain.frustumCulled = false;
  scene.add(snow, rain);
  const seeds = Array.from({ length: count }, (_, i) =>
    [0, 1, 2, 3].map(k => hash(i, k, 173) / 4294967296));
  return ({ world, center, time, camera }) => {
    snow.visible = isSnowing(world);
    rain.visible = !snow.visible && world.weather === 'rain';
    if (!snow.visible && !rain.visible) return;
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
        positions.setXYZ(2 * i + 1, x - .018, y + .2, z);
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
  const heart = new THREE.PointLight(0xffb546, 0, 4.4, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.normalBias = .018;
  sun.shadow.bias = -.00022;
  sun.shadow.camera.far = 110;
  scene.add(ambient, sun, sun.target, heart);
  const weather = precipitation(scene);
  const horizon = createHorizon(scene);
  const tint = new THREE.Color();
  return function update(frame) {
    const { camera, world, day, center, residents, arc, altitude, clear } = frame;
    const wide = camera.isOrthographicCamera;
    const moon = moonPhase(world.tick);
    const warmth = (1 - clamp(altitude * 1.65)) * clear;
    const light = Math.max(.1, altitude);
    ambient.color.set(0x849fe2).lerp(tint.set(0xf5fbff), day);
    ambient.groundColor.set(0x43365d).lerp(tint.set(0xd6bf98), day);
    ambient.intensity = .31 + day * (1.57 + .58 * (1 - clear));
    sun.color.set(0x91c8ff).lerp(tint.set(0xfff4da).lerp(new THREE.Color(0xffb364), warmth * .55), day);
    sun.intensity = (.37 + moon.fraction * .38) * (1 - day) + (2.9 + .5 * light) * day * clear;
    const radius = wide ? 34 : Math.max(9, frame.distance * .96);
    const sx = Math.round(center.x * 8) / 8, sz = Math.round(center.z * 8) / 8;
    sun.target.position.set(sx, 0, sz);
    sun.position.set(Math.sin(arc) * .86, .66 + light, -.23 + .56 * light)
      .normalize().multiplyScalar(50).add(sun.target.position);
    Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius });
    sun.shadow.camera.updateProjectionMatrix();
    const subject = residents.find(r => r.figure.focused);
    if (subject) {
      const light = subject.actor.character.light / 100;
      heart.position.set(subject.x, subject.size * .62, subject.z);
      heart.intensity = (1 - day) * light * 8.5;
    } else heart.intensity = 0;
    const sky = scene.background.set(0x12243c).lerp(tint.set(0xaecbd4).lerp(new THREE.Color(0xffe6c2), warmth * .63), day);
    scene.fog.color.copy(sky).lerp(tint.set(0x627551), .59 * day * clear);
    scene.fog.near = wide ? 65 : frame.distance * 1.15;
    scene.fog.far = wide ? 100 : frame.distance + 16 + clear * 14;
    horizon(frame);
    weather(frame);
  };
}
