import * as THREE from '../../vendor/three.module.js';

// 足元を原点、顔の正面を +Z とする。瞳の高さは見守る子の視線と共有する。
function eyes(piece, x, y, z, radius) {
  for (const side of [-1, 1]) {
    piece(0x24191a, side * x, y, z, radius, radius * 1.1, radius * .78);
    piece(0xfff9df, side * x - radius * .26, y + radius * .39, z + radius * .67,
      radius * .32, radius * .32, radius * .21);
  }
}

// 尾の芯に沿って根元からふくらませ、巻き込んだ先だけを淡い色にする。
function plume() {
  const curve = new THREE.CatmullRomCurve3([
    [0, .17, -.095], [0, .19, -.388], [0, .405, -.545], [0, .703, -.61],
    [0, .896, -.514], [0, .911, -.343], [0, .79, -.273],
  ].map(v => new THREE.Vector3(...v)));
  const geometry = new THREE.TubeGeometry(curve, 52, 1, 24);
  const { position, normal, uv } = geometry.attributes;
  const colors = [], shade = new THREE.Color(), tip = new THREE.Color(0xffdc99);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = uv.getX(i);
    const radius = (.086 + .121 * Math.sin(Math.PI * t ** .8)) * Math.sqrt(1 - t ** 6);
    curve.getPointAt(t, p).addScaledVector(n.fromBufferAttribute(normal, i), radius);
    position.setXYZ(i, p.x, p.y, p.z);
    shade.set(0xb5491e).lerp(tip, .16 * Math.abs(n.x)
      + .82 * THREE.MathUtils.smoothstep(t + n.y * .029, .735, .78));
    colors.push(shade.r, shade.g, shade.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const tail = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .84 }));
  tail.rotation.y = .56;
  return tail;
}

function squirrel(piece, eyeY, carrying, lower) {
  const rust = 0xcd6229, cream = 0xffe4af;
  piece(rust, 0, .297, 0, .247, .29, .234);
  piece(cream, 0, .267, .143, .184, .214, .128);
  piece(rust, 0, .611, .119, .297, .257, .254);
  for (const side of [-1, 1]) {
    piece(0xb74b20, side * .163, .811, .07, .087, .137, .069, -side * .23);
    piece(0xffb184, side * .17, .845, .118, .055, .073, .025, -side * .23);
    piece(cream, side * .053, .547, .348, .098, .076, .054);
    piece(0xe88546, side * .194, .557, .291, .057, .032, .021, 0, 0, side * .72);
    piece(0xb44c20, side * .166, .174, -.064, .134, .152, .172);
    piece(rust, side * .179, .063, .054, .094, .064, .169, 0, 0, side * .18);
  }
  eyes(piece, .133, eyeY, .337, .059);
  piece(0x48251b, 0, .569, .4, .049, .032, .028);
  piece(0xffd0a3, -.013, .581, .422, .015, .007, .006);

  // 埋めた記録ができる最後の一歩では、着地に合わせて前足と実を一緒に下げる。
  const y = carrying ? .303 - .222 * lower : .324;
  const z = carrying ? .376 + .025 * lower : .252;
  if (carrying) {
    piece(0xf05c26, 0, y, z, .139, .136, .139);
    piece(0x759335, .071, y + .122, z + .039, .064, .016, .037, .3);
  }
  for (const side of [-1, 1]) {
    const handX = side * (carrying ? .116 : .066);
    const handY = y - .016;
    const dx = handX - side * .185, dy = handY - .35, dz = z - .103;
    piece(rust, handX - dx / 2, handY - dy / 2, z - dz / 2,
      .075, .076, Math.hypot(dx, dy, dz) / 2 + .055, 0, Math.atan2(-dy, dz), Math.atan2(dx, Math.hypot(dy, dz)));
    piece(0xe88a48, handX, handY, z, .066, .064, .072);
  }
}

function frog(piece, eyeY) {
  const green = 0x78b947;
  piece(0x58993f, 0, .202, -.042, .262, .185, .281);
  piece(0xffefb7, 0, .21, .118, .231, .182, .224);
  piece(green, 0, .369, .124, .356, .166, .267);
  for (const side of [-1, 1]) {
    piece(green, side * .188, .485, .217, .129, .137, .133);
    piece(0xffda70, side * .188, eyeY, .321, .091, .091, .039);
    piece(0xff9e76, side * .228, .351, .322, .062, .033, .022, 0, 0, side * .58);
    piece(0x407035, side * .039, .391, .387, .012, .01, .008);
    // 膝を左右に張り、かかとから後ろへ水かきを伸ばす。
    piece(0x69ab3e, side * .257, .165, -.072, .142, .125, .203, 0, 0, side * .42);
    piece(0x488736, side * .247, .077, -.192, .094, .059, .178, 0, 0, -side * .28);
    piece(0x9bcf53, side * .285, .053, -.272, .104, .036, .127, 0, 0, -side * .46);
    piece(green, side * .187, .163, .189, .072, .157, .07, side * .19, -.44);
    for (const toe of [-1, 0, 1]) {
      piece(0xade15b, side * .212 + toe * .046, .046, .273,
        .03, .026, .061, 0, 0, toe * .6);
    }
    piece(0x428537, side * .078, .369, -.124, .049, .021, .054, -.19 * side, .14);
  }
  eyes(piece, .188, eyeY, .345, .065);
}

// 用いるのは殻の側面から見た座標。球の表裏で同じ渦を描き、背の丸みで色をつなぐ。
function spiralShell() {
  const material = new THREE.MeshStandardMaterial({ roughness: .48 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 shell;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n shell = position.zy;');
    shader.fragmentShader = 'varying vec2 shell;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      float r = length(shell);
      float phase = r * 2.14 - atan(shell.y, shell.x) / 6.283185;
      float band = abs(fract(phase) - .5);
      float aa = min(.12, fwidth(r)*1.24);
      float line = 1.-smoothstep(.09-aa, .15+aa, band);
      float turn = (1.-smoothstep(.89, .99, r)) * smoothstep(.03,.15,r);
      vec3 amber = mix(vec3(.41,.116,.039),vec3(.93,.415,.113),r);
      diffuseColor.rgb = mix(amber,vec3(1.,.745,.352),line*turn);
      diffuseColor.rgb *= 1.-.32*turn*(1.-smoothstep(.10,.24,band))*(1.-line);
    `);
  };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), material);
  shell.position.set(0, .34, -.103);
  shell.scale.set(.207, .296, .302);
  return shell;
}

function snail(piece, eyeY) {
  piece(0xd3995e, 0, .082, .009, .155, .087, .474);
  piece(0xffda99, 0, .138, .042, .148, .089, .406);
  piece(0xffdb9b, 0, .195, .304, .153, .125, .143);
  for (const side of [-1, 1]) {
    piece(0xeaba76, side * .098, .301, .343, .027, .112, .027, -side * .37, .43);
    piece(0xffaa7b, side * .092, .203, .416, .036, .022, .014, 0, 0, side * .64);
  }
  eyes(piece, .132, eyeY, .381, .047);
}

function smile(width, y, z, curve) {
  const path = new THREE.CatmullRomCurve3([-1, -.5, 0, .5, 1].map(t =>
    new THREE.Vector3(t * width, y + .019 * t ** 2, z - curve * t ** 2)));
  return new THREE.Mesh(new THREE.TubeGeometry(path, 16, .009, 6),
    new THREE.MeshStandardMaterial({ color: 0x583023 }));
}

export function createVisitors(scene) {
  const details = new THREE.Group();
  const tail = plume(), shell = spiralShell();
  tail.name = 'squirrel-tail';
  shell.name = 'snail-shell';
  const frogMouth = smile(.143, .317, .382, .024), snailMouth = smile(.051, .185, .446, .008);
  details.add(tail, shell, frogMouth, snailMouth);
  for (const part of [tail, shell]) part.castShadow = part.receiveShadow = true;
  scene.add(details);
  return ({ world, guest }, model) => {
    const g = world.outings.guest;
    details.visible = !!g;
    if (!g) return;
    const { x, y, z, eyeY, yaw, progress } = guest;
    details.position.set(x, y, z);
    details.rotation.y = yaw;
    tail.visible = g.kind === 'squirrel';
    frogMouth.visible = g.kind === 'frog';
    shell.visible = snailMouth.visible = g.kind === 'snail';
    details.updateMatrix();
    const piece = model(details.matrix);
    if (g.kind === 'snail') snail(piece, eyeY - y);
    else if (g.kind === 'frog') frog(piece, eyeY - y);
    else {
      const burying = progress < 1 && world.landscape.buried.some(p =>
        p.tick === g.moved && p.x === g.x && p.y === g.y);
      const lower = burying ? THREE.MathUtils.smoothstep(progress, .7, 1) : 0;
      squirrel(piece, eyeY - y, world.landscape.carry || burying, lower);
    }
  };
}
