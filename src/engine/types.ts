/** 全局类型定义：逻辑与渲染共享的静态配置和实体结构 */

export type Lang = 'zh' | 'en';
export type SceneType = 'day' | 'night' | 'pool' | 'roof' | 'fog';
export type GameMode = 'adventure' | 'minigame' | 'endless' | 'vasebreaker' | 'izombie';
export type Quality = 'high' | 'medium' | 'low';

export interface SceneConfig {
  key: SceneType;
  name: string;
  nameEn: string;
  rows: number;
  waterRows: number[];
  night: boolean;
  fog: boolean;
  roof: boolean;
  skySun: boolean;
  /** 屋顶模式下，位于斜坡侧（col < roofFlatCol）的直线射手射程倍率 */
  roofFlatCol: number;
  roofStraightRange: number;
}

export const SCENES: Record<SceneType, SceneConfig> = {
  day: {
    key: 'day', name: '白天庭院', nameEn: 'Day Lawn', rows: 5, waterRows: [], night: false,
    fog: false, roof: false, skySun: true, roofFlatCol: 4, roofStraightRange: 240,
  },
  night: {
    key: 'night', name: '夜幕草坪', nameEn: 'Night Lawn', rows: 5, waterRows: [], night: true,
    fog: false, roof: false, skySun: false, roofFlatCol: 4, roofStraightRange: 240,
  },
  pool: {
    key: 'pool', name: '泳池派对', nameEn: 'Pool Party', rows: 6, waterRows: [2, 3], night: false,
    fog: false, roof: false, skySun: true, roofFlatCol: 4, roofStraightRange: 240,
  },
  roof: {
    key: 'roof', name: '屋顶决战', nameEn: 'Roof Finale', rows: 5, waterRows: [], night: false,
    fog: false, roof: true, skySun: true, roofFlatCol: 4, roofStraightRange: 240,
  },
  fog: {
    key: 'fog', name: '迷雾码头', nameEn: 'Foggy Pier', rows: 5, waterRows: [], night: true,
    fog: true, roof: false, skySun: false, roofFlatCol: 4, roofStraightRange: 240,
  },
};

export type PlantCategory = 'shooter' | 'producer' | 'defense' | 'instant' | 'lobber' | 'special';

export type ProjectileKind =
  | 'pea'
  | 'snow'
  | 'spike'
  | 'cabbage'
  | 'kernel'
  | 'melon'
  | 'wintermelon'
  | 'homing';

export interface SlowSpec {
  /** 速度倍率，越小越强（例如 0.5 = 减速一半） */
  factor: number;
  duration: number;
}

/** 植物配置：所有关键数值都在这里，不得散落到渲染层 */
export interface PlantDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  category: PlantCategory;
  cost: number;
  cooldown: number;
  initialCooldown: number;
  health: number;
  /** 特殊占位：睡莲 / 花盆 / 南瓜头 */
  kind?: 'lilypad' | 'flowerpot' | 'pumpkin';
  /** 蘑菇：白天/屋顶等非夜间场景会睡觉，需咖啡豆唤醒 */
  mushroom?: boolean;
  /** 地刺类：僵尸直接走过、不会停下来啃，可被车辆碾碎 */
  walkOver?: boolean;
  /** 一次性生效后消失（樱桃、辣椒、冰冻生菜、三叶草、咖啡豆等） */
  oneShot?: boolean;
  onlyOnGrave?: boolean;
  wakeSleeping?: boolean;
  passive?: boolean;
  // 攻击
  damage?: number;
  interval?: number;
  firstDelay?: number;
  projectile?: ProjectileKind;
  projSpeed?: number;
  range?: number;
  lob?: boolean;
  homing?: boolean;
  antiAir?: boolean;
  rowCount?: number;
  shots?: number;
  blocksJump?: boolean;
  slow?: SlowSpec;
  splashDamage?: number;
  splashRadius?: number;
  stunChance?: number;
  stunDuration?: number;
  // 生产
  sun?: number;
  initialSunDelay?: number;
  sunInterval?: number;
  growthTime?: number;
  grownSun?: number;
  // 即时 / 触发 / 冷却
  fuse?: number;
  effectTime?: number;
  armTime?: number;
  triggerRange?: number;
  blastRadius?: number;
  freezeDuration?: number;
  rowBlast?: boolean;
  allFreeze?: boolean;
  blowAway?: boolean;
  fogClearDuration?: number;
  chewTime?: number;
  graveTime?: number;
  reloadTime?: number;
  minRange?: number;
  // 地刺 / 磁力 / 灯笼
  spikeDamage?: number;
  vehicleDamage?: number;
  spikeInterval?: number;
  magnet?: boolean;
  magnetRadius?: number;
  revealRadius?: number;
  crushDamage?: number;
  // 展示用配色（仅渲染使用，不影响逻辑）
  tint?: string;
}

export interface ZombieDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  health: number;
  armor?: number;
  armorType?: 'cone' | 'bucket' | 'football' | 'screen' | 'newspaper';
  metal?: boolean;
  speed: number;
  damage: number;
  biteInterval: number;
  // 特性标记
  flag?: boolean;
  jump?: 'pole' | 'dolphin' | 'pogo';
  ladder?: boolean;
  vehicle?: boolean;
  vehicleHealth?: number;
  flying?: boolean;
  dig?: boolean;
  giant?: boolean;
  imp?: boolean;
  throwImp?: boolean;
  throwThreshold?: number;
  impColRange?: [number, number];
  bungee?: boolean;
  bungeeDelay?: number;
  catapult?: boolean;
  throwRange?: number;
  submerged?: boolean;
  poolOnly?: boolean;
  doubleDamageWhenBerserk?: boolean;
  freezeImmune?: boolean;
  crushPlants?: boolean;
  /** 无尽模式权重（0 或未填表示不进入随机池） */
  weight?: number;
  /** 我是僵尸模式成本 */
  brainCost?: number;
  tint?: string;
}

export type SpawnRow = number | 'random' | 'pool' | 'land';

export interface SpawnGroup {
  type: string;
  count: number;
  row?: SpawnRow;
}

export interface WaveDef {
  /** 距上一波出现的等待时间（秒）。第一波为开局等待时间。 */
  delay: number;
  flag?: boolean;
  huge?: boolean;
  spawns: SpawnGroup[];
}

export interface TutorialStepDef {
  id: string;
  zh: string;
  en: string;
  done: 'collectSun' | 'plant' | 'kill';
  target?: string;
  count?: number;
}

export interface LevelDef {
  id: number;
  key: string;
  name: string;
  nameEn: string;
  world: number;
  scene: SceneType;
  startSun: number;
  skySunInterval: number;
  skySunFirst: number;
  maxAlive: number;
  slots: number;
  cards: string[];
  forced: string[];
  recommended: string[];
  waves: WaveDef[];
  graves: { row: number; col: number }[];
  graveEvery: number;
  maxGraves: number;
  tutorial?: TutorialStepDef[];
  hint?: string;
  hintEn?: string;
  introZombies: string[];
}

export interface MiniGameDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  rule: string;
  ruleEn: string;
  level: LevelDef;
}

export interface VasebreakerDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  scene: SceneType;
  seed: number;
  startSun: number;
  skySunInterval: number;
  vases: [number, number][];
  contents: { kind: 'plant' | 'zombie'; type: string }[];
  mowers: boolean;
}

export interface IZombieDef {
  id: string;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  scene: SceneType;
  seed: number;
  zombieSun: number;
  brains: number;
  plants: { row: number; col: number; type: string }[];
  zombies: { type: string; cost: number; count: number; cooldown: number }[];
}

export interface EndlessConfig {
  scene: SceneType;
  startSun: number;
  skySunInterval: number;
  skySunFirst: number;
  maxAlive: number;
  slots: number;
  defaultDeck: string[];
  cardPool: string[];
  startWave: number;
}

// ---------------------------------------------------------------------------
// 运行时实体
// ---------------------------------------------------------------------------

export interface PlantEntity {
  uid: number;
  type: string;
  row: number;
  col: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  hp: number;
  maxHp: number;
  layer: 'support' | 'main' | 'cover';
  timer: number;
  age: number;
  anim: number;
  sleeping: boolean;
  armed?: boolean;
  triggered?: boolean;
  loaded?: boolean;
  grown?: boolean;
  growTimer?: number;
  chew?: number;
  vaulting?: boolean;
  magnetActive?: boolean;
  fade?: number;
  /** 被种在花盆/睡莲上的主植物，用于渲染 */
  decorated?: boolean;
}

export interface ZombieEntity {
  uid: number;
  type: string;
  row: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  armorType?: string;
  speed: number;
  baseSpeed: number;
  attackTimer: number;
  eating: boolean;
  slowFactor: number;
  slowTimer: number;
  freezeTimer: number;
  stunTimer: number;
  berserk: boolean;
  // 特殊状态
  targetUid?: number;
  jumpLeft: number;
  pogoBroken?: boolean;
  ladderCarried: boolean;
  ladderBroken?: boolean;
  vault?: { fromX: number; toX: number; t: number; dur: number };
  underground?: boolean;
  emerging?: number;
  dir: 1 | -1;
  flying?: boolean;
  balloonPopped?: boolean;
  vehicleHp: number;
  vehicleBroken?: boolean;
  crushCooldown: number;
  submergedNow?: boolean;
  impThrown?: boolean;
  impWindup?: number;
  landing?: number;
  landY?: number;
  bungeeTimer?: number;
  bungeeTargetUid?: number;
  bungeeFlee?: boolean;
  fleeTimer?: number;
  catapultTimer?: number;
  anim: number;
  dead?: boolean;
}

export interface ProjectileEntity {
  uid: number;
  kind: ProjectileKind;
  row: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  sourceKind: 'straight' | 'homing';
  antiAir: boolean;
  slow?: SlowSpec;
  fromX: number;
  rangeLeft: number;
  stunChance?: number;
  stunDuration?: number;
  targetUid?: number;
  dead?: boolean;
}

export interface LobEntity {
  uid: number;
  kind: ProjectileKind;
  row: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  t: number;
  duration: number;
  arcHeight: number;
  damage: number;
  splashDamage: number;
  splashRadius: number;
  hitRadius: number;
  slow?: SlowSpec;
  stunChance?: number;
  stunDuration?: number;
  dead?: boolean;
}

export interface EnemyShot {
  uid: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  fromX: number;
  fromY: number;
  targetX: number;
  targetY: number;
  targetUid: number;
  t: number;
  duration: number;
  damage: number;
  dead?: boolean;
}

export interface SunEntity {
  uid: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  targetY: number;
  value: number;
  state: 'falling' | 'resting';
  life: number;
  age: number;
  fromSky: boolean;
  dead?: boolean;
}

export interface MowerEntity {
  row: number;
  x: number;
  y: number;
  prevX: number;
  available: boolean;
  active: boolean;
  used: boolean;
}

export interface GraveEntity {
  row: number;
  col: number;
  x: number;
  y: number;
  age: number;
  dead?: boolean;
}

export interface LadderEntity {
  row: number;
  col: number;
  x: number;
  y: number;
  age: number;
  dead?: boolean;
}

export interface VaseEntity {
  uid: number;
  row: number;
  col: number;
  x: number;
  y: number;
  content: { kind: 'plant' | 'zombie'; type: string };
  broken: boolean;
  breakTimer: number;
  anim: number;
}

export interface BannerState {
  zh: string;
  en: string;
  kind: 'info' | 'wave' | 'huge' | 'danger';
  timer: number;
  duration: number;
}

export interface TutorialState {
  steps: TutorialStepDef[];
  index: number;
  done: boolean;
}

export interface GameStats {
  kills: number;
  sunCollected: number;
  plantsPlanted: number;
  plantsLost: number;
  time: number;
}

export interface SummonCardState {
  type: string;
  cost: number;
  count: number;
  cooldown: number;
  cooldownLeft: number;
}

export interface EndlessWaveState {
  seed: number;
  startWave: number;
  bestWave: number;
}

export interface GameOverResult {
  outcome: 'won' | 'lost';
  reason: 'waves' | 'house' | 'vases' | 'brains' | 'budget' | 'quit';
  stats: GameStats;
  wave: number;
  totalWaves: number;
}

export type PlacementFailReason =
  | 'ok'
  | 'no-card'
  | 'cooldown'
  | 'sun'
  | 'out-of-bounds'
  | 'grave'
  | 'occupied'
  | 'needs-lilypad'
  | 'needs-flowerpot'
  | 'invalid-cell'
  | 'not-sleeping'
  | 'not-grave'
  | 'no-target'
  | 'not-loaded'
  | 'too-close';

export interface PlaceResult {
  ok: boolean;
  reason: PlacementFailReason;
}

export interface GameEvent {
  type: string;
  x?: number;
  y?: number;
  row?: number;
  col?: number;
  text?: string;
  value?: number;
}

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;
export const COLS = 9;
export const BOARD_X = 150;
export const BOARD_Y = 136;
export const CELL_W = 94;
export const ROWS_5_CELL_H = 108;
export const ROWS_6_CELL_H = 90;
export const BOARD_W = COLS * CELL_W;
export const HOUSE_X = 78;
export const MOWER_X = 106;
export const MOWER_TRIGGER_X = 136;
export const ZOMBIE_SPAWN_X = 1300;
export const SUN_CAP = 9990;
export const TUTORIAL_HINT = 'tutorial';
