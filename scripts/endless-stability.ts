import { runEndless } from '../tests/helpers/bot';
const seeds = [1, 2, 3, 4, 5, 42, 777, 20240601];
const maxWave = Number(process.argv[2] ?? 50);
let sum = 0, min = 999;
for (const seed of seeds) {
  const res = runEndless({ seed, maxWave, maxTime: 6000 });
  sum += res.wave; min = Math.min(min, res.wave);
  console.log(`seed=${seed} bestWave=${res.wave} reason=${res.reason} t=${res.time.toFixed(0)} mowers=${res.mowersUsed} kills=${res.stats.kills} lost=${res.stats.plantsLost}`);
}
console.log(`avg=${(sum / seeds.length).toFixed(1)} min=${min}`);
