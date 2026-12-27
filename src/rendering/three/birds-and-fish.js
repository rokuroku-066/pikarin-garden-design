// 左右の肩を支点に、畳んだ翼を後ろから横へ開いて羽ばたく。
// 風切羽の長軸と中心を同じ角度で回し、翼の先までつなぐ。
function wings(piece, y, tall, wing, time) {
  const lift = -1.34 * (1 - wing) + wing * Math.sin(time * 18) * 1.08;
  const reach = Math.cos(lift), rise = Math.sin(lift);
  const shoulder = tall ? .19 : .166;
  const feathers = tall ? [0x9fb8ca, 0xb7ccda, 0xd6e3e9] : [0x214474, 0x23598e, 0x347eb1];
  for (const side of [-1, 1]) {
    for (let i = 0; i < feathers.length; i++) {
      const sweep = .36 - i * .22 + wing * (.5 + i * .47);
      const length = .24 - .022 * i + .067 * wing;
      const span = length * Math.sin(sweep);
      piece(feathers[i], .027 - length * Math.cos(sweep), y + .255 + span * rise,
        side * (shoulder + span * reach), length + .02, .044, .064, 0, -side * lift, side * sweep);
    }
    piece(tall ? 0xedf6fa : 0x296fa9, -.055, y + .269 + .068 * rise, side * (shoulder + .068 * reach),
      .208, .081, .135, 0, -side * lift, side * (.21 + wing * .72));
    piece(tall ? 0xfffef8 : 0x83d6e5, -.087, y + .269 + .115 * rise + .073 * reach,
      side * (shoulder + .115 * reach - .073 * rise), .109, .024, .03, 0, -side * lift, side * (.27 + wing * .72));
  }
}

function heron(piece, y) {
  const white = 0xfffef1;
  for (const side of [-1, 1]) {
    // 長い脚は両方とも水面より下まで伸ばし、水際でも途中で切らない。
    const x = side * .073, z = side * .076;
    piece(0x485060, x, y - .27, z, .022, .41, .022, -.09);
    piece(0x39445a, x + .008, y - .19, z, .029, .04, .029);
    piece(0xd0dde2, -.34, y + .26, z, .225, .059, .078, -.19, 0, side * .17);
  }
  piece(white, 0, y + .222, 0, .398, .223, .213);
  // 胸からいったん首を引き、くちばしの下へ向けて伸ばす。
  piece(white, .244, y + .358, 0, .129, .218, .128, .33);
  piece(white, .194, y + .562, 0, .086, .172, .085, -.15);
  piece(white, .274, y + .702, 0, .103, .171, .096, -.7);
  piece(white, .358, y + .81, 0, .182, .146, .147);
  piece(0xdce8e9, .154, y + .906, 0, .163, .026, .042, .085);
  piece(0xe38b21, .637, y + .789, 0, .208, .033, .044, -.058);
  piece(0xffbd34, .574, y + .817, 0, .126, .037, .063, -.089);
  for (const side of [-1, 1]) {
    piece(0xf7b937, .418, y + .831, side * .131, .052, .051, .027);
    piece(0x152438, .425, y + .832, side * .145, .037, .039, .023);
    piece(0xfffefb, .437, y + .846, side * .164, .012, .012, .009);
  }
}

function songbird(piece, y, flight, heritage) {
  const blue = 0x3b87b5;
  piece(blue, 0, y + .248, 0, .324, .226, .209);
  piece(blue, .191, y + .413, 0, .211, .202, .204);
  piece(0xffbf70, .132, y + .204, 0, .219, .191, .199, .18);
  piece(0xffebc2, .082, y + .109, 0, .19, .105, .151);
  piece(0x63bdd7, .104, y + .586, 0, .108, .038, .06, -.33);
  piece(0xe6902a, .419, y + .375, 0, .089, .037, .065, .04);
  piece(0xffbd39, .416, y + .414, 0, .107, .043, .077, -.14);
  if (heritage) piece(0xde4624, .499, y + .307, 0, .09, .1, .09);
  for (const side of [-1, 1]) {
    piece(0x235183, -.369, y + .287, side * .055, .197, .043, .068, -.245, 0, side * .18);
    piece(0xfff1cf, .227, y + .366, side * .17, .104, .061, .034, -.16);
    piece(0x152438, .279, y + .443, side * .178, .048, .053, .038);
    piece(0xfffefb, .296, y + .462, side * .208, .016, .016, .012);
    if (!flight) {
      piece(0x995129, .013, y + .058, side * .062, .019, .073, .019, .2);
      piece(0xe19346, .027, y + .009, side * .062, .076, .024, .027);
    }
  }
}

export function birdModel(piece, { tall, flight, wing, time, y, heritage }) {
  if (tall) heron(piece, y);
  else songbird(piece, y, flight, heritage);
  wings(piece, y, tall, wing, time);
}

export function fishModel(piece, f) {
  const y = -.11 - .13 * (1 - f.alpha);
  const coat = [0xff612b, 0xfffada, 0xffaf34][f.color];
  const fin = [0xff9a4b, 0x9ecacc, 0xffce63][f.color];
  const w = f.leader ? .235 : .18;
  // 赤い頭巾と白い帯、金色の背などを水面より下で描き分ける。
  piece(coat, 0, y, 0, w, .072, .096);
  piece(f.color === 1 ? 0xff5626 : 0xfff1cf, w * (f.color === 1 ? .56 : .16), y + .029, 0,
    w * .292, .049, .081, 0, 0, .26);
  piece(fin, -w * .37, y + .055, 0, w * .39, .027, .025, .12);
  const sway = f.wag * .33;
  piece(coat, -w, y, .06 * Math.sin(sway), .087, .04, .037, 0, 0, sway);
  for (const side of [-1, 1]) {
    // 尾柄の端から二つに分かれた尾びれを広げる。
    const angle = f.wag * .5 + side * .57;
    piece(fin, -w - .059 - .072 * Math.cos(angle), y, .12 * Math.sin(sway) + .072 * Math.sin(angle),
      .106, .022, .046, 0, 0, angle);
    piece(fin, -.026, y, side * .095, .09, .017, .041, 0, 0, side * .62);
    piece(0x17272a, w * .61, y + .042, side * .056, .023, .023, .023);
    piece(0xffffee, w * .61 + .008, y + .06, side * .062, .008, .008, .008);
  }
}
