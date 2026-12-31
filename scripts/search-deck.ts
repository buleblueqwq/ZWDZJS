import { LEVEL_BY_ID } from '../src/data/levels';
import { GameEngine } from '../src/engine/engine';
import { runBattle } from '../tests/helpers/bot';
const id = Number(process.argv[2]);
const k = Number(process.argv[3]);
const lv = LEVEL_BY_ID[id];
const mandatory = lv.forced.slice();
const extras = lv.cards.filter((c) => !mandatory.includes(c));
const need = Math.min(k, lv.slots - mandatory.length);
const results: string[] = [];
function* combos(arr: string[], n: number, start = 0, cur: string[] = []): Generator<string[]> {
  if (cur.length === n) { yield [...cur]; return; }
  for (let i = start; i <= arr.length - (n - cur.length); i++) { cur.push(arr[i]); yield* combos(arr, n, i + 1, cur); cur.pop(); }
}
let tried = 0, wins: string[][] = [];
for (const ex of combos(extras, need)) {
  tried++;
  const deck = [...mandatory, ...ex];
  const res = runBattle(new GameEngine({ mode: 'adventure', level: lv, deck, seed: 12345 + id, autoCollect: true }));
  if (res.won) { wins.push(deck); console.log('PASS', deck.join(' ')); if (wins.length >= 12) break; }
}
console.log('tried', tried, 'wins', wins.length);
if (!wins.length) console.log('no winning combo with mandatory', mandatory.join(','));
