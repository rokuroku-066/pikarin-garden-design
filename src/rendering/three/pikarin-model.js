import * as THREE from '../../vendor/three.module.js';
import { coatTone, CHEEK_COLORS } from '../coat.js';
import { hash } from '../pixels.js';
import { pebble } from './botany.js';

const Z = new THREE.Vector3(0, 0, 1);
const Y = new THREE.Vector3(0, 1, 0);
const direction = new THREE.Vector3();
// 頭頂から少しずつふくらみ、両手の付け根の辺りで丸くなる。顔と産毛も同じ面に沿わせる。
const breadth = y => 1 - .073 * y;
const surface = (x, y) => Math.sqrt(Math.max(0, (1 - y * y) * breadth(y) ** 2 - x * x));
const outward = (x, y, z) => new THREE.Vector3(x, y * breadth(y) ** 2 + .073 * breadth(y) * (1 - y * y), z).normalize();

function roundBody() {
  const geometry = new THREE.SphereGeometry(1, 64, 48);
  const { position, normal } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const x = position.getX(i) * breadth(y), z = position.getZ(i) * breadth(y);
    position.setXYZ(i, x, y, z);
    const n = outward(x, y, z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

// 全身の高さを1、顔だけは球の半径を1とした局所座標で作る。
function onFace(shape, depth) {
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

function smile() {
  const path = new THREE.Shape();
  path.moveTo(-.106, .137);
  path.quadraticCurveTo(-.048, .095, 0, .167);
  path.quadraticCurveTo(.048, .095, .106, .137);
  path.bezierCurveTo(.102, -.215, -.102, -.215, -.106, .137);
  return onFace(path, .002);
}

// 線の両側と丸い端まで顔に沿わせ、横顔に線の太さが突き出さないようにする。
function arc(points, radius) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const count = (points.length - 1) * 4;
  const cap = 4;
  const geometry = new THREE.PlaneGeometry(1, 1, 1, count + 2 * cap);
  let index = 0;
  for (let i = -cap; i <= count + cap; i++) {
    const step = THREE.MathUtils.clamp(i, 0, count);
    const tangent = curve.getTangent(step / count);
    const angle = (i - step) / cap * Math.PI / 2;
    const center = curve.getPoint(step / count).addScaledVector(tangent, radius * Math.sin(angle));
    for (const side of [-1, 1]) {
      const offset = side * radius * Math.cos(angle);
      const x = center.x - tangent.y * offset, y = center.y + tangent.x * offset;
      geometry.attributes.position.setXYZ(index++, x, y, surface(x, y) + .006);
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}

function coatFibers() {
  const points = [];
  // Fibonacci 球面上に短い毛を配置。近くで逆光になった輪郭だけに残す。
  for (let i = 0; i < 12000; i++) {
    const y = (i + .5) / 6000 - 1;
    const radius = Math.sqrt(1 - y * y) * breadth(y);
    const a = i * 2.399963 + .035 * Math.sin(i * 721.44);
    const x = radius * Math.sin(a), z = radius * Math.cos(a);
    if (z > .46 && y > -.24 && y < .46) continue;
    const length = 1.012 + .008 * Math.sin(i * 97);
    points.push(x, y, z, x * length + .006 * Math.sin(i), y * length + .005 * Math.cos(i), z * length);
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
    const value = 226 + hash(i, 75) % 24;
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
  tongue.moveTo(-.088, .015);
  tongue.quadraticCurveTo(-.019, .065, .088, -.005);
  tongue.bezierCurveTo(.051, -.16, -.066, -.16, -.088, .015);
  const round = new THREE.Shape();
  round.absellipse(0, .08, .061, .078, 0, 2 * Math.PI);
  const grin = [[-.076, .105], [-.049, .063], [0, .051], [.049, .063], [.076, .105]];
  const geometry = {
    sphere: roundBody(),
    cornea: new THREE.SphereGeometry(1, 36, 24),
    oval: new THREE.SphereGeometry(1, 24, 16),
    stone: pebble(),
    small: new THREE.SphereGeometry(1, 12, 8),
    plane: new THREE.PlaneGeometry(),
    hairs: coatFibers(),
    eyelid: arc([[-.132, 0], [-.072, -.033], [0, -.045], [.072, -.033], [.132, 0]], .019),
    smile: smile(),
    tongue: onFace(tongue, .004),
    lip: arc([[-.128, .185], [-.107, .144], [-.065, .125], [-.029, .139], [0, .171],
      [.029, .139], [.065, .125], [.107, .144], [.128, .185]], .024),
    lower: arc([[-.108, .146], [-.104, .05], [-.077, -.057], [-.042, -.107], [0, -.12],
      [.042, -.107], [.077, -.057], [.104, .05], [.108, .146]], .022),
    grin: arc(grin, .018),
    frown: arc(grin.map(([x, y]) => [x, .17 - y]), .018),
    round: onFace(round, .004),
    stalk: new THREE.CylinderGeometry(.75, 1, 1, 8),
    blade: new THREE.BoxGeometry(),
  };
  // 薄い瞳にも丸いレンズと同じ範囲の空を映す。縮尺で平たくなる法線を補う。
  const normals = geometry.cornea.attributes.normal;
  for (let i = 0; i < normals.count; i++) normals.setZ(i, normals.getZ(i) * .45);
  geometry.cornea.normalizeNormals();
  const map = glowTexture();
  const fleecy = coatTexture();
  const materials = {
    shadow: new THREE.MeshBasicMaterial({ color: 0x1c1007, map, transparent: true, opacity: .66, depthWrite: false }),
    glow: new THREE.SpriteMaterial({ map, color: 0xffbd46, opacity: .48, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending }),
    light: new THREE.MeshBasicMaterial({ color: 0xffed9f }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .24 }),
    glint: new THREE.MeshStandardMaterial({ color: 0xfffbf2, emissive: 0xc6c5c1, roughness: .24 }),
    cocoa: new THREE.MeshStandardMaterial({ color: 0x4c2419, emissive: 0x210e06, roughness: .58 }),
    mouth: new THREE.MeshStandardMaterial({ color: 0xcc4a3a, emissive: 0x75211c, roughness: .78 }),
    tongue: new THREE.MeshStandardMaterial({ color: 0xff9181, emissive: 0xb25543, roughness: .73 }),
  };
  // 至近の花を照らす間も、口元の細い縁と舌が白く消えないようにする。
  for (const part of [materials.cocoa, materials.tongue, materials.mouth]) part.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = min(outgoingLight, .92*diffuseColor.rgb + totalEmissiveRadiance);
      #include <opaque_fragment>`);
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

// 瞳の反射は空と近くの木の方向・高さから近似。視線とカメラの移動で映り込みが動く。
function glassEyes() {
  const trees = Array.from({ length: 6 }, () => new THREE.Vector4());
  const sky = new THREE.Color();
  const material = new THREE.MeshStandardMaterial({ color: 0x301a13, emissive: 0x1d0c05, roughness: .38 });
  material.onBeforeCompile = shader => {
    shader.uniforms.treeCrowns = { value: trees };
    shader.uniforms.skyLight = { value: sky };
    shader.fragmentShader = 'uniform vec4 treeCrowns[6]; uniform vec3 skyLight;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        float dir = atan(ray.z,ray.x);
        float line = .064*sin(dir*8.)+.043*sin(dir*23.)+.028*sin(dir*60.);
        float windowLight = smoothstep(line-.05,line+.05,ray.y) * (1.-.78*smoothstep(.35,.86,ray.y));
        for (int i=0; i<6; i++) {
          vec4 crown = treeCrowns[i];
          float edge = dot(ray,crown.xyz) + .008*sin(53.*ray.x)*sin(45.*ray.y);
          windowLight *= 1.-.85*smoothstep(crown.w-.008,crown.w+.008,edge);
        }
        outgoingLight = min(outgoingLight, vec3(.13,.072,.044)) + skyLight * windowLight;
        outgoingLight += vec3(.026,.009,.002)*smoothstep(.1,.9,-ray.y);
        #include <opaque_fragment>`);
  };
  function reflect(frame, resident) {
    sky.set(0x414c66).multiplyScalar(.21 + frame.day * .34);
    let i = 0;
    for (const tree of frame.world.trees) {
      const x = tree.x + .5 - resident.x, z = tree.y + .5 - resident.z;
      if (x * x + z * z > 110 || tree.growth < .3) continue;
      const y = tree.growth * 2.6 - resident.size * .6;
      const d = Math.max(.01, Math.hypot(x, y, z));
      trees[i++].set(x / d, y / d, z / d, Math.cos(Math.atan2(1.64 * tree.growth, d)));
      if (i === trees.length) break;
    }
    for (; i < trees.length; i++) trees[i].set(0, 0, 0, 2);
  }
  return { material, reflect };
}

function eye(parts, head, side, glass) {
  const { mesh, materials } = parts;
  const x = side * .367, y = .235;
  const socket = new THREE.Group();
  head.add(socket);
  socket.position.set(x, y, surface(x, y));
  socket.quaternion.setFromUnitVectors(Z, outward(x, y, socket.position.z));
  // 瞳とその上の反射を一緒に薄くし、横顔の輪郭に沿わせる。
  const iris = mesh(socket, 'cornea', glass, 0, 0, -.015, .174, .173, .037);
  iris.name = side < 0 ? 'eye-l' : 'eye-r';
  mesh(iris, 'oval', materials.glint, -.294, .448, .815, .35, .355, .217);
  const lid = mesh(socket, 'eyelid', materials.cocoa, 0, 0, -1);
  return (expression, blink) => {
    const happy = ['joy', 'grin', 'shy', 'hum'].includes(expression);
    const closed = happy || blink || expression === 'sleep' || (expression === 'proud' && side === 1);
    iris.visible = !closed;
    lid.visible = closed;
    lid.rotation.z = happy ? Math.PI : 0;
    iris.scale.y = expression === 'sleepy' ? .073 : expression === 'surprise' ? .2 : .173;
    iris.position.y = expression === 'gaze' ? -.059 : 0;
    return iris.visible;
  };
}

function mouth(parts, head) {
  const { mesh, materials } = parts;
  const open = new THREE.Group();
  head.add(open);
  mesh(open, 'smile', materials.mouth);
  mesh(open, 'lip', materials.cocoa).name = 'upper-lip';
  mesh(open, 'lower', materials.cocoa);
  mesh(open, 'tongue', materials.tongue);
  const closed = mesh(head, 'grin', materials.cocoa);
  const round = mesh(head, 'round', materials.cocoa);
  return expression => {
    round.visible = ['surprise', 'sleepy', 'hum'].includes(expression);
    closed.visible = ['sleep', 'chew', 'shy', 'gaze', 'sad', 'proud'].includes(expression);
    closed.geometry = expression === 'sad' ? parts.geometry.frown : parts.geometry.grin;
    open.visible = !closed.visible && !round.visible;
  };
}

// 体表の位置から手足との隙間を計算する。体内光も同じ陰影を通して夜間の立体感を保つ。
function warmCoat(parts, actor) {
  const coat = new THREE.MeshStandardMaterial({ color: coatTone(actor.traits.hue).color, roughness: .92,
    map: parts.fleecy, bumpMap: parts.fleecy, bumpScale: .00064, emissive: 0xffb944 });
  coat.color.multiplyScalar(1.06);
  const paws = coat.clone();
  const bodySpace = new THREE.Matrix4();
  const joints = Array.from({ length: 4 }, () => new THREE.Vector3());
  const openEyes = new THREE.Vector2();
  const sun = { value: 1 };
  coat.onBeforeCompile = paws.onBeforeCompile = function(shader) {
    shader.uniforms.toBody = { value: bodySpace };
    shader.uniforms.joints = { value: joints };
    shader.uniforms.torso = { value: this === coat };
    shader.uniforms.sunLevel = sun;
    shader.uniforms.openEyes = { value: openEyes };
    shader.vertexShader = 'uniform mat4 toBody; varying vec3 localPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlocalPoint = (toBody*modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader = `
      varying vec3 localPoint;
      uniform vec3 joints[4];
      uniform bool torso;
      uniform float sunLevel;
      uniform vec2 openEyes;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 n = inverseTransformDirection(normal, viewMatrix);
      float down = smoothstep(-.16,.96,-n.y);
      float occlusion = 1.;
      if (torso) {
        for (int i=0; i<4; i++) {
          float r = i < 2 ? .18 : .24;
          occlusion *= mix(.55, 1., smoothstep(r*.42,r*1.85,distance(localPoint,joints[i])));
        }
        if(localPoint.z>.68) {
          float eye = length(vec2(abs(localPoint.x)-.367,localPoint.y-.215));
          float visible = localPoint.x < 0. ? openEyes.x : openEyes.y;
          occlusion *= 1.-visible*.30*(1.-smoothstep(.144,.229,eye));
        }
      } else {
        occlusion = .52 + .48*smoothstep(.96,1.34,length(localPoint));
      }
      float fuzz = pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.7);
      float rim = .24+.76*smoothstep(-.54,.92,n.y-.34*n.x);
      vec3 glow = totalEmissiveRadiance;
      outgoingLight -= glow;
      outgoingLight *= mix(vec3(1.),vec3(.67,.58,.49),down);
      outgoingLight += glow * (1.12 + .42*n.y - .28*n.x + .16*fuzz) * mix(vec3(1.,1.17,1.34),vec3(.88,.69,.58),down);
      outgoingLight += mix(vec3(.12,.17,.28),vec3(.61,.41,.20),sunLevel) * rim * fuzz;
      // 手元の近い点光源や直射で黄色が白く飽和しないよう、高輝度域だけをなだらかに圧縮。
      vec3 excess = max(outgoingLight - .62,vec3(0.));
      outgoingLight = min(outgoingLight,vec3(.62)) + .385*excess/(.385 + excess);
      float fiber = texture2D(map,vMapUv).r - .93;
      outgoingLight *= occlusion * (.985 + (.54 + 1.25*rim*fuzz)*fiber);
      #include <opaque_fragment>`);
  };
  function shade(root, head, limbs, light, day) {
    sun.value = day;
    root.updateMatrixWorld(true);
    bodySpace.copy(head.matrixWorld).invert();
    limbs.forEach(({ arm, foot }, i) => {
      joints[i].setFromMatrixPosition(arm.matrixWorld).applyMatrix4(bodySpace);
      joints[2 + i].setFromMatrixPosition(foot.matrixWorld).applyMatrix4(bodySpace);
    });
    coat.emissiveIntensity = .044 + light * 1.06;
    paws.emissiveIntensity = .036 + light * .8;
  }
  return { coat, paws, shade, openEyes };
}

export function createPikarin(parts, actor) {
  const { mesh, materials } = parts;
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  root.name = 'pikarin-' + actor.id;
  head.name = 'head';
  const { coat, paws, shade, openEyes } = warmCoat(parts, actor);
  const glass = glassEyes();
  const blush = new THREE.Color(CHEEK_COLORS[actor.traits.appearance.cheek] ?? '#ffb870');
  const cheek = new THREE.MeshStandardMaterial({ color: blush, roughness: .98, emissive: blush,
    transparent: true, depthWrite: false });
  cheek.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float flush;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n flush = position.z;');
    shader.fragmentShader = 'varying float flush;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight = min(outgoingLight,vec3(1.,.62,.33)); diffuseColor.a *= .84*smoothstep(.18,.98,flush);\n #include <opaque_fragment>');
  };
  root.add(body);
  body.add(head);
  const shadow = mesh(root, 'plane', materials.shadow, 0, .044, 0, 1.53, 1.25);
  shadow.rotation.x = -Math.PI / 2;
  const ball = mesh(head, 'sphere', coat);
  ball.name = 'coat';
  ball.castShadow = true;
  ball.receiveShadow = true;
  // 産毛は奥行きを保ち、あごに回り込むほど光を弱める。体内光は個体ごとに異なる。
  const fuzz = new THREE.LineBasicMaterial({ transparent: true, opacity: .31 });
  fuzz.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float fiberLight;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec3 n = normalize(normalMatrix * position);
      float edge = abs(dot(n, normalize(mvPosition.xyz)));
      fiberLight = (1. - smoothstep(.05,.35,edge)) * (.2 + .8*smoothstep(-.78,.65,n.y));`);
    shader.fragmentShader = 'varying float fiberLight;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
      'diffuseColor.a *= fiberLight;\n if(diffuseColor.a < .01) discard;\n #include <opaque_fragment>');
  };
  const hairs = new THREE.LineSegments(parts.geometry.hairs, fuzz);
  head.add(hairs);
  const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: materials.glow.map,
    color: 0xfffafa, transparent: true, depthWrite: false }));
  head.add(mist);
  const lips = mouth(parts, head);
  const limbs = [-1, 1].map(side => {
    const arm = mesh(body, 'oval', paws);
    const foot = mesh(root, 'oval', paws);
    const contact = mesh(root, 'plane', materials.shadow);
    contact.rotation.x = -Math.PI / 2;
    contact.name = side < 0 ? 'contact-l' : 'contact-r';
    arm.name = side < 0 ? 'arm-l' : 'arm-r';
    foot.name = side < 0 ? 'foot-l' : 'foot-r';
    arm.castShadow = foot.castShadow = true;
    arm.receiveShadow = foot.receiveShadow = true;
    // 略球面の薄い頬。横を向いたときも頬が顔から浮かない。
    const x = .65 * side, y = -.021;
    const disk = mesh(head, 'oval', cheek, x, y, surface(x, y) - .015, .237, .206, .025);
    disk.quaternion.setFromUnitVectors(Z, outward(x, y, surface(x, y)));
    return { arm, foot, contact, side, eye: eye(parts, head, side, glass.material) };
  });
  const rose = new THREE.Color(0xff8392);
  function face(expression, blink, light, close, exhale, frame, resident) {
    hairs.visible = close;
    fuzz.color.set(0xffe5af).multiplyScalar(.12 + .88 * frame.day + .82 * light);
    mist.visible = close && exhale > 0 && exhale < 1;
    if (mist.visible) {
      mist.position.set(-.1 * exhale, .1 + .37 * exhale, 1.04 + .72 * exhale);
      mist.scale.setScalar(.21 + .63 * exhale);
      mist.material.opacity = .43 * Math.sin(exhale * Math.PI);
    }
    lips(expression);
    openEyes.set(Number(limbs[0].eye(expression, blink)), Number(limbs[1].eye(expression, blink)));
    glass.reflect(frame, resident);
    shade(root, head, limbs, light, frame.day);
    cheek.color.copy(blush).lerp(rose, ['shy', 'grin'].includes(expression) ? .63 : 0);
    cheek.emissive.copy(cheek.color);
    cheek.emissiveIntensity = .12 * frame.day + light * .93;
  }
  function dispose() {
    root.removeFromParent();
    coat.dispose();
    paws.dispose();
    glass.material.dispose();
    cheek.dispose();
    fuzz.dispose();
    mist.material.dispose();
  }
  return { root, body, head, limbs, face, dispose };
}
