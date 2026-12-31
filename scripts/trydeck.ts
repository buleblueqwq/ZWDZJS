import { LEVEL_BY_ID } from '../src/data/levels';
import { GameEngine } from '../src/engine/engine';
import { runBattle } from '../tests/helpers/bot';
const id = Number(process.argv[2]);
const deck = process.argv.slice(3);
const lv = LEVEL_BY_ID[id];
const res = runBattle(new GameEngine({ mode: 'adventure', level: lv, deck, seed: 12345 + id, autoCollect: true }));
console.log(id, res.won ? 'PASS' : 'FAIL', res.reason, res.time.toFixed(0), 'wave', res.wave, 'mowers', res.mowersUsed);
