import type { EndlessConfig, SpawnGroup, WaveDef } from '../engine/types';
import { RNG, deriveSeed } from '../engine/rng';
import { trimWaveToBudget, waveThreat } from './levels';

/**
 * 生存无尽：泳池 6 行。核心组合：冰西瓜群减速、玉米加农炮爆发、忧郁菇清漏、南瓜头保护。
 * 波次由 seed + wave 确定性生成，因此可以只保存 { seed, wave, deck } 并在刷新后继续。
 */
export const ENDLESS: EndlessConfig = {
  scene: 'pool',
  startSun: 350,
  skySunInterval: 6,
  skySunFirst: 3,
  maxAlive: 26,
  slots: 10,
  defaultDeck: ['sunflower', 'twinsunflower', 'peashooter', 'lilypad', 'cattail', 'wintermelon', 'corncannon', 'tallnut', 'pumpkin', 'spikeweed'],
  cardPool: [
    'sunflower', 'twinsunflower', 'peashooter', 'snowpea', 'repeater', 'gatling', 'threepeater', 'lilypad', 'cattail',
    'wallnut', 'tallnut', 'pumpkin', 'potatomine', 'chomper', 'squash', 'cherrybomb', 'jalapeno', 'iceberg', 'cabbage',
    'kernel', 'melon', 'wintermelon', 'magnet', 'coffee', 'spikeweed', 'spikerock', 'cactus', 'blover', 'gloom', 'corncannon',
  ],
  startWave: 1,
};

interface WeightedEntry {
  type: string;
  w: number;
  minWave: number;
  poolOnly?: boolean;
}

const LAND_TABLE: WeightedEntry[] = [
  { type: 'normal', w: 10, minWave: 1 },
  { type: 'cone', w: 8, minWave: 1 },
  { type: 'bucket', w: 5, minWave: 6 },
  { type: 'pole', w: 4, minWave: 3 },
  { type: 'newspaper', w: 3, minWave: 4 },
  { type: 'screen', w: 3, minWave: 7 },
  { type: 'jack', w: 2.2, minWave: 8 },
  { type: 'ladder', w: 2.2, minWave: 9 },
  { type: 'zomboni', w: 1.2, minWave: 8 },
  { type: 'balloon', w: 1.0, minWave: 9 },
  { type: 'digger', w: 1.0, minWave: 11 },
  { type: 'catapult', w: 0.9, minWave: 12 },
  { type: 'bungee', w: 0.7, minWave: 13 },
  { type: 'football', w: 1.8, minWave: 9 },
];

const POOL_TABLE: { type: string; w: number; minWave: number }[] = [
  { type: 'ducky', w: 10, minWave: 1 },
  { type: 'snorkel', w: 3.5, minWave: 6 },
  { type: 'dolphin', w: 3.5, minWave: 7 },
];

function pickWeighted(rng: RNG, table: WeightedEntry[], wave: number): string | null {
  const avail = table.filter((e) => wave >= e.minWave);
  if (avail.length === 0) return null;
  const total = avail.reduce((s, e) => s + e.w, 0);
  let r = rng.next() * total;
  for (const e of avail) {
    r -= e.w;
    if (r <= 0) return e.type;
  }
  return avail[avail.length - 1].type;
}

/** 为第 wave 波（从 1 开始）生成确定性的波次定义 */
export function generateEndlessWave(wave: number, seed: number): WaveDef {
  const rng = new RNG(deriveSeed(seed, wave, 17));
  const huge = wave % 5 === 0;
  const flag = wave % 5 === 1 || huge;
  const delay = wave <= 3 ? 30 : huge ? 30 : 26;
  // 总“单位数”随波次增长，每 5 波一个大波。大波分批入场由引擎的生成队列 + maxAlive 控制。
  // 第 1 波只有约 5 只（给玩家铺经济和防线的发育期），之后线性爬升，大波 ×1.7。
  const units = Math.round((2 + wave * 0.55) * (huge ? 1.45 : 1));
  const landCount = Math.max(2, Math.round(units * 0.68));
  const poolCount = Math.max(1, units - landCount);
  const land: Record<string, number> = {};
  const pool: Record<string, number> = {};

  for (let i = 0; i < landCount; i++) {
    const t = pickWeighted(rng, LAND_TABLE, wave);
    if (!t) break;
    land[t] = (land[t] ?? 0) + 1;
  }
  // 巨人：第 10 波起在每 5 波的大波中登场，随波次缓慢增加数量
  if (huge && wave >= 10) {
    land.gargantuar = 1 + Math.floor((wave - 10) / 15);
  }
  // 第 12 波起的大波保证至少一只飞贼；第 15 波起的小波也有概率出现
  if (wave >= 12 && huge) land.bungee = Math.max(land.bungee ?? 0, 1 + Math.floor((wave - 12) / 20));
  else if (wave >= 15 && rng.chance(0.35)) land.bungee = (land.bungee ?? 0) + 1;
  // 气球从第 6 波起出现，大波中保底
  if (wave >= 6 && huge) land.balloon = Math.max(land.balloon ?? 0, 2);

  for (let i = 0; i < poolCount; i++) {
    const t = pickWeighted(rng, POOL_TABLE.map((e) => ({ ...e })), wave);
    if (!t) break;
    pool[t] = (pool[t] ?? 0) + 1;
  }

  const spawns: SpawnGroup[] = [];
  for (const [type, count] of Object.entries(land)) spawns.push({ type, count, row: 'land' });
  for (const [type, count] of Object.entries(pool)) spawns.push({ type, count, row: 'pool' });
  // 威胁预算：随波次平滑增长的强度上限（保证第 1 波只有 1-2 只基础僵尸，之后逐波加码）
  const cap = (wave === 1 ? 4 : 3 + wave * 0.7) * (huge ? 1.2 : 1);
  if (waveThreat({ spawns }) > cap) trimWaveToBudget(spawns, cap);
  return { delay, flag, huge, spawns };
}

export function describeEndlessWave(wave: number): string {
  const huge = wave % 5 === 0;
  return huge ? `第 ${wave} 波 · 大波尸潮` : `第 ${wave} 波`;
}
