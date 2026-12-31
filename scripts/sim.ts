/* 开发期平衡工具：运行 `npx vite-node scripts/sim.ts [levelId ...]` 查看机器人过关情况与日志 */
import { LEVELS, MINIGAMES, VASEBREAKERS } from '../src/data/levels';
import { runLevel, runBattle } from '../tests/helpers/bot';
import { GameEngine, makeVaseLevel } from '../src/engine/engine';
import { VaseBot, IZ_PLANS, runIzombie } from '../tests/helpers/puzzleBots';
import { IZOMBIES } from '../src/data/levels';

const args = process.argv.slice(2);
const verbose = args.includes('-v');
const ids = args.filter((a) => /^\d+$/.test(a)).map(Number);

if (args.includes('--iz')) {
  for (const z of IZOMBIES) {
    const res = runIzombie(z, IZ_PLANS[z.id]);
    console.log(z.id, res.won ? 'PASS' : 'FAIL', res.reason, res.time.toFixed(1), 'placed', res.placed, '/', (IZ_PLANS[z.id] ?? []).length, JSON.stringify(res.stats), res.brains.map((b) => (b ? 'O' : 'X')).join(''));
  }
  process.exit(0);
}

if (args.includes('--vases')) {
  for (const v of VASEBREAKERS) {
    const engine = new GameEngine({ mode: 'vasebreaker', level: makeVaseLevel(v), vase: v, deck: [], seed: v.seed, autoCollect: true });
    const res = VaseBot.run(engine);
    console.log(v.id, res.won ? 'PASS' : 'FAIL', res.reason, res.time.toFixed(1), JSON.stringify(res.stats));
  }
  process.exit(0);
}

const levels = ids.length ? LEVELS.filter((l) => ids.includes(l.id)) : LEVELS;
const mini = args.includes('--mini');

let pass = 0, fail = 0;
for (const level of levels) {
  const res = runLevel(level);
  const ok = res.won;
  if (ok) pass++; else fail++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} L${String(level.id).padStart(2, '0')} ${level.name.padEnd(8, '　')} t=${res.time.toFixed(0).padStart(4)}s wave=${res.wave} mowers=${res.mowersUsed} kills=${res.stats.kills} planted=${res.stats.plantsPlanted} lost=${res.stats.plantsLost} ${ok ? '' : 'reason=' + res.reason}`,
  );
  if (!ok || verbose) {
    const tail = verbose ? res.log : res.log.slice(-18);
    for (const line of tail) console.log('   ', line);
  }
}
if (mini) {
  for (const m of MINIGAMES) {
    const res = runLevel(m.level);
    console.log(`${res.won ? 'PASS' : 'FAIL'} MINI ${m.id} t=${res.time.toFixed(0)} wave=${res.wave} mowers=${res.mowersUsed} kills=${res.stats.kills} ${res.won ? '' : 'reason=' + res.reason}`);
    if (!res.won) for (const line of res.log.slice(-20)) console.log('   ', line);
  }
}
console.log(`\nSummary: ${pass} pass, ${fail} fail`);
