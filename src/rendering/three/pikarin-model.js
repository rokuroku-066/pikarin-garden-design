import * as THREE from '../../vendor/three.module.js';
import { coatTone, CHEEK_COLORS } from '../coat.js';
import { hash } from '../pixels.js';

const Z = new THREE.Vector3(0, 0, 1);
const Y = new THREE.Vector3(0, 1, 0);
const direction = new THREE.Vector3();
const surface = (x, y) => Math.sqrt(Math.max(0, 1 - x * x - y * y));

// 全身の高さを1、顔だけは球の半径を1とした局所座標で作る。
function onFace(shape, depth = .006) {
  const geometry = new THREE.ShapeGeometry(shape, 12);
  const p = geometry.attributes.position;
  // 内側を支える頂点も球にのせ、横から見た唇の縁は輪郭に密着させる。
  const faces = [];
  const a = new THREE.Vector2(), b = new THREE.Vector2(), c = new THREE.Vector2();
  const vertex = v => faces.push(v.x, v.y, surface(v.x, v.y) + depth);
  for (let i = 0; i < geometry.index.count; i += 3) {
    a.fromBufferAttribute(p, geometry.index.getX(i));
    b.fromBufferAttribute(p, geometry.index.getX(i + 1));
    c.fromBufferAttribute(p, geometry.index.getX(i + 2));
    const ab = a.clone().lerp(b, .5), bc = b.clone().lerp(c, .5), ca = c.clone().lerp(a, .5);
    for (const v of [a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca]) vertex(v);
  }
  geometry.setIndex(null);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}

function smile(x, y, width, height, depth) {
  const path = new THREE.Shape();
  path.moveTo(x - width, y);
  path.bezierCurveTo(x - width * .6, y - height * .27, x - width * .24, y - height * .18, x, y - height * .05);
  path.bezierCurveTo(x + width * .24, y - height * .18, x + width * .6, y - height * .27, x + width, y);
  path.bezierCurveTo(x + width * .89, y - height * 1.29, x - width * .89, y - height * 1.29, x - width, y);
  return onFace(path, depth);
}

// 端が丸い曲線。まぶたや口の線が横顔ではみ出さないよう、球に沿わせる。
function arc(points, thickness) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, surface(x, y) + .008)));
  return new THREE.TubeGeometry(curve, 24, thickness, 8, false);
}

function coatFibers() {
  const points = [];
  // Fibonacci 球面上に短い毛を配置。近くで逆光になった輪郭だけに残す。
  for (let i = 0; i < 12000; i++) {
    const y = (i + .5) / 6000 - 1;
    const radius = Math.sqrt(1 - y * y);
    const a = i * 2.399963 + .035 * Math.sin(i * 721.44);
    const x = radius * Math.sin(a), z = radius * Math.cos(a);
    if (z > .46 && y > -.24 && y < .46) continue;
    const length = 1.013 + .006 * Math.sin(i * 97);
    points.push(x, y, z, x * length + .004 * Math.sin(i), y * length, z * length);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

// 毛並みの細かな凹凸。遠くでは縮小した模様を使い、移動時のちらつきを防ぐ。
function coatTexture() {
  const width = 768, height = 384;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const value = 190 + (hash(i, 75) & 63);
    data.set([value, value, value, 255], i * 4);
  }
  const map = new THREE.DataTexture(data, width, height);
  map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function glowTexture() {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    const d = Math.hypot(i % 64 - 31.5, (i >> 6) - 31.5) / 32;
    data.set([255, 255, 255, 255 * Math.max(0, 1 - d * d) ** 3], i * 4);
  }
  const texture = new THREE.DataTexture(data, 64, 64);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// すべての住人が同じ形状を共有。消えた住人の色や明るさは次の子へ渡さない。
export function modelParts() {
  const tongue = new THREE.Shape();
  tongue.moveTo(-.069, .045);
  tongue.quadraticCurveTo(0, .096, .069, .045);
  tongue.bezierCurveTo(.048, -.082, -.048, -.082, -.069, .045);
  const geometry = {
    sphere: new THREE.SphereGeometry(1, 48, 32),
    oval: new THREE.SphereGeometry(1, 24, 16),
    small: new THREE.SphereGeometry(1, 12, 8),
    plane: new THREE.PlaneGeometry(),
    hairs: coatFibers(),
    eyelid: arc([[-.133, 0], [0, -.052], [.133, 0]], .019),
    smile: smile(0, .202, .12, .303, .006),
    inner: smile(0, .154, .082, .223, .013),
    tongue: onFace(tongue, .018),
    lip: arc([[-.111, .19], [-.058, .147], [0, .18], [.058, .147], [.111, .19]], .018),
    grin: arc([[-.076, .105], [0, .058], [.076, .105]], .018),
    stalk: new THREE.CylinderGeometry(.75, 1, 1, 8),
    blade: new THREE.BoxGeometry(),
  };
  const map = glowTexture();
  const fleecy = coatTexture();
  const materials = {
    shadow: new THREE.MeshBasicMaterial({ color: 0x24150e, map, transparent: true, opacity: .47, depthWrite: false }),
    glow: new THREE.SpriteMaterial({ map, color: 0xffbd46, opacity: .48, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending }),
    light: new THREE.MeshBasicMaterial({ color: 0xffed9f }),
    glint: new THREE.MeshBasicMaterial({ color: 0xfffdf8 }),
    fuzz: new THREE.LineBasicMaterial({ color: 0xfff4cc, transparent: true, opacity: .15, depthWrite: false }),
    eye: new THREE.MeshStandardMaterial({ color: 0x301612, roughness: .32 }),
    cocoa: new THREE.MeshBasicMaterial({ color: 0x462018 }),
    mouth: new THREE.MeshBasicMaterial({ color: 0xb83c35 }),
    tongue: new THREE.MeshBasicMaterial({ color: 0xff9181 }),
  };
  materials.fuzz.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float edge;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n edge = abs(dot(normalize(normalMatrix * position), normalize(mvPosition.xyz)));');
    shader.fragmentShader = 'varying float edge;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a *= 1.-smoothstep(.05,.35,edge);\n #include <opaque_fragment>');
  };
  function mesh(parent, shape, material, x = 0, y = 0, z = 0, w = 1, h = w, d = w) {
    const m = new THREE.Mesh(geometry[shape], material);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    parent.add(m);
    return m;
  }
  function tint(color) {
    materials[color] ??= new THREE.MeshStandardMaterial({ color, roughness: .7 });
    return materials[color];
  }
  function dispose() {
    for (const resource of [...Object.values(geometry), ...Object.values(materials), map, fleecy]) resource.dispose();
  }
  return { geometry, materials, mesh, tint, fleecy, dispose };
}

export function span(object, x, y, z, tx, ty, tz, radius, extension = 0) {
  object.position.set((x + tx) / 2, (y + ty) / 2, (z + tz) / 2);
  direction.set(tx - x, ty - y, tz - z);
  object.scale.set(radius, direction.length() * (object.geometry.type === 'CylinderGeometry' ? 1 : .5) + extension, radius);
  object.quaternion.setFromUnitVectors(Y, direction.normalize());
}

function eye(parts, head, side) {
  const { mesh, materials } = parts;
  const x = side * .372, y = .248;
  const socket = new THREE.Group();
  head.add(socket);
  socket.position.set(x, y, surface(x, y));
  socket.quaternion.setFromUnitVectors(Z, socket.position.clone().normalize());
  const iris = mesh(socket, 'oval', materials.eye, 0, 0, -.007, .165, .164, .059);
  iris.name = side < 0 ? 'eye-l' : 'eye-r';
  mesh(iris, 'small', materials.glint, -.31, .41, .82, .313, .313, .19);
  const lid = mesh(socket, 'eyelid', materials.cocoa, 0, 0, -1);
  return (expression, blink) => {
    const happy = ['joy', 'grin', 'shy', 'hum'].includes(expression);
    const closed = happy || blink || expression === 'sleep' || (expression === 'proud' && side === 1);
    iris.visible = !closed;
    lid.visible = closed;
    lid.rotation.z = happy ? Math.PI : 0;
    iris.scale.y = expression === 'sleepy' ? .073 : expression === 'surprise' ? .2 : .164;
    iris.position.y = expression === 'gaze' ? -.059 : 0;
  };
}

function mouth(parts, head) {
  const { mesh, materials } = parts;
  const open = new THREE.Group();
  head.add(open);
  mesh(open, 'smile', materials.cocoa);
  mesh(open, 'lip', materials.cocoa);
  mesh(open, 'inner', materials.mouth);
  mesh(open, 'tongue', materials.tongue);
  const closed = mesh(head, 'grin', materials.cocoa);
  const round = mesh(head, 'oval', materials.cocoa, 0, .08, .996, .061, .078, .018);
  return expression => {
    round.visible = ['surprise', 'sleepy', 'hum'].includes(expression);
    closed.visible = ['sleep', 'chew', 'shy', 'gaze', 'sad', 'proud'].includes(expression);
    closed.rotation.z = expression === 'sad' ? Math.PI : 0;
    closed.position.y = expression === 'sad' ? .17 : 0;
    open.visible = !closed.visible && !round.visible;
  };
}

export function createPikarin(parts, actor) {
  const { mesh, materials } = parts;
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  root.name = 'pikarin-' + actor.id;
  head.name = 'head';
  const coat = new THREE.MeshPhysicalMaterial({ color: coatTone(actor.traits.hue).color, roughness: .82,
    map: parts.fleecy, bumpMap: parts.fleecy, bumpScale: .0018,
    sheen: .68, sheenColor: 0xffe5b1, sheenRoughness: .88, emissive: 0xffb132 });
  coat.color.multiplyScalar(1.16);
  const blush = new THREE.Color(CHEEK_COLORS[actor.traits.appearance.cheek] ?? '#ffb870');
  const cheek = new THREE.MeshStandardMaterial({ color: blush, roughness: .98, emissive: blush,
    transparent: true, depthWrite: false });
  cheek.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float flush;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n flush = position.z;');
    shader.fragmentShader = 'varying float flush;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a *= smoothstep(.12,.94,flush);\n #include <opaque_fragment>');
  };
  root.add(body);
  body.add(head);
  const shadow = mesh(root, 'plane', materials.shadow, 0, .02, 0, 1.45, 1.25);
  shadow.rotation.x = -Math.PI / 2;
  const ball = mesh(head, 'sphere', coat);
  ball.castShadow = true;
  ball.receiveShadow = true;
  const hairs = new THREE.LineSegments(parts.geometry.hairs, materials.fuzz);
  head.add(hairs);
  const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: materials.glow.map,
    color: 0xfffafa, transparent: true, depthWrite: false }));
  head.add(mist);
  const lips = mouth(parts, head);
  const limbs = [-1, 1].map(side => {
    const arm = mesh(body, 'oval', coat);
    const foot = mesh(root, 'oval', coat);
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    foot.name = side < 0 ? 'foot-l' : 'foot-r';
    arm.castShadow = foot.castShadow = true;
    // 略球面の薄い頬。横を向いたときも頬が顔から浮かない。
    const x = .64 * side, y = .005;
    const disk = mesh(head, 'oval', cheek, x, y, surface(x, y), .207, .174, .024);
    disk.quaternion.setFromUnitVectors(Z, disk.position.clone().normalize());
    return { arm, foot, side, eye: eye(parts, head, side) };
  });
  const rose = new THREE.Color(0xff8392);
  function face(expression, blink, light, close, exhale) {
    hairs.visible = close;
    mist.visible = close && exhale > 0 && exhale < 1;
    if (mist.visible) {
      mist.position.set(-.1 * exhale, .1 + .37 * exhale, 1.04 + .72 * exhale);
      mist.scale.setScalar(.21 + .63 * exhale);
      mist.material.opacity = .43 * Math.sin(exhale * Math.PI);
    }
    lips(expression);
    for (const limb of limbs) limb.eye(expression, blink);
    coat.emissiveIntensity = .056 + light * .94;
    cheek.color.copy(blush).lerp(rose, ['shy', 'grin'].includes(expression) ? .63 : 0);
    cheek.emissiveIntensity = light * .55;
  }
  function dispose() {
    root.removeFromParent();
    coat.dispose();
    cheek.dispose();
    mist.material.dispose();
  }
  return { root, body, head, limbs, face, dispose };
}
