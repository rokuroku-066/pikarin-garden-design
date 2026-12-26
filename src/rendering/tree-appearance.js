import { mixColor } from '../core/color.js';
import { traitValue } from '../simulation/heritage.js';
import { seasonBlend } from './seasons.js';

// 主枝の先を基準にした房の横幅、上への伸び、外縁の垂れ。各季節は陰と若葉の色の組。
const crowns = [
  { // 丸く茂る
    spread: .92, rise: 1.12, drop: .22, width: .97, bark: '#956649',
    colors: [['#407330', '#b2d455'], ['#235b36', '#91bf3b'], ['#b7461c', '#ffb32c'], ['#64543c', '#bb9650']],
  },
  { // 傘のように広がる
    spread: 1.28, rise: .48, drop: .08, width: .8, bark: '#ac8054',
    colors: [['#587528', '#c4d355'], ['#426b2b', '#a8c83d'], ['#ca7214', '#ffdc41'], ['#786539', '#cfac64']],
  },
  { // 上に伸びる
    spread: .69, rise: 1.5, drop: 0, width: .68, bark: '#805541',
    colors: [['#286c42', '#91ce5c'], ['#185342', '#68ad47'], ['#962635', '#f67b2c'], ['#604538', '#a47753']],
  },
  { // 枝垂れる
    spread: 1.06, rise: .75, drop: .88, width: .49, bark: '#938067',
    colors: [['#397753', '#adda80'], ['#236153', '#8dc460'], ['#a65c29', '#ffc454'], ['#615b46', '#afa37a']],
  },
];

const crownOf = tree => crowns[tree.heritage.family % crowns.length];

export function crownSpread(tree) {
  return crownOf(tree).spread * (.84 + .32 * traitValue(tree, 'branchSpread'));
}

// 親子で共通の輪郭に、受け継いだ形質の差を重ねる。庭と親子の挿絵で共有する。
export function treeAppearance(tree, season) {
  const { rise, drop, width, bark, colors } = crownOf(tree);
  const blend = seasonBlend(season.progress);
  const [shade, light] = colors[season.index].map((color, i) =>
    mixColor(color, colors[(season.index + 1) % colors.length][i], blend));
  return {
    spread: crownSpread(tree),
    rise: rise * (.86 + .28 * traitValue(tree, 'height')),
    leafWidth: width * (.74 + .52 * traitValue(tree, 'leafWidth')),
    drop, bark, shade, light,
  };
}
