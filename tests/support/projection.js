import { createCamera, projectScene, residentPositions } from '../../src/rendering/three/camera.js';
import { guestPosition } from '../../src/rendering/three/wildlife.js';

// 実際の視点と画面への投影を使い、WebGLを起動せずに構図とクリックを検証する。
export function projectGarden(world, layout, view = {}, follow = createCamera()) {
  const width = 1280, height = 800;
  const frame = { world, layout, residents: residentPositions(world, layout), targets: [],
    focus: layout.figures.find(f => f.focused), time: 0, reduced: view.reduced };
  const guest = world.outings?.guest;
  if (guest && view.tour?.shot?.guestSince === guest.since) frame.watchedGuest = guestPosition(world, 0);
  const lens = follow(frame, view, width, height);
  return { ...lens, ...projectScene({ ...frame, ...lens }, width, height) };
}
