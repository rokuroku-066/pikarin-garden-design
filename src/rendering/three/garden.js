import * as THREE from '../../vendor/three.module.js';
import { gardenSceneLayout } from '../scene-layout.js';
import { birthView, createCamera, mapCamera, mapLayout, projectScene, residentPositions } from './camera.js';
import { createGround } from './ground.js';
import { createGrove } from './grove.js';
import { createResidents } from './residents.js';
import { createSky, skyState } from './sky.js';
import { createLight, giftLight } from './light.js';
import { createWildlife, guestPosition } from './wildlife.js';
import { createLens } from './lens.js';

export function createGarden3D(canvas, context) {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const sky = createSky(scene);
  const ground = createGround(scene);
  const grove = createGrove(scene);
  const residents = createResidents(scene);
  const wildlife = createWildlife(scene);
  const light = createLight(scene);
  const lens = createLens(renderer);
  const follow = createCamera();
  let overhead;
  let lastDraw;

  function prepare(world, layout, view, width, height, time) {
    const previous = !view.reduced && !view.overview && lastDraw?.world === world ? lastDraw : null;
    const fraction = view.reduced ? 0 : view.fraction ?? 0;
    const frame = { world, layout, ...skyState(world, fraction), targets: [], reduced: view.reduced, fraction,
      focus: layout.figures.find(f => f.focused),
      residents: residentPositions(world, layout, previous?.residents, previous && time - previous.time),
      time: view.reduced ? 0 : time / 1000 };
    frame.guest = guestPosition(world, frame.time, frame.fraction);
    frame.birth = birthView(frame);
    if (view.overview || !frame.focus) {
      overhead ??= mapCamera(layout);
      Object.assign(frame, { camera: overhead, center: { x: world.width / 2, z: world.height / 2 }, range: 36 });
    } else {
      frame.gift = giftLight(frame);
      if (frame.guest && view.tour?.shot?.guestSince === world.outings.guest.since) {
        frame.watchedGuest = frame.guest;
      }
      Object.assign(frame, follow(frame, view, width, height));
    }
    sky(frame);
    ground.update(frame);
    // 転がる実の表示位置を確定してから、手前に重なる小花を判定する。
    residents.update(frame);
    frame.grove = grove.update(frame);
    wildlife(frame);
    light(frame);
    return frame;
  }

  function render(world, layout, view, width, height, time) {
    // 高DPIでも描画面積に上限を設ける。クリック座標は常にCSSピクセル。
    const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2400000 / (width * height)));
    const w = Math.round(width * scale), h = Math.round(height * scale);
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
    const frame = prepare(world, layout, view, width, height, time);
    lens.draw(scene, frame, w, h);
    lastDraw = { world, layout, view, width, height, time, residents: frame.residents };
    return frame.camera.isOrthographicCamera ? null : projectScene(frame, width, height);
  }

  // 写真は通常の表示面をリサイズせずに描く。読み戻しではWebGLの下原点を反転する。
  function photo(world) {
    const layout = gardenSceneLayout(world);
    const { pixelWidth: w, pixelHeight: h } = layout;
    const target = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
    const pixels = new Uint8Array(w * h * 4);
    const output = document.createElement('canvas');
    output.width = w;
    output.height = h;
    try {
      renderer.setRenderTarget(target);
      const frame = prepare(world, layout, { overview: true, reduced: true }, w, h, 0);
      renderer.render(scene, frame.camera);
      renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    } finally {
      renderer.setRenderTarget(null);
      target.dispose();
      if (lastDraw) {
        const { world, layout, view, width, height, time } = lastDraw;
        prepare(world, layout, { ...view, elapsed: 0 }, width, height, time);
      }
    }
    const ctx = output.getContext('2d');
    const image = ctx.createImageData(w, h);
    for (let row = 0; row < h; row++) {
      const start = (h - row - 1) * w * 4;
      image.data.set(pixels.subarray(start, start + w * 4), row * w * 4);
    }
    ctx.putImageData(image, 0, 0);
    return output;
  }
  function dispose() {
    residents.dispose();
    lens.dispose();
    ground.dispose();
    grove.dispose();
    scene.traverse(obj => {
      obj.geometry?.dispose();
      obj.material?.dispose();
      obj.shadow?.dispose();
      if (obj.isInstancedMesh) obj.dispose();
    });
    renderer.dispose();
  }
  return { render, photo, mapLayout, dispose };
}
