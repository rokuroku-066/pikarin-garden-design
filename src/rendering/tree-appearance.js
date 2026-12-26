import { mixColor } from '../core/color.js';
import { traitValue } from '../simulation/heritage.js';
import { treeForm } from '../simulation/vegetation.js';
import { seasonBlend } from './seasons.js';

// 主枝の先を基準にした房の横幅、上への伸び、外縁の垂れ。各季節は陰と若葉の色の組。
const crowns = [
  {
    kind: 'apple', spread: .96, rise: .72, drop: .25, width: 1, bark: '#95684d',
    colors: [['#244f30', '#89cf5c'], ['#204b2d', '#7ab33f'], ['#9d401d', '#fbb638'], ['#67513c', '#bc9354']],
  },
  {
    kind: 'zelkova', spread: 1.4, rise: 1.03, drop: .08, width: .92, bark: '#ac8d70',
    colors: [['#476229', '#b8d74c'], ['#355f28', '#b4cd54'], ['#b84517', '#ffbe3b'], ['#7b6241', '#d6a95a']],
  },
  {
    kind: 'birch', spread: .73, rise: 1.48, drop: .36, width: 1, bark: '#fff8e6',
    colors: [['#376641', '#93dd77'], ['#336c3a', '#a9d457'], ['#bc791c', '#ffe266'], ['#836c40', '#bfa874']],
  },
  {
    kind: 'willow', spread: 1.23, rise: .85, drop: 1.56, width: .8, bark: '#847058',
    colors: [['#27574c', '#91d988'], ['#29614f', '#81bd79'], ['#8f7029', '#ffe46d'], ['#665d46', '#b4a177']],
  },
  {
    kind: 'yew', spread: 1.06, rise: 1.63, drop: .18, width: .95, bark: '#975f42',
    colors: [['#153f33', '#82b657'], ['#10382f', '#62a35a'], ['#173f34', '#77a455'], ['#193c38', '#749d77']],
  },
  {
    kind: 'oak', spread: 1.32, rise: .96, drop: .3, width: 1.08, bark: '#765743',
    colors: [['#224525', '#92bb43'], ['#294426', '#81a53e'], ['#833d1e', '#e69031'], ['#614834', '#aa7942']],
  },
  {
    kind: 'rowan', spread: .93, rise: 1.16, drop: .14, width: .99, bark: '#897668',
    colors: [['#2c613d', '#a3cc63'], ['#1f4c37', '#89b946'], ['#8c1d26', '#ff6623'], ['#663f35', '#b37453']],
  },
];

const byForm = Object.fromEntries(crowns.map(crown => [crown.kind, crown]));
const crownOf = tree => byForm[treeForm(tree)];

export function crownSpread(tree) {
  return crownOf(tree).spread * (.84 + .32 * traitValue(tree, 'branchSpread'));
}

// 主枝より下にも顔を隠す葉がある系統では、その高さでも重なりを調べる。
export function lowerCrown(tree) {
  const { kind, drop } = crownOf(tree);
  return kind === 'willow' ? drop : kind === 'yew' ? 1.2 : 0;
}

// 親子で共通の輪郭に、受け継いだ形質の差を重ねる。庭と親子の挿絵で共有する。
export function treeAppearance(tree, season) {
  const { kind, rise, drop, width, bark, colors } = crownOf(tree);
  const blend = seasonBlend(season.progress);
  const [shade, light] = colors[season.index].map((color, i) =>
    mixColor(color, colors[(season.index + 1) % colors.length][i], blend));
  return {
    spread: crownSpread(tree),
    rise: rise * (.86 + .28 * traitValue(tree, 'height')),
    leafWidth: width * (.74 + .52 * traitValue(tree, 'leafWidth')),
    kind, drop, bark, shade, light,
  };
}
