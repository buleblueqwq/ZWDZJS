import type { LevelDef, SpawnGroup, WaveDef, SceneType, TutorialStepDef } from '../engine/types';
import { SCENES } from '../engine/types';

/** 单波规格：land=陆路随机行，pool=水路随机行；同一波内先陆路后水路，逐只错峰入场并由 maxAlive 限流。 */
export interface WaveSpec {
  delay: number;
  land?: Record<string, number>;
  pool?: Record<string, number>;
  flag?: boolean;
  huge?: boolean;
}

interface LevelSpec {
  id: number;
  name: string;
  nameEn: string;
  scene: SceneType;
  startSun: number;
  cards: string[];
  forced: string[];
  recommended: string[];
  slots?: number;
  waves: WaveSpec[];
  skySunInterval?: number;
  skySunFirst?: number;
  maxAlive?: number;
  graves?: { row: number; col: number }[];
  graveEvery?: number;
  maxGraves?: number;
  tutorial?: TutorialStepDef[];
  hint?: string;
  hintEn?: string;
  /** 迷你游戏等特殊关卡可覆盖默认威胁预算（普通波 / 大波点数上限） */
  budget?: { normal: number; huge: number };
}

/**
 * 威胁点数权重：用于波次预算归一化与关卡设计自检。
 * 数值约等于“这只僵尸相当于多少只普通僵尸的防守压力”。
 */
export const THREAT_WEIGHT: Record<string, number> = {
  normal: 1, flag: 1.2, imp: 0.9, ducky: 1.4, cone: 2, pole: 1.7, newspaper: 2, snorkel: 1.6,
  bucket: 3.4, screen: 3.4, football: 4.5, balloon: 2.4, dolphin: 2.3, digger: 2.4, ladder: 2.6,
  jack: 2.6, bungee: 2.8, catapult: 3.2, zomboni: 4.8, gargantuar: 8,
};

/** 某一波的威胁点数 */
export function waveThreat(wave: Pick<WaveDef, 'spawns'>): number {
  return wave.spawns.reduce((s, g) => s + g.count * (THREAT_WEIGHT[g.type] ?? 2), 0);
}

/**
 * 每关的波次威胁预算（点数上限）。随关卡序号平滑增长：
 * 普通波 ≈ 大波的 55%，大波上限从第 1 关的约 2.5 点增长到第 50 关的约 33 点。
 */
export interface BudgetTuning {
  /** 第 0 关的大波预算基数 */
  base: number;
  /** 每关大波预算的增量 */
  slope: number;
  /** 普通波预算 / 大波预算 */
  normalRatio: number;
}

/** 默认难度曲线：大波预算 = round(base + slope × 关卡序号)，普通波 = 大波 × normalRatio */
export const DEFAULT_BUDGET_TUNING: BudgetTuning = { base: 1.0, slope: 0.42, normalRatio: 0.6 };

/** 场景预算系数：屋顶每株植物多 25 阳光花盆且直线射界受限，迷雾有墓碑与视野成本，预算相应收紧 */
export const SCENE_BUDGET_FACTOR: Record<SceneType, number> = { day: 1, night: 1, pool: 1, fog: 0.6, roof: 0.6 };

/** 天降阳光间隔：白天 9 秒；屋顶因花盆开销更大，天降更频繁（7 秒）；夜晚无天降 */
export const SKY_SUN_INTERVAL: Record<SceneType, number> = { day: 9, night: 0, pool: 9, roof: 7, fog: 0 };

export function waveBudgetCaps(levelId: number, tuning: BudgetTuning = DEFAULT_BUDGET_TUNING): { normal: number; huge: number } {
  const huge = Math.max(2, Math.round(tuning.base + levelId * tuning.slope));
  return { normal: Math.max(1, Math.round(huge * tuning.normalRatio)), huge };
}

/** 把一波的僵尸数量按威胁预算裁剪：优先削减高威胁僵尸的多余数量（每种至少保留 1 只） */
export function trimWaveToBudget(spawns: SpawnGroup[], cap: number): void {
  const threat = (): number => spawns.reduce((s, g) => s + g.count * (THREAT_WEIGHT[g.type] ?? 2), 0);
  let guard = 0;
  while (threat() > cap + 1e-9 && guard++ < 400) {
    let pick: SpawnGroup | null = null;
    let pickW = -1;
    for (const g of spawns) {
      if (g.count <= 1) continue;
      const w = THREAT_WEIGHT[g.type] ?? 2;
      if (w > pickW) { pick = g; pickW = w; }
    }
    if (pick) { pick.count -= 1; continue; }
    // 每种都只剩 1 只仍超预算：整组移除威胁最低的一组，直到达标或只剩一组
    if (spawns.length <= 1) break;
    let dropIdx = 0;
    let dropW = Infinity;
    for (let i = 0; i < spawns.length; i++) {
      const w = THREAT_WEIGHT[spawns[i].type] ?? 2;
      if (w < dropW) { dropW = w; dropIdx = i; }
    }
    spawns.splice(dropIdx, 1);
  }
  for (let i = spawns.length - 1; i >= 0; i--) if (spawns[i].count <= 0) spawns.splice(i, 1);
}

export const WORLD_NAMES: Record<number, { zh: string; en: string; scene: SceneType }> = {
  1: { zh: '白天庭院', en: 'Day Lawn', scene: 'day' },
  2: { zh: '夜幕草坪', en: 'Night Lawn', scene: 'night' },
  3: { zh: '泳池派对', en: 'Pool Party', scene: 'pool' },
  4: { zh: '迷雾码头', en: 'Foggy Pier', scene: 'fog' },
  5: { zh: '屋顶决战', en: 'Rooftop Finale', scene: 'roof' },
};

const W = (delay: number, land: Record<string, number>, extra: Partial<WaveSpec> = {}): WaveSpec => ({ delay, land, ...extra });
const WP = (delay: number, land: Record<string, number>, pool: Record<string, number>, extra: Partial<WaveSpec> = {}): WaveSpec => ({
  delay, land, pool, ...extra,
});

/**
 * 紧凑的波次写法，支持两种形态：
 *   泳池关  [delay, land, pool?, flag?, huge?]
 *   非泳池关 [delay, land, flag?, huge?]（第三项直接写布尔值时自动识别为 flag）
 */
type WaveRow = [number, Record<string, number>, (Record<string, number> | boolean)?, boolean?, boolean?];
const waves = (rows: WaveRow[]): WaveSpec[] =>
  rows.map(([delay, land, a, b, c]) => {
    if (typeof a === 'boolean') return { delay, land, flag: a, huge: b as boolean | undefined };
    return { delay, land, pool: a, flag: b as boolean | undefined, huge: c };
  });

// 常用卡片池（保持每关可用卡组；forced 必须包含答案位）
const ROOF_POOL = [
  'sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'wintermelon', 'corncannon',
  'squash', 'cherrybomb', 'jalapeno', 'wallnut', 'tallnut', 'pumpkin', 'magnet', 'coffee', 'gloom', 'blover',
  'cactus', 'spikeweed', 'spikerock', 'potatomine',
];
const FOG_POOL = [
  'sunflower', 'sunshroom', 'twinsunflower', 'peashooter', 'snowpea', 'repeater', 'gatling', 'wallnut', 'tallnut',
  'pumpkin', 'potatomine', 'chomper', 'squash', 'cherrybomb', 'jalapeno', 'cabbage', 'kernel', 'melon', 'wintermelon',
  'magnet', 'spikeweed', 'spikerock', 'cactus', 'blover', 'plantern', 'gloom', 'iceberg', 'gravebuster', 'threepeater',
];
const POOL_POOL = [
  'sunflower', 'twinsunflower', 'peashooter', 'snowpea', 'repeater', 'gatling', 'threepeater', 'lilypad', 'cattail',
  'wallnut', 'tallnut', 'pumpkin', 'potatomine', 'chomper', 'squash', 'cherrybomb', 'jalapeno', 'cabbage', 'kernel',
  'melon', 'wintermelon', 'magnet', 'coffee', 'spikeweed', 'spikerock', 'cactus', 'blover', 'gloom', 'iceberg', 'corncannon',
];

const SPECS: LevelSpec[] = [
  // ───────────── 世界 1：白天庭院 ─────────────
  {
    id: 1, name: '初学乍练', nameEn: 'First Sprout', scene: 'day', startSun: 100,
    cards: ['sunflower', 'peashooter'], forced: ['sunflower', 'peashooter'], recommended: ['sunflower', 'peashooter'], slots: 2,
    waves: waves([[15, { normal: 1 }], [16, { normal: 2 }], [17, { normal: 2 }, undefined, true]]),
    hint: '先种向日葵积累阳光，再在僵尸所在行种豌豆射手。阳光可以点击收集。',
    hintEn: 'Plant Sunflowers first, then Peashooters in the lane with zombies. Click sun to collect it.',
    tutorial: [
      { id: 't1', zh: '点击掉落的阳光收集它', en: 'Click a falling sun to collect it', done: 'collectSun', count: 1 },
      { id: 't2', zh: '种一株向日葵', en: 'Plant a Sunflower', done: 'plant', target: 'sunflower', count: 1 },
      { id: 't3', zh: '再收集 2 个阳光', en: 'Collect 2 more sun', done: 'collectSun', count: 3 },
      { id: 't4', zh: '种一株豌豆射手', en: 'Plant a Peashooter', done: 'plant', target: 'peashooter', count: 1 },
      { id: 't5', zh: '消灭第一只僵尸', en: 'Defeat your first zombie', done: 'kill', count: 1 },
    ],
  },
  {
    id: 2, name: '草坪新兵', nameEn: 'Lawn Recruits', scene: 'day', startSun: 100,
    cards: ['sunflower', 'peashooter', 'wallnut'], forced: ['sunflower', 'peashooter'], recommended: ['sunflower', 'peashooter', 'wallnut'], slots: 3,
    waves: waves([[14, { normal: 2 }], [17, { normal: 2 }], [18, { normal: 3 }, undefined, true]]),
  },
  {
    id: 3, name: '路障警报', nameEn: 'Cone Alert', scene: 'day', startSun: 100,
    cards: ['sunflower', 'peashooter', 'wallnut', 'potatomine'], forced: ['sunflower', 'peashooter', 'potatomine'],
    recommended: ['sunflower', 'peashooter', 'wallnut', 'potatomine'], slots: 4,
    waves: waves([
      [15, { normal: 2 }], [17, { normal: 2, cone: 1 }], [18, { cone: 1, normal: 2 }], [19, { cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '路障僵尸护甲较厚，可以用土豆雷炸掉，或集中两行火力。',
    hintEn: 'Coneheads have armor. Potato Mines or focused fire will handle them.',
  },
  {
    id: 4, name: '撑杆惊魂', nameEn: 'Vaulting Trouble', scene: 'day', startSun: 125,
    cards: ['sunflower', 'peashooter', 'wallnut', 'potatomine', 'snowpea', 'tallnut'],
    forced: ['sunflower', 'peashooter', 'tallnut'], recommended: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut'], slots: 5,
    waves: waves([
      [15, { normal: 2 }], [18, { normal: 2, pole: 1 }], [18, { cone: 2, pole: 1 }], [20, { pole: 2, normal: 3 }, undefined, true],
    ]),
    hint: '高坚果能挡住撑杆跳僵尸的第一跳；寒冰射手可以减速它们。',
    hintEn: 'Tall-nuts stop Pole Vaulters; Snow Peas slow them down.',
  },
  {
    id: 5, name: '铁桶初现', nameEn: 'Bucket Arrival', scene: 'day', startSun: 125,
    cards: ['sunflower', 'peashooter', 'wallnut', 'potatomine', 'snowpea', 'tallnut', 'cherrybomb', 'repeater'],
    forced: ['sunflower', 'peashooter', 'cherrybomb'],
    recommended: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'repeater', 'cherrybomb'], slots: 7,
    waves: waves([
      [15, { normal: 2, bucket: 1 }], [18, { cone: 2, normal: 2 }], [18, { bucket: 1, pole: 2 }], [20, { bucket: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '樱桃炸弹有 1 秒引信，适合处理成堆的铁桶僵尸。',
    hintEn: 'Cherry Bomb has a 1s fuse. Great for clustered Bucketheads.',
  },
  {
    id: 6, name: '读报先生', nameEn: 'Extra! Extra!', scene: 'day', startSun: 150,
    cards: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'cherrybomb', 'repeater', 'potatomine', 'squash', 'kernel'],
    forced: ['sunflower', 'peashooter', 'squash'],
    recommended: ['sunflower', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'repeater', 'cherrybomb', 'squash'], slots: 8,
    waves: waves([
      [15, { newspaper: 1, normal: 2 }], [18, { newspaper: 2, cone: 1 }], [18, { pole: 2, newspaper: 1, normal: 1 }],
      [20, { newspaper: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '读报僵尸的报纸碎掉后会暴怒，尽快集火或让窝瓜、樱桃直接解决。',
    hintEn: 'Newspaper Zombies enrage once their paper is shredded. Finish them quickly.',
  },
  {
    id: 7, name: '铁栅难关', nameEn: 'Screen Door', scene: 'day', startSun: 150,
    cards: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'cherrybomb', 'repeater', 'squash', 'potatomine', 'kernel', 'cabbage'],
    forced: ['sunflower', 'peashooter', 'cabbage'],
    recommended: ['sunflower', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'repeater', 'cherrybomb', 'cabbage'], slots: 8,
    waves: waves([
      [16, { screen: 1, normal: 2 }], [18, { screen: 1, bucket: 1, cone: 1 }], [19, { newspaper: 2, normal: 2 }],
      [20, { screen: 2, bucket: 1, newspaper: 1, normal: 2 }, undefined, true],
    ]),
    hint: '铁栅门能挡住直线豌豆，但卷心菜、玉米等抛物投手可以越过铁门直接命中。',
    hintEn: 'Screen doors block straight peas, but lobbed Cabbage and Kernel-pults sail right over them.',
  },
  {
    id: 8, name: '铁桶冲锋', nameEn: 'Bucket Rush', scene: 'day', startSun: 150,
    cards: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'cherrybomb', 'repeater', 'squash', 'potatomine', 'kernel', 'cabbage', 'melon'],
    forced: ['sunflower', 'peashooter', 'tallnut', 'cherrybomb'],
    recommended: ['sunflower', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'repeater', 'cherrybomb', 'cabbage'], slots: 8,
    waves: waves([
      [16, { bucket: 1, cone: 2 }], [18, { bucket: 1, pole: 2, normal: 1 }], [19, { bucket: 2, newspaper: 2 }],
      [20, { bucket: 2, cone: 2, normal: 3 }, undefined, true],
    ]),
    hint: '铁桶僵尸护甲很厚：寒冰减速 + 高坚果拖延 + 樱桃炸弹或双发射手集中处理。',
    hintEn: 'Bucketheads have heavy armor: slow them, stall with Tall-nuts, and burst them down with Cherry Bombs or Repeaters.',
  },
  {
    id: 9, name: '暮色前奏', nameEn: 'Prelude to Dusk', scene: 'day', startSun: 175,
    cards: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'cherrybomb', 'repeater', 'squash', 'potatomine', 'kernel', 'cabbage', 'melon'],
    forced: ['sunflower', 'peashooter', 'tallnut', 'cherrybomb'],
    recommended: ['sunflower', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'repeater', 'cherrybomb', 'cabbage'], slots: 8,
    waves: waves([
      [16, { normal: 2, bucket: 1, cone: 1 }], [18, { newspaper: 2, bucket: 1, pole: 1 }], [19, { screen: 2, bucket: 1, newspaper: 1 }],
      [20, { screen: 2, pole: 2, bucket: 1, cone: 2, normal: 2 }, undefined, true],
    ]),
  },
  {
    id: 10, name: '庭院守卫战', nameEn: 'Yard Showdown', scene: 'day', startSun: 175, maxAlive: 22,
    cards: ['sunflower', 'peashooter', 'wallnut', 'snowpea', 'tallnut', 'cherrybomb', 'repeater', 'squash', 'potatomine', 'kernel', 'cabbage', 'melon'],
    forced: ['sunflower', 'peashooter', 'tallnut', 'cherrybomb', 'cabbage'],
    recommended: ['sunflower', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'repeater', 'cherrybomb', 'cabbage'], slots: 8,
    waves: waves([
      [16, { cone: 2, normal: 2 }], [18, { bucket: 1, pole: 2, normal: 2 }], [18, { screen: 1, newspaper: 2, cone: 1 }],
      [19, { bucket: 2, pole: 1, normal: 2 }], [19, { screen: 2, bucket: 1, pole: 2 }, undefined, true],
      [22, { bucket: 2, screen: 2, newspaper: 2, cone: 2, normal: 3 }, undefined, true, true],
    ]),
    hint: '最终大波会分批入场，留好樱桃炸弹和阳光应急。',
    hintEn: 'The final huge wave arrives in batches. Save a Cherry Bomb and some sun for emergencies.',
  },

  // ───────────── 世界 2：夜幕草坪 ─────────────
  {
    id: 11, name: '月下初战', nameEn: 'First Night', scene: 'night', startSun: 150,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'wallnut', 'gravebuster', 'potatomine'],
    forced: ['sunflower', 'sunshroom', 'gravebuster'], recommended: ['sunflower', 'sunshroom', 'peashooter', 'wallnut', 'gravebuster', 'potatomine'], slots: 6,
    graves: [{ row: 2, col: 4 }, { row: 0, col: 6 }], graveEvery: 24, maxGraves: 5,
    waves: waves([
      [18, { normal: 2 }], [19, { normal: 2, cone: 1 }], [20, { cone: 2, normal: 2 }], [21, { normal: 3, cone: 2 }, undefined, true],
    ]),
    hint: '夜晚没有天降阳光，蘑菇会直接工作；墓碑会占用格子，用墓碑吞噬者清理它。',
    hintEn: 'No sky sun at night, and mushrooms work directly. Graves block tiles: use Grave Buster to clear them.',
  },
  {
    id: 12, name: '夜色渐浓', nameEn: 'Deepening Night', scene: 'night', startSun: 150,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'gravebuster', 'potatomine', 'tallnut'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'peashooter'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'potatomine'], slots: 8,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 3 }, { row: 4, col: 6 }], graveEvery: 24, maxGraves: 5,
    waves: waves([
      [17, { normal: 2, cone: 1 }], [19, { pole: 1, cone: 2 }], [19, { normal: 2, pole: 1, cone: 1 }],
      [21, { cone: 3, normal: 3, pole: 1 }, undefined, true],
    ]),
  },
  {
    id: 13, name: '报纸与铁桶', nameEn: 'Paper & Buckets', scene: 'night', startSun: 150,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'gravebuster', 'potatomine', 'tallnut', 'chomper', 'kernel', 'cabbage'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'tallnut'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'chomper', 'gravebuster'], slots: 8,
    graves: [{ row: 0, col: 4 }, { row: 2, col: 6 }, { row: 4, col: 3 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [17, { newspaper: 1, bucket: 1, normal: 1 }], [19, { newspaper: 2, cone: 2 }], [19, { bucket: 2, pole: 2 }],
      [21, { newspaper: 2, bucket: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '大嘴花能一口吞掉报纸、铁桶僵尸，但咀嚼 14 秒，记得用坚果保护它。',
    hintEn: 'Chomper swallows paper and bucket zombies whole, but chews for 14s. Protect it.',
  },
  {
    id: 14, name: '铁门夜袭', nameEn: 'Screen Door Night', scene: 'night', startSun: 175,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'gravebuster', 'potatomine', 'tallnut', 'chomper', 'kernel', 'cabbage', 'magnet', 'melon'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'magnet'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'magnet', 'wallnut', 'tallnut'], slots: 8,
    graves: [{ row: 1, col: 6 }, { row: 3, col: 4 }, { row: 0, col: 3 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { screen: 1, bucket: 1, normal: 2 }], [19, { screen: 1, newspaper: 2, cone: 1 }], [20, { bucket: 2, screen: 1, normal: 2 }],
      [22, { screen: 2, bucket: 2, newspaper: 2, cone: 2 }, undefined, true],
    ]),
    hint: '磁力菇在夜晚直接工作；吸走铁门后，豌豆就能直接打到僵尸。',
    hintEn: 'Magnet-shroom works for free at night. Remove the screen door and peas hit home.',
  },
  {
    id: 15, name: '矿工地道', nameEn: "Miner's Tunnel", scene: 'night', startSun: 175,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'potatomine', 'chomper', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'spikeweed', 'magnet'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'gravebuster', 'tallnut', 'magnet', 'spikeweed'], slots: 8,
    graves: [{ row: 0, col: 5 }, { row: 2, col: 3 }, { row: 4, col: 5 }], graveEvery: 24, maxGraves: 5,
    waves: waves([
      [18, { digger: 1, normal: 2, cone: 1 }], [19, { digger: 1, bucket: 1, pole: 1 }], [20, { digger: 2, cone: 2, normal: 2 }],
      [22, { digger: 2, bucket: 1, pole: 2, normal: 3 }, undefined, true],
    ]),
    hint: '矿工僵尸会从地下绕到最左边再往回啃。磁力菇能吸走矿镐，地刺能在他出土后持续伤害。',
    hintEn: 'Diggers tunnel behind you and eat from the left. Magnet-shroom steals the pickaxe; Spikeweed hurts them after they surface.',
  },
  {
    id: 16, name: '跳跳惊魂', nameEn: 'Pogo Panic', scene: 'night', startSun: 175,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'chomper', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed', 'squash'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'tallnut', 'magnet'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'magnet', 'cabbage', 'gravebuster'], slots: 9,
    graves: [{ row: 1, col: 4 }, { row: 3, col: 6 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { jack: 1, normal: 2 }], [19, { jack: 1, screen: 1, newspaper: 1 }], [20, { jack: 2, bucket: 1, cone: 2 }],
      [22, { jack: 2, screen: 1, bucket: 1, newspaper: 1, normal: 2 }, undefined, true],
    ]),
    hint: '高坚果能挡住跳跳僵尸；磁力菇吸走跳跳杆后，他就只能慢慢走了。',
    hintEn: 'Tall-nuts stop Pogo Zombies. Steal the pogo stick with Magnet-shroom and he has to walk.',
  },
  {
    id: 17, name: '冰车压境', nameEn: 'Ice Machine March', scene: 'night', startSun: 200, maxAlive: 22,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'potatomine', 'chomper', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed', 'spikerock', 'jalapeno'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'spikeweed', 'spikerock', 'jalapeno'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'tallnut', 'spikeweed', 'spikerock', 'gravebuster', 'jalapeno'], slots: 8,
    graves: [{ row: 2, col: 5 }, { row: 4, col: 3 }, { row: 0, col: 4 }], graveEvery: 22, maxGraves: 5,
    waves: waves([
      [19, { zomboni: 1, normal: 2, bucket: 1 }], [20, { zomboni: 1, pole: 2, cone: 2 }], [20, { zomboni: 1, newspaper: 2, bucket: 1 }],
      [23, { zomboni: 2, football: 2, cone: 3, normal: 3 }, undefined, true],
    ]),
    hint: '冰车会碾碎沿途植物，但地刺、地刺王能扎车，火爆辣椒可直接烧掉一整行。',
    hintEn: 'Zombonis crush plants, but Spikeweed and Spikerock damage the vehicle, and Jalapeno clears a lane.',
  },
  {
    id: 18, name: '气球夜航', nameEn: 'Night Balloons', scene: 'night', startSun: 175,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed', 'spikerock', 'jalapeno', 'cactus', 'blover'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'cactus', 'blover'],
    recommended: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'cactus', 'tallnut', 'gravebuster', 'blover'], slots: 8,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 4 }], graveEvery: 24, maxGraves: 5,
    waves: waves([
      [18, { balloon: 1, normal: 2, cone: 1 }], [19, { balloon: 1, screen: 1, newspaper: 1 }], [20, { balloon: 2, bucket: 1, pole: 2 }],
      [22, { balloon: 2, bucket: 1, newspaper: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '气球僵尸会飞过普通豌豆和割草机。仙人掌可击破气球，三叶草直接把全场气球吹走。',
    hintEn: 'Balloon Zombies float past peas and mowers. Cactus pops balloons; Blover blows them all away.',
  },
  {
    id: 19, name: '群尸乱舞', nameEn: 'Horde Mix', scene: 'night', startSun: 225, maxAlive: 24,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'potatomine', 'chomper', 'squash', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed', 'spikerock', 'jalapeno', 'cactus', 'blover'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'cactus'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'cactus', 'tallnut', 'jalapeno'], slots: 8,
    graves: [{ row: 0, col: 5 }, { row: 2, col: 4 }, { row: 4, col: 6 }], graveEvery: 23, maxGraves: 6,
    waves: waves([
      [18, { normal: 1, cone: 1 }],
      [19, { digger: 1, normal: 1 }],
      [20, { balloon: 1, normal: 1 }],
      [21, { jack: 1, newspaper: 1 }],
      [23, { zomboni: 1, screen: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 6, huge: 10 },
    hint: '这一关每种机制都会出现。按波次查看提示：对空、反地道、反车辆、反铁门都要有答案。',
    hintEn: 'Every mechanic shows up here. Make sure your deck answers air, tunnels, vehicles, and screen doors.',
  },
  {
    id: 20, name: '夜幕巨人', nameEn: 'Night Giant', scene: 'night', startSun: 300, maxAlive: 24,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'chomper', 'squash', 'kernel', 'cabbage', 'magnet', 'melon', 'spikeweed', 'spikerock', 'jalapeno', 'cactus', 'blover'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'tallnut', 'jalapeno', 'blover'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'tallnut', 'jalapeno', 'squash', 'blover'], slots: 9,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 3 }, { row: 4, col: 6 }], graveEvery: 23, maxGraves: 6,
    waves: waves([
      [18, { normal: 1, cone: 1 }],
      [19, { pole: 1, normal: 1 }],
      [19, { bucket: 1 }],
      [20, { screen: 1 }],
      [20, { digger: 1, normal: 1 }],
      [20, { jack: 1, newspaper: 1 }, true],
      [21, { gargantuar: 1, cone: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 5, huge: 9 },
    hint: '巨人僵尸一棒就能砸碎普通植物，半血还会把小鬼扔到后排。用高坚果拖住，再集中火爆辣椒和樱桃炸弹。',
    hintEn: 'Gargantuars smash plants in one hit and throw Imps at half health. Stall with Tall-nuts, then burn them down.',
  },

  // ───────────── 世界 3：泳池派对 ─────────────
  {
    id: 21, name: '泳池初体验', nameEn: 'Poolside Debut', scene: 'pool', startSun: 150,
    cards: ['sunflower', 'lilypad', 'peashooter', 'wallnut', 'cabbage', 'potatomine', 'cherrybomb', 'squash', 'cattail', 'melon'],
    forced: ['sunflower', 'lilypad', 'peashooter'], recommended: ['sunflower', 'lilypad', 'peashooter', 'cattail', 'cabbage', 'melon', 'wallnut', 'cherrybomb'], slots: 8,
    waves: waves([
      [18, { normal: 1 }, { ducky: 1 }],
      [20, { cone: 1, normal: 1 }, { ducky: 1 }],
      [22, { cone: 1, normal: 1 }, { ducky: 1 }],
      [22, { cone: 2, normal: 2 }, { ducky: 2 }, true, true],
    ]),
    budget: { normal: 5, huge: 9 },
    hint: '泳池有 6 行，中间两行是水路：必须先种睡莲，才能在水上种其他植物。',
    hintEn: 'The pool has 6 lanes; the middle two are water. Plant a Lily Pad before anything else on water.',
  },
  {
    id: 22, name: '水下来客', nameEn: 'Underwater Visitors', scene: 'pool', startSun: 225,
    cards: ['sunflower', 'lilypad', 'peashooter', 'wallnut', 'cabbage', 'potatomine', 'cherrybomb', 'squash', 'cattail', 'threepeater', 'tallnut', 'melon'],
    forced: ['sunflower', 'lilypad', 'cattail', 'peashooter'],
    recommended: ['sunflower', 'lilypad', 'cattail', 'peashooter', 'cabbage', 'melon', 'tallnut', 'cherrybomb'], slots: 8,
    waves: waves([
      [18, { normal: 1 }, { snorkel: 1 }],
      [19, { cone: 1 }, { ducky: 1 }],
      [20, { cone: 1, normal: 1 }, { ducky: 1 }],
      [21, { cone: 1, normal: 1 }, { snorkel: 1 }, true],
      [22, { cone: 1, normal: 2 }, { ducky: 2 }, true, true],
    ]),
    budget: { normal: 5, huge: 8 },
    hint: '香蒲必须种在睡莲上，可以发射追踪尖刺攻击任意一行的僵尸。潜水僵尸浮出啃食时才能被直接打到。',
    hintEn: 'Cattail must sit on a Lily Pad and fires homing spikes at any lane. Snorkel Zombies can only be hit directly while eating.',
  },
  {
    id: 23, name: '海豚骑士', nameEn: 'Dolphin Riders', scene: 'pool', startSun: 225,
    cards: ['sunflower', 'lilypad', 'peashooter', 'wallnut', 'cabbage', 'potatomine', 'cherrybomb', 'squash', 'cattail', 'threepeater', 'tallnut', 'snowpea'],
    forced: ['sunflower', 'lilypad', 'cattail', 'tallnut'],
    recommended: ['sunflower', 'peashooter', 'lilypad', 'cattail', 'tallnut', 'wallnut', 'cabbage', 'squash'], slots: 8,
    waves: waves([
      [18, { normal: 2, pole: 1 }, { dolphin: 1, ducky: 1 }], [19, { cone: 2, normal: 1 }, { dolphin: 1, snorkel: 1 }],
      [20, { pole: 1, cone: 2, bucket: 1 }, { dolphin: 2, ducky: 2 }], [22, { pole: 2, cone: 2, normal: 3 }, { dolphin: 2, snorkel: 2 }, true],
    ]),
    hint: '海豚骑士会跳过水路上第一株植物；高坚果种在睡莲上可以挡住他。',
    hintEn: 'Dolphin Riders leap the first water plant. A Tall-nut on a Lily Pad blocks them.',
  },
  {
    id: 24, name: '铁桶与铁门', nameEn: 'Buckets & Screens', scene: 'pool', startSun: 250, maxAlive: 22,
    cards: ['sunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'cattail', 'threepeater', 'melon', 'spikeweed', 'coffee', 'magnet', 'squash', 'cherrybomb', 'pumpkin'],
    forced: ['sunflower', 'lilypad', 'cattail', 'cabbage'],
    recommended: ['sunflower', 'peashooter', 'lilypad', 'cattail', 'tallnut', 'wallnut', 'cabbage', 'melon'], slots: 8,
    waves: waves([
      [18, { normal: 2, bucket: 1 }, { ducky: 2 }], [19, { screen: 1, newspaper: 2 }, { ducky: 2, snorkel: 1 }],
      [20, { screen: 1, bucket: 1, normal: 2 }, { snorkel: 2, ducky: 2 }], [21, { screen: 2, bucket: 2, newspaper: 1, pole: 2 }, { ducky: 2, snorkel: 2 }, true],
      [23, { screen: 2, bucket: 2, newspaper: 2, football: 1, cone: 2, normal: 3 }, { ducky: 3, snorkel: 2 }, true, true],
    ]),
    hint: '白天泳池里的蘑菇会睡觉；想用磁力菇吸铁门，需要再用咖啡豆唤醒它。',
    hintEn: 'Mushrooms sleep during the day, even at the pool. Use Coffee Bean to wake Magnet-shroom.',
  },
  {
    id: 25, name: '南瓜防护', nameEn: 'Pumpkin Shells', scene: 'pool', startSun: 250, maxAlive: 22,
    cards: ['sunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'melon', 'cattail', 'threepeater', 'spikeweed', 'spikerock', 'pumpkin', 'squash', 'cherrybomb', 'coffee', 'magnet'],
    forced: ['sunflower', 'lilypad', 'cattail', 'pumpkin', 'spikeweed', 'tallnut'],
    recommended: ['sunflower', 'peashooter', 'lilypad', 'cattail', 'tallnut', 'pumpkin', 'spikeweed', 'melon'], slots: 8,
    waves: waves([
      [18, { normal: 1, cone: 1 }, { ducky: 1 }],
      [20, { digger: 1 }, { ducky: 1 }],
      [20, { jack: 1, normal: 1 }, { ducky: 1 }],
      [22, { jack: 1, bucket: 1, normal: 1 }, { ducky: 1 }, true],
      [24, { bucket: 1, digger: 1, normal: 2 }, { ducky: 2 }, true, true],
    ]),
    budget: { normal: 6, huge: 9 },
    hint: '南瓜头可以套在已有植物外面，连同睡莲上的植物也能保护。',
    hintEn: 'Pumpkin wraps around an existing plant, including plants on Lily Pads.',
  },
  {
    id: 26, name: '冰车与气球', nameEn: 'Ice & Balloons', scene: 'pool', startSun: 275, maxAlive: 23,
    cards: ['sunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'melon', 'cattail', 'threepeater', 'spikeweed', 'spikerock', 'pumpkin', 'squash', 'cherrybomb', 'cactus', 'blover', 'jalapeno', 'coffee', 'magnet', 'iceberg'],
    forced: ['sunflower', 'lilypad', 'cattail', 'cactus', 'spikeweed', 'blover', 'jalapeno'],
    recommended: ['sunflower', 'lilypad', 'cattail', 'cactus', 'tallnut', 'spikeweed', 'blover', 'jalapeno'], slots: 8,
    waves: waves([
      [18, { normal: 2, balloon: 1 }, { ducky: 2 }], [19, { zomboni: 1, bucket: 1 }, { snorkel: 1, ducky: 2 }],
      [20, { balloon: 1, zomboni: 1, newspaper: 2 }, { dolphin: 1, ducky: 2 }],
      [21, { balloon: 2, screen: 1, bucket: 1, cone: 2 }, { dolphin: 1, snorkel: 1 }, true],
      [23, { zomboni: 2, balloon: 2, football: 2, bucket: 1, normal: 4 }, { ducky: 3, snorkel: 2, dolphin: 1 }, true, true],
    ]),
    hint: '三叶草可以把全场气球僵尸直接吹走；气球也可以被香蒲或仙人掌击破。',
    hintEn: 'Blover blows away every Balloon Zombie. Cattail or Cactus can pop balloons too.',
  },
  {
    id: 27, name: '橄榄球泳将', nameEn: 'Football Squad', scene: 'pool', startSun: 275, maxAlive: 24,
    cards: ['sunflower', 'twinsunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'melon', 'cattail', 'threepeater', 'pumpkin', 'squash', 'cherrybomb', 'spikeweed', 'spikerock', 'cactus', 'blover', 'jalapeno', 'coffee', 'magnet'],
    forced: ['sunflower', 'lilypad', 'cattail', 'tallnut', 'melon', 'twinsunflower'],
    recommended: ['sunflower', 'twinsunflower', 'lilypad', 'peashooter', 'cattail', 'melon', 'tallnut', 'jalapeno'], slots: 8,
    waves: waves([
      [18, { normal: 2, cone: 1 }, { ducky: 2 }],
      [20, { cone: 2, normal: 1 }, { ducky: 2 }],
      [21, { screen: 1, bucket: 1 }, { snorkel: 1, ducky: 1 }],
      [22, { normal: 2, cone: 1 }, { dolphin: 1, ducky: 2 }, true],
      [24, { football: 1, bucket: 1, normal: 2 }, { ducky: 2 }, true, true],
    ]),
    budget: { normal: 6, huge: 9 },
  },
  {
    id: 28, name: '巨人登场', nameEn: 'Enter the Gargantuar', scene: 'pool', startSun: 300, maxAlive: 24,
    cards: ['sunflower', 'twinsunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'melon', 'wintermelon', 'cattail', 'threepeater', 'pumpkin', 'squash', 'cherrybomb', 'spikeweed', 'spikerock', 'jalapeno', 'coffee', 'magnet', 'gatling', 'corncannon', 'blover'],
    forced: ['sunflower', 'twinsunflower', 'lilypad', 'cattail', 'tallnut', 'corncannon', 'jalapeno'],
    recommended: ['sunflower', 'twinsunflower', 'lilypad', 'cattail', 'tallnut', 'corncannon', 'pumpkin', 'jalapeno'], slots: 8,
    waves: waves([
      [18, { normal: 2, bucket: 1 }, { ducky: 2 }], [19, { gargantuar: 1, cone: 2 }, { snorkel: 1, ducky: 1 }],
      [19, { screen: 1, newspaper: 2 }, { dolphin: 1, snorkel: 1 }], [20, { gargantuar: 1, football: 1, normal: 2 }, { ducky: 2, snorkel: 1 }],
      [21, { screen: 1, bucket: 2, cone: 2, digger: 1 }, { dolphin: 1, snorkel: 2 }, true],
      [23, { gargantuar: 2, bucket: 2, screen: 1, football: 1, normal: 3 }, { ducky: 3, snorkel: 2, dolphin: 1 }, true, true],
    ]),
    hint: '玉米加农炮需要 20 秒装填。装填完成后点击炮身，再点击目标格；目标必须离炮身至少 3 格远。',
    hintEn: 'Cob Cannon reloads for 20s. When loaded, click the cannon then a target tile at least 3 tiles away.',
  },
  {
    id: 29, name: '泳池大混战', nameEn: 'Pool Melee', scene: 'pool', startSun: 300, maxAlive: 25,
    cards: ['sunflower', 'twinsunflower', 'lilypad', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'cabbage', 'kernel', 'melon', 'wintermelon', 'cattail', 'threepeater', 'pumpkin', 'squash', 'cherrybomb', 'spikeweed', 'spikerock', 'jalapeno', 'cactus', 'blover', 'gatling', 'corncannon', 'coffee', 'magnet'],
    forced: ['sunflower', 'lilypad', 'cattail', 'tallnut', 'pumpkin', 'corncannon', 'spikeweed', 'blover'],
    recommended: ['sunflower', 'lilypad', 'cattail', 'tallnut', 'pumpkin', 'corncannon', 'spikeweed', 'blover'], slots: 8,
    waves: waves([
      [18, { screen: 1, bucket: 1, digger: 1, normal: 1 }, { ducky: 2 }], [19, { jack: 1, balloon: 1, zomboni: 1, cone: 2 }, { snorkel: 1, ducky: 1 }],
      [19, { screen: 1, newspaper: 2, balloon: 1, football: 1 }, { dolphin: 1, snorkel: 2 }],
      [20, { zomboni: 1, jack: 2, digger: 1, bucket: 2, normal: 2 }, { ducky: 2, dolphin: 1 }],
      [21, { gargantuar: 1, screen: 1, football: 1, balloon: 1, cone: 2 }, { snorkel: 2, ducky: 2 }, true],
      [23, { gargantuar: 2, zomboni: 1, football: 2, bucket: 2, screen: 1, digger: 1, jack: 1, balloon: 2, normal: 3 }, { dolphin: 2, snorkel: 2, ducky: 4 }, true, true],
    ]),
    hint: '如果输出不够，可以把向日葵替换成双子向日葵，再补机枪射手或冰西瓜。',
    hintEn: 'If damage is lacking, swap in Twin Sunflowers, Gatling Peas, or Winter Melons.',
  },
  {
    id: 30, name: '泳池守卫战', nameEn: 'Pool Showdown', scene: 'pool', startSun: 325, maxAlive: 26, skySunFirst: 4,
    cards: POOL_POOL,
    forced: ['sunflower', 'lilypad', 'cattail', 'tallnut', 'corncannon', 'spikeweed', 'blover', 'jalapeno'],
    recommended: ['sunflower', 'lilypad', 'cattail', 'tallnut', 'corncannon', 'spikeweed', 'blover', 'jalapeno'], slots: 8,
    waves: waves([
      [18, { normal: 2, cone: 2 }, { ducky: 2 }], [19, { bucket: 2, newspaper: 1 }, { snorkel: 1, ducky: 1 }],
      [19, { football: 1, screen: 1, cone: 2 }, { dolphin: 1, ducky: 2 }], [20, { zomboni: 1, digger: 1, bucket: 1, normal: 2 }, { snorkel: 2, ducky: 1 }],
      [20, { gargantuar: 1, football: 1, jack: 1, normal: 2 }, { dolphin: 1, ducky: 2 }, true],
      [20, { screen: 1, football: 1, balloon: 2, bucket: 2 }, { snorkel: 2, dolphin: 1 }],
      [22, { gargantuar: 2, zomboni: 2, football: 2, bucket: 2, digger: 2, balloon: 1, cone: 3, normal: 4 }, { snorkel: 2, ducky: 4, dolphin: 1 }, true, true],
      [24, { gargantuar: 2, football: 2, screen: 2, bucket: 2, jack: 2, digger: 1, balloon: 2, newspaper: 2, normal: 4 }, { snorkel: 2, ducky: 4, dolphin: 2 }, true, true],
    ]),
    hint: '最终关：先稳住阳光经济，再补冰西瓜、玉米加农炮、忧郁菇（需咖啡豆）与南瓜头。',
    hintEn: 'Finale: build economy first, then Winter Melons, Cob Cannons, Gloom-shrooms (with Coffee Bean), and Pumpkins.',
  },

  // ───────────── 世界 4：迷雾码头 ─────────────
  {
    id: 31, name: '迷雾初现', nameEn: 'First Fog', scene: 'fog', startSun: 225,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'wallnut', 'gravebuster', 'cabbage', 'plantern', 'spikeweed', 'tallnut', 'magnet', 'melon', 'repeater', 'squash'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'plantern'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'plantern', 'tallnut', 'squash'], slots: 8,
    graves: [{ row: 0, col: 5 }, { row: 2, col: 6 }, { row: 4, col: 4 }], graveEvery: 22, maxGraves: 5,
    waves: waves([
      [18, { normal: 2, cone: 1 }], [19, { cone: 2, pole: 1 }], [19, { bucket: 1, normal: 2 }], [21, { cone: 2, pole: 1, normal: 3 }, undefined, true],
    ]),
    hint: '浓雾遮住了右侧战场，但雾里的僵尸仍然在正常移动和啃食。种灯笼草可以照亮周围，三叶草可暂时驱散全场浓雾。',
    hintEn: 'Fog hides the right side of the lane, but zombies inside still move and eat. Planterns light the area; Blover clears fog briefly.',
  },
  {
    id: 32, name: '雾中气球', nameEn: 'Balloons in Fog', scene: 'fog', startSun: 250,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'gravebuster', 'cabbage', 'plantern', 'kernel', 'cactus', 'blover', 'tallnut', 'repeater', 'magnet', 'melon', 'squash'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'cactus', 'blover'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'cactus', 'blover', 'squash'], slots: 8,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 4 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { normal: 2, balloon: 1 }], [19, { cone: 2, bucket: 1 }], [20, { balloon: 2, newspaper: 1, normal: 1 }],
      [21, { balloon: 2, bucket: 1, cone: 2, normal: 1 }, undefined, true],
      [23, { balloon: 2, football: 1, bucket: 2, screen: 1, normal: 3 }, undefined, true, true],
    ]),
  },
  {
    id: 33, name: '地道与跳杆', nameEn: 'Tunnels & Pogos', scene: 'fog', startSun: 250, maxAlive: 22,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'cabbage', 'plantern', 'spikeweed', 'magnet', 'kernel', 'repeater', 'pumpkin', 'jalapeno', 'melon', 'squash'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'spikeweed', 'tallnut'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'spikeweed', 'tallnut', 'squash'], slots: 8,
    graves: [{ row: 0, col: 4 }, { row: 2, col: 5 }, { row: 4, col: 6 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { digger: 1, normal: 2 }], [19, { jack: 1, cone: 2 }], [20, { digger: 2, newspaper: 1, normal: 1 }],
      [21, { jack: 1, bucket: 2, digger: 1, normal: 2 }], [23, { jack: 2, digger: 2, bucket: 2, newspaper: 2, cone: 2, normal: 3 }, undefined, true, true],
    ]),
  },
  {
    id: 34, name: '雾里铁门', nameEn: 'Screens in the Mist', scene: 'fog', startSun: 275, maxAlive: 23,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'cabbage', 'kernel', 'melon', 'magnet', 'plantern', 'spikeweed', 'squash', 'jalapeno', 'repeater', 'twinsunflower'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'plantern', 'cabbage', 'melon'],
    recommended: ['sunflower', 'sunshroom', 'gravebuster', 'plantern', 'cabbage', 'melon', 'tallnut', 'squash'], slots: 8,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 3 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { screen: 1, newspaper: 1, normal: 1 }], [19, { screen: 1, bucket: 2 }], [20, { newspaper: 2, cone: 2, bucket: 1 }],
      [21, { screen: 2, bucket: 1, newspaper: 2, normal: 2 }], [23, { screen: 2, bucket: 2, newspaper: 2, football: 1, cone: 2, normal: 2 }, undefined, true, true],
    ]),
  },
  {
    id: 35, name: '雾夜冲锋', nameEn: 'Foggy Rush', scene: 'fog', startSun: 275, maxAlive: 23,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'cabbage', 'kernel', 'melon', 'magnet', 'plantern', 'spikeweed', 'spikerock', 'squash', 'jalapeno', 'repeater', 'pumpkin'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'tallnut', 'jalapeno'],
    recommended: ['sunflower', 'sunshroom', 'gravebuster', 'plantern', 'tallnut', 'peashooter', 'wallnut', 'jalapeno'], slots: 8,
    graves: [{ row: 0, col: 6 }, { row: 2, col: 4 }, { row: 4, col: 5 }], graveEvery: 22, maxGraves: 5,
    waves: waves([
      [18, { normal: 2, pole: 1 }],
      [19, { cone: 2 }],
      [20, { zomboni: 1 }],
      [20, { football: 1 }],
      [22, { zomboni: 1, football: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 6, huge: 10 },
  },
  {
    id: 36, name: '冰车矿工', nameEn: 'Ice & Miners', scene: 'fog', startSun: 275, maxAlive: 23,
    cards: ['sunflower', 'sunshroom', 'peashooter', 'snowpea', 'wallnut', 'tallnut', 'gravebuster', 'cabbage', 'kernel', 'melon', 'magnet', 'plantern', 'spikeweed', 'spikerock', 'squash', 'jalapeno', 'repeater', 'pumpkin', 'twinsunflower'],
    forced: ['sunflower', 'sunshroom', 'plantern', 'spikeweed', 'jalapeno'],
    recommended: ['sunflower', 'sunshroom', 'plantern', 'cabbage', 'melon', 'spikeweed', 'jalapeno', 'tallnut', 'squash'], slots: 9,
    graves: [{ row: 1, col: 4 }, { row: 3, col: 5 }], graveEvery: 23, maxGraves: 5,
    waves: waves([
      [18, { zomboni: 1, digger: 1, normal: 1 }], [19, { digger: 2, bucket: 1 }], [20, { zomboni: 1, screen: 1, newspaper: 1 }],
      [21, { zomboni: 2, digger: 1, bucket: 2, cone: 2 }],
      [23, { zomboni: 2, digger: 2, screen: 2, bucket: 2, football: 1, normal: 3 }, undefined, true, true],
    ]),
  },
  {
    id: 37, name: '巨人与飞贼', nameEn: 'Giant & Bungee', scene: 'fog', startSun: 300, maxAlive: 24,
    cards: ['sunflower', 'sunshroom', 'twinsunflower', 'peashooter', 'repeater', 'gatling', 'wallnut', 'tallnut', 'pumpkin', 'gravebuster', 'cabbage', 'kernel', 'melon', 'wintermelon', 'magnet', 'plantern', 'spikeweed', 'spikerock', 'squash', 'cherrybomb', 'jalapeno', 'gloom', 'cactus', 'blover', 'chomper'],
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'tallnut', 'gloom'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'tallnut', 'gloom', 'squash'], slots: 8,
    graves: [{ row: 0, col: 4 }, { row: 2, col: 5 }, { row: 4, col: 4 }], graveEvery: 22, maxGraves: 5,
    waves: waves([
      [18, { normal: 2, bungee: 1, cone: 1 }], [19, { gargantuar: 1, newspaper: 2 }], [20, { bungee: 1, bucket: 1, newspaper: 1, normal: 1 }],
      [21, { gargantuar: 1, bucket: 1, newspaper: 2 }], [21, { bungee: 2, football: 1, bucket: 1, normal: 2 }, undefined, true],
      [24, { gargantuar: 2, bungee: 2, bucket: 2, newspaper: 2, cone: 3, normal: 3 }, undefined, true, true],
    ]),
    hint: '飞贼僵尸会优先偷走玉米加农炮、冰西瓜等高价值植物。忧郁菇的近身孢子能快速击落它，南瓜头可以保护关键植物。',
    hintEn: 'Bungee Zombies target high-value plants first. Gloom-shroom spores shoot them down fast; Pumpkins protect key plants.',
  },
  {
    id: 38, name: '雾中乱流', nameEn: 'Foggy Crosscurrent', scene: 'fog', startSun: 300, maxAlive: 24,
    cards: FOG_POOL,
    forced: ['sunflower', 'sunshroom', 'cactus', 'blover'],
    recommended: ['sunflower', 'sunshroom', 'cactus', 'blover', 'cabbage', 'melon', 'spikeweed', 'tallnut', 'squash'], slots: 9,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 4 }, { row: 0, col: 3 }], graveEvery: 23, maxGraves: 6,
    waves: waves([
      [18, { normal: 1, cone: 1 }],
      [19, { jack: 1, normal: 1 }],
      [20, { zomboni: 1 }],
      [21, { bucket: 1, normal: 1 }],
      [23, { gargantuar: 1, balloon: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 6, huge: 12 },
  },
  {
    id: 39, name: '迷雾群像', nameEn: 'Fog Ensemble', scene: 'fog', startSun: 300, maxAlive: 25,
    cards: FOG_POOL,
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'cactus', 'tallnut'],
    recommended: ['sunflower', 'sunshroom', 'cabbage', 'melon', 'gravebuster', 'cactus', 'tallnut', 'squash'], slots: 8,
    graves: [{ row: 0, col: 5 }, { row: 2, col: 4 }, { row: 4, col: 6 }], graveEvery: 22, maxGraves: 6,
    waves: waves([
      [18, { cone: 1 }],
      [19, { cone: 1, normal: 2 }],
      [20, { football: 1 }],
      [21, { zomboni: 1 }],
      [21, { digger: 1, balloon: 1, normal: 1 }, true],
      [23, { football: 1, bucket: 1, cone: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 6, huge: 12 },
  },
  {
    id: 40, name: '迷雾守卫战', nameEn: 'Fog Showdown', scene: 'fog', startSun: 325, maxAlive: 26, skySunFirst: 4,
    cards: FOG_POOL,
    forced: ['sunflower', 'sunshroom', 'gravebuster', 'plantern', 'tallnut', 'jalapeno', 'blover', 'gloom'],
    recommended: ['sunflower', 'sunshroom', 'gravebuster', 'plantern', 'tallnut', 'gloom', 'jalapeno', 'blover'], slots: 8,
    graves: [{ row: 1, col: 5 }, { row: 3, col: 4 }, { row: 4, col: 6 }], graveEvery: 22, maxGraves: 6,
    waves: waves([
      [18, { normal: 1, cone: 1 }],
      [19, { zomboni: 1 }],
      [20, { balloon: 1, digger: 1 }],
      [20, { football: 1, normal: 1 }],
      [20, { bucket: 1, digger: 1 }],
      [21, { gargantuar: 1 }, true],
      [24, { gargantuar: 1, football: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 9, huge: 18 },
    hint: '最终关的浓雾不会让僵尸消失。让忧郁菇守在后方，高坚果顶在前排，三叶草留给气球成群的波次。',
    hintEn: 'Fog never removes zombies. Keep Gloom-shrooms in the back, Tall-nuts in front, and save Blover for balloon waves.',
  },

  // ───────────── 世界 5：屋顶决战 ─────────────
  {
    id: 41, name: '屋顶初战', nameEn: 'Rooftop Debut', scene: 'roof', startSun: 250,
    cards: ['sunflower', 'flowerpot', 'cabbage', 'kernel', 'wallnut', 'squash', 'cherrybomb', 'potatomine', 'melon', 'tallnut'],
    forced: ['sunflower', 'flowerpot', 'cabbage'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'melon', 'wallnut', 'squash', 'cherrybomb', 'tallnut'], slots: 8,
    waves: waves([
      [18, { normal: 2, cone: 1 }], [19, { cone: 2, pole: 1 }], [19, { bucket: 1, newspaper: 1, pole: 1 }],
      [21, { bucket: 1, cone: 2, pole: 1, normal: 2 }, undefined, true],
    ]),
    hint: '屋顶上每株植物都必须先种在花盆里。左侧斜坡会让直线子弹的射程大幅缩短，抛物投手和忧郁菇更稳定。',
    hintEn: 'Every rooftop plant needs a Flower Pot first. The left slope cuts straight-shot range, so lobbers shine here.',
  },
  {
    id: 42, name: '玉米加农炮', nameEn: 'Cob Cannon', scene: 'roof', startSun: 300,
    cards: ['sunflower', 'flowerpot', 'cabbage', 'kernel', 'wallnut', 'squash', 'cherrybomb', 'corncannon', 'tallnut', 'melon', 'magnet', 'coffee'],
    forced: ['sunflower', 'flowerpot', 'corncannon', 'cabbage'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'corncannon', 'melon', 'tallnut', 'squash', 'cherrybomb'], slots: 8,
    waves: waves([
      [18, { bucket: 1, normal: 2 }], [19, { screen: 1, bucket: 1 }], [19, { newspaper: 2, screen: 1 }],
      [20, { bucket: 2, screen: 1, pole: 1 }], [22, { screen: 2, bucket: 2, newspaper: 2, cone: 2 }, undefined, true],
    ]),
    hint: '玉米加农炮装填完成后，先点炮身再点落点。3×3 爆炸可以一次清掉铁桶和铁门。',
    hintEn: 'When the Cob Cannon is loaded, click it, then click a target tile. Its 3x3 blast clears Bucketheads and Screen Doors.',
  },
  {
    id: 43, name: '西瓜风暴', nameEn: 'Melon Storm', scene: 'roof', startSun: 325, maxAlive: 22,
    cards: ['sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'wintermelon', 'wallnut', 'tallnut', 'squash', 'cherrybomb', 'jalapeno', 'corncannon', 'magnet', 'coffee'],
    forced: ['sunflower', 'flowerpot', 'tallnut', 'corncannon', 'melon'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'melon', 'tallnut', 'corncannon', 'squash', 'cherrybomb'], slots: 8,
    waves: waves([
      [18, { football: 1, newspaper: 1, cone: 1 }], [19, { newspaper: 2, pole: 1 }], [20, { football: 2, bucket: 1 }],
      [20, { screen: 1, football: 1, newspaper: 2 }], [22, { football: 2, newspaper: 2, bucket: 2, screen: 1, cone: 2 }, undefined, true],
    ]),
  },
  {
    id: 44, name: '梯子与跳杆', nameEn: 'Ladders & Pogos', scene: 'roof', startSun: 325, maxAlive: 22,
    cards: ['sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'tallnut', 'wallnut', 'squash', 'cherrybomb', 'corncannon', 'jalapeno', 'pumpkin', 'magnet', 'coffee'],
    forced: ['sunflower', 'flowerpot', 'coffee', 'magnet', 'tallnut'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'melon', 'tallnut', 'corncannon', 'magnet', 'coffee'], slots: 8,
    waves: waves([
      [18, { ladder: 1, normal: 2, cone: 1 }], [19, { jack: 1, ladder: 1, bucket: 1 }], [20, { ladder: 2, screen: 1, newspaper: 1 }],
      [20, { jack: 2, ladder: 1, football: 1 }],
      [22, { ladder: 2, jack: 2, football: 2, bucket: 2, screen: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '梯子僵尸会把梯子搭在防线上，后续僵尸就能翻越。磁力菇能吸走梯子和跳跳杆，但白天的蘑菇要先种咖啡豆唤醒。',
    hintEn: 'Ladder Zombies leave ladders that let later zombies climb. Magnet-shroom removes ladders and pogo sticks, but needs Coffee Bean by day.',
  },
  {
    id: 45, name: '屋顶冰车', nameEn: 'Rooftop Ice', scene: 'roof', startSun: 325, maxAlive: 23,
    cards: ['sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'tallnut', 'squash', 'cherrybomb', 'jalapeno', 'corncannon', 'magnet', 'coffee', 'spikeweed', 'spikerock', 'pumpkin', 'blover', 'gloom'],
    forced: ['sunflower', 'flowerpot', 'spikeweed', 'spikerock', 'jalapeno', 'corncannon'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'spikeweed', 'spikerock', 'corncannon', 'jalapeno', 'melon'], slots: 8,
    waves: waves([
      [18, { zomboni: 1, normal: 2, cone: 1 }], [19, { digger: 1, bucket: 1, normal: 1 }], [20, { zomboni: 1, screen: 1 }],
      [21, { football: 1, digger: 1, cone: 1 }],
      [23, { zomboni: 1, digger: 1, football: 1, bucket: 1, normal: 2 }, undefined, true, true],
    ]),
    budget: { normal: 7, huge: 11 },
    hint: '屋顶种地刺也要先放花盆。矿工从最左侧出土，把地刺种在第 0 列可以第一时间扎到他；冰车会碾碎花盆与地刺。',
    hintEn: 'Spikeweed also needs a Flower Pot on the roof. Diggers surface on the far left: spikes in column 0 greet them. Zombonis crush pots and spikes.',
  },
  {
    id: 46, name: '屋顶气球', nameEn: 'Rooftop Balloons', scene: 'roof', startSun: 325, maxAlive: 23,
    cards: ['sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'tallnut', 'squash', 'cherrybomb', 'jalapeno', 'corncannon', 'magnet', 'coffee', 'cactus', 'blover', 'pumpkin', 'gloom'],
    forced: ['sunflower', 'flowerpot', 'blover', 'cactus', 'corncannon'],
    recommended: ['sunflower', 'flowerpot', 'blover', 'cactus', 'tallnut', 'corncannon', 'melon', 'cabbage'], slots: 8,
    waves: waves([
      [18, { balloon: 1, normal: 2, cone: 1 }], [19, { balloon: 2, cone: 2 }], [20, { bucket: 1, balloon: 1, newspaper: 1 }],
      [20, { balloon: 2, screen: 1, bucket: 1 }],
      [22, { balloon: 3, football: 1, screen: 1, bucket: 2, newspaper: 2, cone: 2, normal: 2 }, undefined, true],
    ]),
    hint: '三叶草和仙人掌在屋顶也都要种在花盆里。看到气球成群时，提前在空花盆上准备好三叶草。',
    hintEn: 'Blover and Cactus also need Flower Pots on the roof. Keep an empty pot ready for Blover when balloons swarm.',
  },
  {
    id: 47, name: '屋顶巨人', nameEn: 'Rooftop Giant', scene: 'roof', startSun: 350, maxAlive: 24,
    cards: ['sunflower', 'twinsunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'wintermelon', 'tallnut', 'wallnut', 'pumpkin', 'squash', 'cherrybomb', 'jalapeno', 'corncannon', 'magnet', 'coffee', 'gloom', 'blover'],
    forced: ['sunflower', 'flowerpot', 'coffee', 'gloom', 'tallnut', 'corncannon'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'coffee', 'gloom', 'tallnut', 'corncannon', 'jalapeno'], slots: 8,
    waves: waves([
      [18, { gargantuar: 1, normal: 2, cone: 1 }], [19, { bungee: 1, newspaper: 2 }], [20, { gargantuar: 1, bucket: 1, screen: 1 }],
      [20, { bungee: 1, football: 1, bucket: 1, normal: 2 }], [21, { gargantuar: 1, bungee: 2, newspaper: 2, cone: 2 }, undefined, true],
      [23, { gargantuar: 2, bungee: 2, football: 2, bucket: 2, newspaper: 2, normal: 3 }, undefined, true, true],
    ]),
    hint: '白天的忧郁菇会睡觉：先种花盆 → 种忧郁菇 → 再对它使用咖啡豆。忧郁菇能同时清理飞贼和靠近的巨人。',
    hintEn: 'Gloom-shroom sleeps by day: Flower Pot, then Gloom-shroom, then Coffee Bean on it. Its spores shred Bungees and nearby giants.',
  },
  {
    id: 48, name: '屋顶大混战', nameEn: 'Rooftop Melee', scene: 'roof', startSun: 350, maxAlive: 25,
    cards: ROOF_POOL,
    forced: ['sunflower', 'flowerpot', 'wintermelon', 'tallnut', 'corncannon', 'blover'],
    recommended: ['sunflower', 'flowerpot', 'wintermelon', 'tallnut', 'corncannon', 'squash', 'blover', 'cabbage'], slots: 8,
    waves: waves([
      [18, { screen: 1, newspaper: 1, normal: 2 }], [19, { jack: 1, ladder: 1, bucket: 1 }], [20, { zomboni: 1, balloon: 1, digger: 1, cone: 1 }],
      [20, { screen: 2, football: 1, newspaper: 2, jack: 1 }], [21, { zomboni: 1, balloon: 2, ladder: 2, digger: 1, bucket: 2 }, undefined, true],
      [23, { zomboni: 2, balloon: 2, ladder: 2, jack: 2, digger: 2, screen: 2, football: 2, bucket: 2, newspaper: 2, normal: 3 }, undefined, true, true],
    ]),
    hint: '这一关需要同时处理车辆、矿工、气球、梯子和跳跳僵尸：地刺守左路，三叶草留给气球，冰西瓜减速全场。',
    hintEn: 'Vehicles, diggers, balloons, ladders, and pogos all at once: spikes guard the left, Blover waits for balloons, Winter Melon slows everything.',
  },
  {
    id: 49, name: '屋顶双雄', nameEn: 'Giants & Bungees', scene: 'roof', startSun: 350, maxAlive: 25,
    cards: ROOF_POOL,
    forced: ['sunflower', 'flowerpot', 'tallnut', 'corncannon'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'corncannon', 'wintermelon', 'tallnut', 'blover', 'squash'], slots: 8,
    waves: waves([
      [18, { normal: 2, cone: 1 }],
      [19, { bucket: 1, newspaper: 1 }],
      [20, { football: 1, normal: 1 }],
      [20, { gargantuar: 1 }],
      [21, { bungee: 1, bucket: 1 }],
      [23, { gargantuar: 1, football: 1, normal: 1 }, true, true],
    ]),
    budget: { normal: 9, huge: 15 },
  },
  {
    id: 50, name: '屋顶终局', nameEn: 'Rooftop Finale', scene: 'roof', startSun: 400, maxAlive: 28, skySunFirst: 4,
    cards: ROOF_POOL,
    forced: ['sunflower', 'flowerpot', 'tallnut', 'corncannon'],
    recommended: ['sunflower', 'flowerpot', 'cabbage', 'corncannon', 'wintermelon', 'tallnut', 'blover', 'squash'], slots: 8,
    waves: waves([
      [18, { normal: 2, cone: 1 }],
      [19, { bucket: 1, normal: 2 }],
      [19, { football: 1, normal: 1 }],
      [20, { bucket: 2 }],
      [20, { screen: 1, bucket: 1 }],
      [20, { gargantuar: 1 }],
      [21, { football: 1, screen: 1 }, true, true],
      [23, { gargantuar: 1, football: 1, bucket: 1 }, true, true],
    ]),
    budget: { normal: 9, huge: 16 },
    hint: '屋顶终局：花盆、咖啡豆、忧郁菇、玉米加农炮、高坚果、三叶草、火爆辣椒和冰西瓜，缺一不可。',
    hintEn: 'Rooftop finale: Flower Pots, Coffee Bean, Gloom-shroom, Cob Cannon, Tall-nut, Blover, Jalapeno, and Winter Melon all matter.',
  },
];

/**
 * 波次节奏：原始 delay 先做整体拉伸，再叠加“世界追加等待”：
 * 后面的世界开局经济压力更大（花盆、墓碑、蘑菇等），因此每一波的间隔更长，给玩家发育时间。
 */
function buildWaves(scene: SceneType, specs: WaveSpec[], levelId = 1): WaveDef[] {
  const hasPool = SCENES[scene].waterRows.length > 0;
  const last = specs.length - 1;
  // 迷你游戏（id 901+）固定使用基础节奏，不叠加后期世界的额外等待
  const worldExtra = levelId > 900 ? 0 : Math.floor(Math.max(0, levelId - 1) / 10) * 2.2;
  return specs.map((ws, i) => {
    const spawns: SpawnGroup[] = [];
    for (const [type, count] of Object.entries(ws.land ?? {})) {
      if (count > 0) spawns.push({ type, count, row: hasPool ? 'land' : 'random' });
    }
    for (const [type, count] of Object.entries(ws.pool ?? {})) {
      if (count > 0) spawns.push({ type, count, row: 'pool' });
    }
    // 最后一波必定是“大波 + 旗帜”，保证每个关卡都有收尾高潮
    return { delay: Math.round((ws.delay + 3) * 1.12 + worldExtra), flag: ws.flag || i === last, huge: ws.huge || i === last, spawns };
  });
}

/** 首波只允许出现的基础僵尸（重装/机制僵尸从第二波开始登场，给玩家布置答案位的时间） */
export const FIRST_WAVE_BASIC: string[] = ['normal', 'flag', 'cone', 'pole', 'newspaper', 'ducky', 'snorkel'];

function buildLevel(spec: LevelSpec, tuning: BudgetTuning = DEFAULT_BUDGET_TUNING): LevelDef {
  const scene = SCENES[spec.scene];
  const w = buildWaves(spec.scene, spec.waves, spec.id);
  // 首波只出基础僵尸（若首波全是机制僵尸则保留原样，作为机制预告关）
  if (w.length > 0) {
    const basic = w[0].spawns.filter((g) => FIRST_WAVE_BASIC.includes(g.type));
    if (basic.length > 0) w[0].spawns = basic;
  }
  // 威胁预算归一化：保证每一波的强度落在随关卡序号增长的曲线上，避免出现无法应对的堆怪
  const rawCaps = spec.budget ?? waveBudgetCaps(spec.id > 900 ? 50 : spec.id, tuning);
  const factor = spec.budget ? 1 : (SCENE_BUDGET_FACTOR[spec.scene] ?? 1);
  const caps = { normal: Math.max(1, Math.round(rawCaps.normal * factor)), huge: Math.max(2, Math.round(rawCaps.huge * factor)) };
  const n = w.length;
  for (let i = 0; i < n; i++) {
    const wave = w[i];
    // 波次强度递增：普通波从 60% 上限线性升到 100%，大波用大波上限
    const ramp = 0.6 + 0.4 * (n <= 1 ? 1 : i / (n - 1));
    const cap = wave.huge ? caps.huge : Math.max(2, Math.round(caps.normal * ramp));
    trimWaveToBudget(wave.spawns, cap);
  }
  const intro = new Set<string>();
  for (const wave of w) for (const g of wave.spawns) if (g.count > 0) intro.add(g.type);
  const slots = spec.slots ?? Math.min(8, spec.cards.length);
  return {
    id: spec.id, key: `level-${String(spec.id).padStart(2, '0')}`, name: spec.name, nameEn: spec.nameEn,
    world: Math.ceil(spec.id / 10), scene: spec.scene,
    startSun: spec.startSun,
    skySunInterval: spec.skySunInterval ?? (scene.skySun ? SKY_SUN_INTERVAL[spec.scene] : 0),
    skySunFirst: spec.skySunFirst ?? 5,
    maxAlive: spec.maxAlive ?? 20,
    slots, cards: [...spec.cards], forced: [...spec.forced], recommended: [...spec.recommended], waves: w,
    graves: spec.graves ? spec.graves.map((g) => ({ ...g })) : [],
    graveEvery: spec.graveEvery ?? 0, maxGraves: spec.maxGraves ?? 0,
    tutorial: spec.tutorial, hint: spec.hint, hintEn: spec.hintEn, introZombies: [...intro],
  };
}

/** 按指定难度曲线生成全部冒险关卡（调参脚本与测试使用） */
export function buildLevels(tuning: BudgetTuning = DEFAULT_BUDGET_TUNING): LevelDef[] {
  return SPECS.map((spec) => buildLevel(spec, tuning));
}

export const LEVELS: LevelDef[] = buildLevels();
export const LEVEL_BY_ID: Record<number, LevelDef> = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
export const TOTAL_LEVELS = LEVELS.length;

/** 每种关键机制在可选卡组中的答案位（测试与关卡设计自检共用） */
export const MECHANISM_ANSWERS: Record<string, string[]> = {
  balloon: ['cactus', 'cattail', 'blover'],
  digger: ['spikeweed', 'spikerock', 'magnet', 'gloom', 'jalapeno', 'squash', 'cherrybomb'],
  zomboni: ['spikeweed', 'spikerock', 'jalapeno', 'squash', 'cherrybomb', 'corncannon', 'gloom'],
  gargantuar: ['jalapeno', 'cherrybomb', 'corncannon', 'squash', 'spikeweed', 'spikerock', 'gloom'],
  bungee: ['gloom', 'corncannon', 'jalapeno', 'cherrybomb', 'cactus', 'repeater', 'gatling', 'wintermelon', 'melon', 'cabbage', 'kernel'],
  ladder: ['magnet', 'tallnut', 'squash', 'corncannon', 'jalapeno', 'gloom'],
  jack: ['tallnut', 'magnet', 'gloom', 'squash', 'corncannon', 'jalapeno'],
  pole: ['tallnut', 'magnet', 'gloom', 'squash', 'kernel'],
  dolphin: ['tallnut', 'gloom', 'squash', 'kernel', 'spikeweed'],
  screen: ['cabbage', 'kernel', 'melon', 'wintermelon', 'magnet', 'gloom', 'corncannon', 'jalapeno', 'cherrybomb'],
  bucket: ['magnet', 'repeater', 'gatling', 'melon', 'wintermelon', 'snowpea', 'gloom', 'corncannon', 'jalapeno', 'cherrybomb', 'squash', 'spikeweed', 'spikerock', 'chomper'],
  newspaper: ['snowpea', 'repeater', 'gatling', 'kernel', 'squash', 'chomper', 'jalapeno', 'cherrybomb', 'gloom', 'corncannon'],
  snorkel: ['cattail', 'lilypad', 'wallnut', 'tallnut', 'melon', 'wintermelon', 'pumpkin', 'gloom', 'jalapeno', 'cherrybomb', 'squash'],
};

// ---------------------------------------------------------------------------
// 迷你游戏（规则配置化：同一个战斗引擎，仅关卡的卡组、波次、场景、阳光规则不同）
// ---------------------------------------------------------------------------

export const MINIGAMES: import('../engine/types').MiniGameDef[] = [
  {
    id: 'gardenRush', name: '花园速攻', nameEn: 'Garden Rush',
    desc: '禁用阳光生产植物，天降阳光更快，靠固定射手卡组顶住连续大波。',
    descEn: 'No sun producers. Faster sky sun and a fixed deck against back-to-back huge waves.',
    rule: '固定卡组 · 无生产植物 · 天降阳光 5 秒一次', ruleEn: 'Fixed deck · no producers · sky sun every 5s',
    level: buildLevel({
      id: 901, name: '迷你 · 花园速攻', nameEn: 'Mini · Garden Rush', scene: 'day', startSun: 300, skySunInterval: 5, skySunFirst: 3, maxAlive: 22,
      cards: ['peashooter', 'snowpea', 'repeater', 'cabbage', 'kernel', 'wallnut', 'tallnut', 'cherrybomb', 'squash'],
      forced: ['peashooter', 'snowpea', 'repeater', 'cabbage', 'kernel', 'wallnut', 'tallnut', 'cherrybomb'], recommended: ['peashooter', 'snowpea', 'repeater', 'cabbage', 'kernel', 'wallnut', 'tallnut', 'cherrybomb'], slots: 8,
      waves: waves([
        [14, { normal: 3, cone: 2 }], [16, { cone: 3, bucket: 1 }], [17, { bucket: 2, pole: 3 }], [18, { screen: 2, bucket: 2, newspaper: 2 }],
        [19, { football: 2, bucket: 2, screen: 2, cone: 3 }, undefined, true],
        [22, { football: 3, bucket: 3, screen: 2, newspaper: 2, pole: 3, normal: 4 }, undefined, true, true],
      ]),
      budget: { normal: 7, huge: 12 },
      hint: '本模式没有向日葵可用，天上会更快掉阳光。优先铺满射手，再用坚果和窝瓜拖住漏网之鱼。',
      hintEn: 'No Sunflowers here, but sky sun falls faster. Fill lanes with shooters, then stall with walls and Squash.',
    }),
  },
  {
    id: 'nightSiege', name: '迷雾围城', nameEn: 'Fog Siege',
    desc: '没有天降阳光的浓雾夜晚，墓碑不断冒出，只能用指定卡组守住 7 波。',
    descEn: 'A foggy night with no sky sun and rising graves. Hold seven waves with a fixed deck.',
    rule: '固定卡组 · 夜晚无天降阳光 · 墓碑不断生成', ruleEn: 'Fixed deck · no sky sun · graves keep spawning',
    level: buildLevel({
      id: 902, name: '迷你 · 迷雾围城', nameEn: 'Mini · Fog Siege', scene: 'fog', startSun: 300, maxAlive: 24,
      cards: ['sunflower', 'sunshroom', 'gravebuster', 'cabbage', 'kernel', 'melon', 'tallnut', 'plantern', 'spikeweed', 'cactus', 'blover', 'gloom', 'jalapeno'],
      forced: ['sunflower', 'sunshroom', 'gravebuster', 'cabbage', 'melon', 'tallnut', 'plantern', 'gloom'], recommended: ['sunflower', 'sunshroom', 'gravebuster', 'cabbage', 'melon', 'tallnut', 'plantern', 'gloom'], slots: 8,
      graves: [{ row: 0, col: 5 }, { row: 2, col: 4 }, { row: 4, col: 6 }], graveEvery: 18, maxGraves: 8,
      waves: waves([
        [16, { normal: 3, cone: 2 }], [18, { bucket: 2, newspaper: 2 }], [19, { balloon: 2, screen: 1, digger: 1 }],
        [20, { football: 2, jack: 2, bucket: 1 }], [20, { screen: 1, balloon: 2, zomboni: 1, newspaper: 2 }, undefined, true],
        [22, { gargantuar: 1, bungee: 1, football: 2, bucket: 2, digger: 1 }],
        [24, { gargantuar: 2, bungee: 2, balloon: 2, zomboni: 2, football: 2, bucket: 2, screen: 1, normal: 4 }, undefined, true, true],
      ]),
      budget: { normal: 7, huge: 12 },
      hint: '墓碑吞噬者不要省；忧郁菇守后排可同时处理飞贼和偷家僵尸。',
      hintEn: "Don't skip Grave Buster. Gloom-shroom in the back covers Bungees and stragglers.",
    }),
  },
  {
    id: 'roofBlitz', name: '屋顶保卫战', nameEn: 'Rooftop Blitz',
    desc: '只有指定屋顶卡组：花盆、投手、玉米加农炮与三叶草，迎战巨人和气球。',
    descEn: 'A fixed rooftop deck of Flower Pots, lobbers, Cob Cannon, and Blover against giants and balloons.',
    rule: '固定卡组 · 屋顶地形 · 需先放花盆', ruleEn: 'Fixed deck · roof terrain · Flower Pots required first',
    level: buildLevel({
      id: 903, name: '迷你 · 屋顶保卫战', nameEn: 'Mini · Rooftop Blitz', scene: 'roof', startSun: 300, skySunFirst: 4, maxAlive: 24,
      cards: ['sunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'corncannon', 'blover', 'jalapeno', 'tallnut', 'wintermelon'],
      forced: ['sunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'corncannon', 'blover', 'jalapeno'], recommended: ['sunflower', 'flowerpot', 'cabbage', 'kernel', 'melon', 'corncannon', 'blover', 'jalapeno'], slots: 8,
      waves: waves([
        [16, { normal: 3, cone: 2 }], [18, { bucket: 2, screen: 2 }], [19, { balloon: 2, football: 2, ladder: 1 }],
        [20, { gargantuar: 1, jack: 2, bucket: 2 }], [21, { gargantuar: 1, balloon: 2, bungee: 1, newspaper: 2 }, undefined, true],
        [24, { gargantuar: 2, balloon: 3, bungee: 2, zomboni: 1, football: 2, bucket: 2, screen: 1, normal: 4 }, undefined, true, true],
      ]),
      budget: { normal: 6, huge: 11 },
      hint: '三叶草只能种草盆上；气球多时再种，避免浪费冷却。',
      hintEn: 'Blover needs a Flower Pot. Plant it when several balloons are up to make the most of its cooldown.',
    }),
  },
  {
    id: 'poolParty', name: '泳池尸潮', nameEn: 'Pool Party',
    desc: '六行泳池的固定卡组防守，连续两波大尸潮，考验经济与玉米加农炮的落点。',
    descEn: 'Six-lane pool defense with a fixed deck and two huge waves. Economy and Cob Cannon aim are key.',
    rule: '固定卡组 · 6 行泳池 · 双大波', ruleEn: 'Fixed deck · 6-lane pool · double huge waves',
    level: buildLevel({
      id: 904, name: '迷你 · 泳池尸潮', nameEn: 'Mini · Pool Party', scene: 'pool', startSun: 300, skySunFirst: 4, maxAlive: 26,
      cards: ['sunflower', 'twinsunflower', 'lilypad', 'cattail', 'tallnut', 'melon', 'corncannon', 'jalapeno', 'blover', 'pumpkin'],
      forced: ['sunflower', 'twinsunflower', 'lilypad', 'cattail', 'tallnut', 'melon', 'corncannon', 'blover'], recommended: ['sunflower', 'twinsunflower', 'lilypad', 'cattail', 'tallnut', 'melon', 'corncannon', 'blover'], slots: 8,
      waves: waves([
        [16, { normal: 3, cone: 2 }, { ducky: 2 }], [18, { screen: 2, bucket: 2 }, { snorkel: 2 }], [19, { football: 2, dolphin: 2, balloon: 2 }, { ducky: 2 }],
        [20, { gargantuar: 1, digger: 1, jack: 2 }, { snorkel: 2, dolphin: 1 }],
        [22, { gargantuar: 2, zomboni: 2, football: 2, bucket: 2, balloon: 2, normal: 4 }, { ducky: 4, snorkel: 2, dolphin: 1 }, true, true],
        [24, { gargantuar: 2, football: 2, screen: 2, bucket: 2, jack: 2, digger: 1, balloon: 2, normal: 4 }, { ducky: 4, snorkel: 2, dolphin: 2 }, true, true],
      ]),
      budget: { normal: 7, huge: 12 },
      hint: '先铺经济，再让香蒲覆盖所有行；玉米加农炮手动选落点清理巨人。',
      hintEn: 'Build economy first, cover lanes with Cattails, and use Cob Cannon manually on giants.',
    }),
  },
];

// ---------------------------------------------------------------------------
// 解谜模式
// ---------------------------------------------------------------------------

export const VASEBREAKERS: import('../engine/types').VasebreakerDef[] = [
  {
    id: 'vase-day', name: '破罐者 · 前院', nameEn: 'Vasebreaker · Front Yard',
    desc: '打破陶罐，里面可能是植物也可能是僵尸。用罐中植物守住前院，别让僵尸进屋。',
    descEn: 'Smash vases to reveal plants or zombies. Defend the yard with what you find.',
    scene: 'day', seed: 20240501, startSun: 0, skySunInterval: 0, mowers: true,
    vases: [[0, 6], [0, 7], [1, 5], [1, 7], [2, 5], [2, 7], [3, 5], [3, 6], [4, 5], [4, 7]],
    contents: [
      { kind: 'plant', type: 'sunflower' }, { kind: 'plant', type: 'peashooter' }, { kind: 'plant', type: 'peashooter' },
      { kind: 'plant', type: 'snowpea' }, { kind: 'plant', type: 'repeater' }, { kind: 'plant', type: 'wallnut' },
      { kind: 'zombie', type: 'normal' }, { kind: 'zombie', type: 'normal' }, { kind: 'zombie', type: 'cone' },
      { kind: 'zombie', type: 'pole' },
    ],
  },
  {
    id: 'vase-night', name: '破罐者 · 夜袭', nameEn: 'Vasebreaker · Night Raid',
    desc: '更多陶罐、更强的僵尸。先砸哪一只，决定了你的植物能不能及时站好位置。',
    descEn: 'More vases and tougher zombies. The order you smash them decides everything.',
    scene: 'night', seed: 20240502, startSun: 0, skySunInterval: 0, mowers: true,
    vases: [[0, 5], [0, 6], [0, 7], [1, 5], [1, 6], [1, 7], [2, 5], [2, 6], [2, 7], [3, 5], [3, 6], [3, 7], [4, 5], [4, 6]],
    contents: [
      { kind: 'plant', type: 'sunflower' }, { kind: 'plant', type: 'sunflower' }, { kind: 'plant', type: 'peashooter' },
      { kind: 'plant', type: 'repeater' }, { kind: 'plant', type: 'snowpea' }, { kind: 'plant', type: 'cabbage' },
      { kind: 'plant', type: 'kernel' }, { kind: 'plant', type: 'wallnut' },
      { kind: 'zombie', type: 'cone' }, { kind: 'zombie', type: 'cone' }, { kind: 'zombie', type: 'normal' },
      { kind: 'zombie', type: 'newspaper' }, { kind: 'zombie', type: 'pole' }, { kind: 'zombie', type: 'screen' },
    ],
  },
];

export const IZOMBIES: import('../engine/types').IZombieDef[] = [
  {
    id: 'iz-day', name: '我是僵尸 · 前院', nameEn: 'I, Zombie · Front Yard',
    desc: '花掉有限的僵尸阳光，在右侧 3 列部署僵尸，吃光 5 行的脑子。注意：本作的预置植物会正常反击！',
    descEn: 'Spend limited zombie sun to deploy zombies in the rightmost 3 columns and eat all 5 brains. Note: pre-planted plants fight back in this variant!',
    scene: 'day', seed: 77, zombieSun: 325, brains: 5,
    plants: [
      { row: 0, col: 2, type: 'sunflower' }, { row: 0, col: 4, type: 'peashooter' },
      { row: 1, col: 3, type: 'wallnut' }, { row: 1, col: 5, type: 'repeater' },
      { row: 2, col: 2, type: 'peashooter' }, { row: 2, col: 4, type: 'sunflower' },
      { row: 3, col: 3, type: 'wallnut' }, { row: 3, col: 4, type: 'cabbage' },
      { row: 4, col: 2, type: 'sunflower' }, { row: 4, col: 3, type: 'snowpea' },
    ],
    zombies: [
      { type: 'normal', cost: 25, count: 6, cooldown: 1.2 },
      { type: 'cone', cost: 50, count: 3, cooldown: 2 },
      { type: 'pole', cost: 75, count: 2, cooldown: 2 },
      { type: 'bucket', cost: 100, count: 1, cooldown: 2.5 },
    ],
  },
  {
    id: 'iz-night', name: '我是僵尸 · 铁桶阵', nameEn: 'I, Zombie · Bucket Line',
    desc: '防线更厚、预算更紧。预置植物会反击：用撑杆跳越过第一株植物，用铁桶硬吃火力，把每一滴僵尸阳光花在刀刃上。',
    descEn: 'Tougher defenses and a tighter budget, and plants fight back. Vault with Pole Zombies, tank with Buckets, waste nothing.',
    scene: 'day', seed: 78, zombieSun: 450, brains: 5,
    plants: [
      { row: 0, col: 2, type: 'wallnut' }, { row: 0, col: 4, type: 'repeater' }, { row: 0, col: 5, type: 'sunflower' },
      { row: 1, col: 3, type: 'tallnut' }, { row: 1, col: 4, type: 'cabbage' },
      { row: 2, col: 2, type: 'wallnut' }, { row: 2, col: 3, type: 'peashooter' }, { row: 2, col: 5, type: 'peashooter' },
      { row: 3, col: 2, type: 'sunflower' }, { row: 3, col: 4, type: 'wallnut' }, { row: 3, col: 5, type: 'melon' },
      { row: 4, col: 3, type: 'repeater' }, { row: 4, col: 5, type: 'wallnut' },
    ],
    zombies: [
      { type: 'normal', cost: 25, count: 6, cooldown: 1.2 },
      { type: 'cone', cost: 50, count: 3, cooldown: 2 },
      { type: 'pole', cost: 75, count: 3, cooldown: 2 },
      { type: 'bucket', cost: 100, count: 2, cooldown: 2.5 },
      { type: 'football', cost: 150, count: 1, cooldown: 3 },
    ],
  },
];

/** 配置自检用：返回某关实际使用的波次预算上限（含场景系数与显式覆盖） */
export function effectiveWaveCaps(levelId: number): { normal: number; huge: number } {
  const spec = SPECS.find((s) => s.id === levelId);
  const raw = spec?.budget ?? waveBudgetCaps(spec && spec.id > 900 ? 50 : levelId);
  const factor = spec?.budget ? 1 : spec ? (SCENE_BUDGET_FACTOR[spec.scene] ?? 1) : 1;
  return { normal: Math.max(1, Math.round(raw.normal * factor)), huge: Math.max(2, Math.round(raw.huge * factor)) };
}

export const MINIGAME_BY_ID = Object.fromEntries(MINIGAMES.map((m) => [m.id, m]));
export const VASEBREAKER_BY_ID = Object.fromEntries(VASEBREAKERS.map((m) => [m.id, m]));
export const IZOMBIE_BY_ID = Object.fromEntries(IZOMBIES.map((m) => [m.id, m]));
