import {
  BOARD_X, BOARD_Y, BOARD_W, CELL_W, COLS, HOUSE_X, LOGICAL_W, MOWER_X, MOWER_TRIGGER_X, ROWS_5_CELL_H,
  ROWS_6_CELL_H, SUN_CAP, ZOMBIE_SPAWN_X,
  type BannerState, type EndlessWaveState, type EnemyShot, type GameEvent, type GameMode, type GameOverResult,
  type GameStats, type GraveEntity, type IZombieDef, type LadderEntity, type LevelDef, type LobEntity, type MowerEntity,
  type PlaceResult, type PlacementFailReason, type PlantDef, type PlantEntity, type ProjectileEntity, type Quality,
  type SceneConfig, type SlowSpec, type SpawnGroup, type SummonCardState, type SunEntity, type TutorialState, type TutorialStepDef,
  type VaseEntity, type VasebreakerDef, type WaveDef, type ZombieDef, type ZombieEntity, SCENES,
} from './types';
import { PLANT_BY_ID } from '../data/plants';
import { ZOMBIE_BY_ID } from '../data/zombies';
import { generateEndlessWave, ENDLESS } from '../data/endless';
import { RNG } from './rng';

export interface EngineOptions {
  mode: GameMode;
  level: LevelDef;
  deck?: string[];
  seed?: number;
  autoCollect?: boolean;
  endless?: EndlessWaveState;
  vase?: VasebreakerDef;
  izombie?: IZombieDef;
}

interface DamageSource {
  kind: 'straight' | 'homing' | 'lob' | 'splash' | 'explosion' | 'spike' | 'chomp' | 'magnet' | 'mower' | 'blover';
  antiAir?: boolean;
  fromX?: number;
}

interface BlockerInfo {
  uid: number;
  col: number;
  px: number;
  blocksJump: boolean;
}

interface SpawnQueueItem {
  type: string;
  row: number;
  delay: number;
}

const DIG_EMERGE_X = BOARD_X - 62;
const BRAIN_X = 100;
const HOMING_HIT_Y_OFFSET = 24;
const SUN_CLICK_RADIUS = 56;
export const IZ_DEPLOY_MIN_COL = 6;

/**
 * 纯逻辑游戏引擎：不依赖 DOM / Canvas / 音频，可在 Node 中直接运行测试。
 * 时间单位为秒；外部以固定步长（1/60s）调用 step(dt)。渲染只读取状态。
 */
export class GameEngine {
  readonly mode: GameMode;
  readonly level: LevelDef;
  readonly scene: SceneConfig;
  readonly rows: number;
  readonly cellH: number;
  readonly waterRows: number[];
  readonly deck: string[];
  readonly seed: number;
  readonly vase?: VasebreakerDef;
  readonly izombie?: IZombieDef;

  rng: RNG;
  autoCollect: boolean;
  time = 0;
  outcome: 'playing' | 'won' | 'lost' = 'playing';
  endReason: GameOverResult['reason'] = 'waves';

  sun = 0;
  cooldowns: Record<string, number> = {};
  plants: PlantEntity[] = [];
  zombies: ZombieEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  lobs: LobEntity[] = [];
  enemyShots: EnemyShot[] = [];
  suns: SunEntity[] = [];
  mowers: MowerEntity[] = [];
  graves: GraveEntity[] = [];
  ladders: LadderEntity[] = [];
  vases: VaseEntity[] = [];
  spawnQueue: SpawnQueueItem[] = [];

  waves: WaveDef[] = [];
  waveIndex = -1;
  waveTimer = 0;
  currentWave = 0;
  totalWaves = 0;
  endless: EndlessWaveState | null = null;
  endlessNextWave = 1;
  bestWave = 0;

  summonCards: SummonCardState[] = [];
  brains: boolean[] = [];
  zombieSun = 0;

  skySunTimer = 0;
  graveTimer = 0;
  fogClearTimer = 0;
  banner: BannerState | null = null;
  tutorial: TutorialState | null = null;
  stats: GameStats = { kills: 0, sunCollected: 0, plantsPlanted: 0, plantsLost: 0, time: 0 };
  events: GameEvent[] = [];
  uid = 1;
  sunCollections = 0;
  plantedByType: Record<string, number> = {};

  constructor(opts: EngineOptions) {
    this.mode = opts.mode;
    this.level = opts.level;
    this.scene = SCENES[opts.level.scene];
    this.rows = this.scene.rows;
    this.cellH = this.rows === 6 ? ROWS_6_CELL_H : ROWS_5_CELL_H;
    this.waterRows = [...this.scene.waterRows];
    this.deck = opts.deck ? [...opts.deck] : [];
    this.autoCollect = !!opts.autoCollect;
    this.seed = (opts.seed ?? (opts.endless?.seed ?? (opts.level.id * 7919 + 101))) >>> 0;
    this.rng = new RNG(this.seed);
    this.vase = opts.vase;
    this.izombie = opts.izombie;

    // 卡牌冷却表：只包含本局卡组
    for (const id of this.deck) {
      const def = PLANT_BY_ID[id];
      if (def) this.cooldowns[id] = def.initialCooldown;
    }

    if (opts.mode === 'vasebreaker' && opts.vase) {
      this.sun = opts.vase.startSun;
      this.setupVases(opts.vase);
      this.setupMowers(!!opts.vase.mowers);
      this.skySunTimer = Infinity;
    } else if (opts.mode === 'izombie' && opts.izombie) {
      this.sun = 0;
      this.zombieSun = opts.izombie.zombieSun;
      this.brains = Array.from({ length: this.rows }, () => true);
      this.summonCards = opts.izombie.zombies.map((z) => ({
        type: z.type, cost: z.cost, count: z.count, cooldown: z.cooldown, cooldownLeft: 0,
      }));
      for (const p of opts.izombie.plants) {
        this.addPlantEntity(p.type, p.row, p.col);
      }
      this.skySunTimer = Infinity;
    } else {
      this.sun = opts.level.startSun;
      this.waves = opts.level.waves;
      this.totalWaves = opts.mode === 'endless' ? Infinity : opts.level.waves.length;
      this.skySunTimer = opts.level.skySunFirst;
      this.graveTimer = opts.level.graveEvery;
      this.setupMowers(true);
      for (const g of opts.level.graves) {
        if (this.inBounds(g.row, g.col) && !this.graveAt(g.row, g.col)) {
          this.graves.push({ row: g.row, col: g.col, x: this.cellX(g.col), y: this.cellY(g.row), age: 0 });
        }
      }
      if (opts.mode === 'endless') {
        this.waves = [];
        this.endlessNextWave = Math.max(1, opts.endless?.startWave ?? 1);
        this.endless = { seed: this.seed, startWave: this.endlessNextWave, bestWave: opts.endless?.bestWave ?? 0 };
        this.bestWave = opts.endless?.bestWave ?? 0;
      }
      if (opts.level.tutorial && opts.level.tutorial.length) {
        this.tutorial = { steps: opts.level.tutorial, index: 0, done: false };
      }
    }
  }

  // -------------------------------------------------------------------------
  // 基础几何与查询
  // -------------------------------------------------------------------------

  inBounds(row: number, col: number): boolean {
    return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < this.rows && col >= 0 && col < COLS;
  }

  cellX(col: number): number {
    return BOARD_X + col * CELL_W + CELL_W / 2;
  }

  rowY(row: number): number {
    return BOARD_Y + row * this.cellH + this.cellH / 2;
  }

  cellY(row: number): number {
    return this.rowY(row);
  }

  cellAt(x: number, y: number): { row: number; col: number } | null {
    if (x < BOARD_X || x >= BOARD_X + BOARD_W || y < BOARD_Y || y >= BOARD_Y + this.rows * this.cellH) return null;
    return {
      row: Math.floor((y - BOARD_Y) / this.cellH),
      col: Math.floor((x - BOARD_X) / CELL_W),
    };
  }

  isWaterRow(row: number): boolean {
    return this.waterRows.includes(row);
  }

  pdef(type: string): PlantDef | undefined {
    return PLANT_BY_ID[type];
  }

  zdef(type: string): ZombieDef | undefined {
    return ZOMBIE_BY_ID[type];
  }

  plantByUid(uid: number): PlantEntity | undefined {
    return this.plants.find((p) => p.uid === uid);
  }

  plantAtLayer(row: number, col: number, layer: PlantEntity['layer']): PlantEntity | undefined {
    return this.plants.find((p) => p.row === row && p.col === col && p.layer === layer);
  }

  plantsAt(row: number, col: number): PlantEntity[] {
    return this.plants.filter((p) => p.row === row && p.col === col);
  }

  graveAt(row: number, col: number): GraveEntity | undefined {
    return this.graves.find((g) => g.row === row && g.col === col);
  }

  ladderAt(row: number, col: number): LadderEntity | undefined {
    return this.ladders.find((l) => l.row === row && l.col === col);
  }

  cellHasLadder(row: number, col: number): boolean {
    return this.ladders.some((l) => l.row === row && l.col === col);
  }

  activeZombies(): number {
    let n = 0;
    for (const z of this.zombies) if (!z.dead) n++;
    return n;
  }

  getCooldown(id: string): number {
    return this.cooldowns[id] ?? 0;
  }

  canAfford(id: string): boolean {
    const def = PLANT_BY_ID[id];
    return !!def && this.sun + 1e-6 >= def.cost;
  }

  isCardReady(id: string): boolean {
    return this.getCooldown(id) <= 1e-6;
  }

  totalWavesKnown(): number {
    return this.totalWaves === Infinity ? this.currentWave : this.totalWaves;
  }

  waveLabel(): { current: number; total: number } {
    return { current: this.currentWave, total: this.totalWaves === Infinity ? 0 : this.totalWaves };
  }

  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private emit(ev: GameEvent): void {
    this.events.push(ev);
    if (this.events.length > 500) this.events.splice(0, this.events.length - 400);
  }

  // -------------------------------------------------------------------------
  // 初始布置
  // -------------------------------------------------------------------------

  private setupMowers(enabled: boolean): void {
    this.mowers = [];
    if (!enabled) return;
    for (let r = 0; r < this.rows; r++) {
      this.mowers.push({ row: r, x: MOWER_X, y: this.rowY(r), prevX: MOWER_X, available: true, active: false, used: false });
    }
  }

  private setupVases(def: VasebreakerDef): void {
    // 用固定种子洗牌内容：同一关卡 + 同一种子，陶罐内容完全一致
    const content = this.rng.shuffle(def.contents.map((c) => ({ ...c })));
    this.vases = def.vases.map(([row, col], i) => ({
      uid: this.uid++, row, col, x: this.cellX(col), y: this.cellY(row),
      content: content[i % content.length],
      broken: false, breakTimer: 0, anim: 0,
    }));
  }

  // -------------------------------------------------------------------------
  // 格子占用与种植
  // -------------------------------------------------------------------------

  /** 仅检查格子规则，不检查卡组/冷却/阳光 */
  checkPlacement(type: string, row: number, col: number): PlaceResult {
    const def = PLANT_BY_ID[type];
    if (!def) return { ok: false, reason: 'no-card' };
    if (!this.inBounds(row, col)) return { ok: false, reason: 'out-of-bounds' };
    const graveHere = this.graveAt(row, col);
    const support = this.plantAtLayer(row, col, 'support');
    const main = this.plantAtLayer(row, col, 'main');
    const cover = this.plantAtLayer(row, col, 'cover');

    if (def.wakeSleeping) {
      return main && PLANT_BY_ID[main.type]?.mushroom && main.sleeping
        ? { ok: true, reason: 'ok' }
        : { ok: false, reason: 'not-sleeping' };
    }
    if (def.onlyOnGrave) {
      if (!graveHere) return { ok: false, reason: 'not-grave' };
      if (support || main || cover) return { ok: false, reason: 'occupied' };
      return { ok: true, reason: 'ok' };
    }
    if (graveHere) return { ok: false, reason: 'grave' };

    const water = this.isWaterRow(row);
    const roof = this.scene.roof;

    if (def.kind === 'lilypad') {
      if (!water) return { ok: false, reason: 'invalid-cell' };
      if (support || main || cover) return { ok: false, reason: 'occupied' };
      return { ok: true, reason: 'ok' };
    }
    if (def.kind === 'flowerpot') {
      if (!roof) return { ok: false, reason: 'invalid-cell' };
      if (support || main || cover) return { ok: false, reason: 'occupied' };
      return { ok: true, reason: 'ok' };
    }
    if (def.kind === 'pumpkin') {
      if (water && !support) return { ok: false, reason: 'needs-lilypad' };
      if (roof && !support) return { ok: false, reason: 'needs-flowerpot' };
      if (cover) return { ok: false, reason: 'occupied' };
      return { ok: true, reason: 'ok' };
    }

    // 普通植物：水路需先有睡莲，屋顶需先有花盆；主层只能有一株；可以种进已有的南瓜头内
    if (water && !support) return { ok: false, reason: 'needs-lilypad' };
    if (roof && !support) return { ok: false, reason: 'needs-flowerpot' };
    if (main) return { ok: false, reason: 'occupied' };
    return { ok: true, reason: 'ok' };
  }

  /** 检查并种下一张卡（含冷却/阳光/格子/咖啡豆等规则） */
  plant(type: string, row: number, col: number): PlaceResult {
    const def = PLANT_BY_ID[type];
    if (!def) return { ok: false, reason: 'no-card' };
    if (!this.deck.includes(type)) return { ok: false, reason: 'no-card' };
    if (this.getCooldown(type) > 1e-6) return { ok: false, reason: 'cooldown' };
    const chk = this.checkPlacement(type, row, col);
    if (!chk.ok) return chk;
    if (this.sun + 1e-6 < def.cost) return { ok: false, reason: 'sun' };

    if (def.wakeSleeping) {
      const target = this.plantAtLayer(row, col, 'main');
      if (!target) return { ok: false, reason: 'no-target' };
      this.sun -= def.cost;
      this.cooldowns[type] = def.cooldown;
      target.sleeping = false;
      target.anim = 0;
      this.stats.plantsPlanted++;
      this.plantedByType[type] = (this.plantedByType[type] ?? 0) + 1;
      this.emit({ type: 'wake', x: target.x, y: target.y, row, col, text: type });
      return { ok: true, reason: 'ok' };
    }

    this.sun -= def.cost;
    this.cooldowns[type] = def.cooldown;
    const p = this.addPlantEntity(type, row, col);
    this.stats.plantsPlanted++;
    this.plantedByType[type] = (this.plantedByType[type] ?? 0) + 1;
    this.emit({ type: 'plant', x: p.x, y: p.y, row, col, text: type });
    return { ok: true, reason: 'ok' };
  }

  /** 直接创建植物实体（用于解谜预置、陶罐开出的植物、测试）；不处理费用与冷却 */
  addPlantEntity(type: string, row: number, col: number): PlantEntity {
    const def = PLANT_BY_ID[type];
    if (!def) throw new Error(`Unknown plant: ${type}`);
    let layer: PlantEntity['layer'] = 'main';
    if (def.kind === 'lilypad' || def.kind === 'flowerpot') layer = 'support';
    else if (def.kind === 'pumpkin') layer = 'cover';

    const p: PlantEntity = {
      uid: this.uid++, type, row, col, x: this.cellX(col), y: this.cellY(row), prevX: this.cellX(col), prevY: this.cellY(row),
      hp: def.health, maxHp: def.health, layer, timer: 0, age: 0, anim: 0,
      sleeping: !!def.mushroom && !this.scene.night,
    };
    // 初始化行为计时器
    if (def.onlyOnGrave) p.timer = def.graveTime ?? 4.5;
    else if (type === 'cherrybomb' || type === 'jalapeno') p.timer = def.fuse ?? 1;
    else if (type === 'potatomine') { p.timer = def.armTime ?? 12; p.armed = false; p.triggered = false; }
    else if (type === 'squash') { p.timer = 0; p.triggered = false; }
    else if (type === 'iceberg' || type === 'blover') p.timer = def.effectTime ?? 0.5;
    else if (def.sun) {
      p.timer = def.initialSunDelay ?? 6;
      p.grown = def.growthTime === undefined;
      p.growTimer = def.growthTime;
    } else if (def.kind) p.timer = 0;
    else if (def.walkOver) p.timer = def.spikeInterval ?? 0.7;
    else if (def.magnet) { p.timer = def.firstDelay ?? 1; p.magnetActive = false; }
    else if (type === 'corncannon') { p.timer = def.reloadTime ?? 20; p.loaded = false; }
    else if (type === 'chomper') { p.timer = 0; p.chew = 0; }
    else if (def.category === 'shooter' || def.category === 'lobber' || (def.damage !== undefined && def.blastRadius !== undefined)) {
      p.timer = def.firstDelay ?? 0.6;
    } else p.timer = 0;

    this.plants.push(p);

    // 种下立即生效的一次性植物
    if (type === 'iceberg') {
      this.freezeAll(def.freezeDuration ?? 4);
      this.emit({ type: 'freeze', x: p.x, y: p.y });
    } else if (type === 'blover') {
      this.blowAwayBalloons();
      if (def.fogClearDuration) this.fogClearTimer = Math.max(this.fogClearTimer, def.fogClearDuration);
      this.emit({ type: 'blover', x: p.x, y: p.y });
    }
    return p;
  }

  /** 铲子：优先铲掉南瓜头外壳，其次主植物，最后底座 */
  shovelAt(row: number, col: number): PlantEntity | null {
    if (!this.inBounds(row, col)) return null;
    const target = this.plantAtLayer(row, col, 'cover') ?? this.plantAtLayer(row, col, 'main') ?? this.plantAtLayer(row, col, 'support');
    if (!target) return null;
    const x = target.x, y = target.y, type = target.type;
    this.removePlantNow(target);
    this.emit({ type: 'shovel', x, y, row, col, text: type });
    return target;
  }

  private removePlantNow(p: PlantEntity): void {
    const i = this.plants.indexOf(p);
    if (i >= 0) this.plants.splice(i, 1);
  }

  private damagePlant(p: PlantEntity, amount: number, source: 'bite' | 'smash' | 'crush' | 'shot' | 'steal'): void {
    if (!this.plants.includes(p)) return;
    p.hp -= amount;
    if (p.hp <= 0) {
      const def = PLANT_BY_ID[p.type];
      const x = p.x, y = p.y, row = p.row;
      this.removePlantNow(p);
      this.stats.plantsLost++;
      this.emit({ type: 'plantLost', x, y, row, text: def?.id ?? p.type });
      void source;
    }
  }

  private removePlantWithLoss(p: PlantEntity, source: 'bite' | 'smash' | 'crush' | 'shot' | 'steal'): void {
    if (!this.plants.includes(p)) return;
    const x = p.x, y = p.y, row = p.row;
    this.removePlantNow(p);
    this.stats.plantsLost++;
    this.emit({ type: 'plantLost', x, y, row, text: p.type });
    void source;
  }

  // -------------------------------------------------------------------------
  // 固定步长更新
  // -------------------------------------------------------------------------

  step(dt: number): void {
    if (this.outcome !== 'playing') return;
    this.time += dt;

    for (const z of this.zombies) { z.prevX = z.x; z.prevY = z.y; }
    for (const pr of this.projectiles) { pr.prevX = pr.x; pr.prevY = pr.y; }
    for (const l of this.lobs) { l.prevX = l.x; l.prevY = l.y; }
    for (const s of this.enemyShots) { s.prevX = s.x; s.prevY = s.y; }
    for (const s of this.suns) { s.prevX = s.x; s.prevY = s.y; }
    for (const m of this.mowers) m.prevX = m.x;

    // 卡牌冷却（暂停/冻结由外层不调用 step 保证）
    for (const id of Object.keys(this.cooldowns)) {
      if (this.cooldowns[id] > 0) this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
    }
    if (this.fogClearTimer > 0) this.fogClearTimer = Math.max(0, this.fogClearTimer - dt);
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }

    if (this.mode === 'izombie') {
      // 我是僵尸：预置植物会正常反击（这是本作的逆塔防规则）；没有波次与天降阳光
      for (const c of this.summonCards) if (c.cooldownLeft > 0) c.cooldownLeft = Math.max(0, c.cooldownLeft - dt);
      this.updatePlants(dt);
      this.updateProjectiles(dt);
      this.updateLobs(dt);
      this.updateZombies(dt);
      if (this.outcome !== 'playing') return;
    } else {
      this.updateVases(dt);
      if (this.mode !== 'vasebreaker') this.updateWaves(dt);
      this.updateSkySun(dt);
      this.updateSuns(dt);
      this.updatePlants(dt);
      this.updateProjectiles(dt);
      this.updateLobs(dt);
      this.updateEnemyShots(dt);
      this.updateZombies(dt);
      if (this.outcome !== 'playing') return;
      this.updateMowers(dt);
      this.updateDanger();
      if (this.outcome !== 'playing') return;
      if (this.mode !== 'vasebreaker') this.updateGraves(dt);
    }

    // 清理死亡/过期对象（对象数量有上限，避免无限增长）
    this.zombies = this.zombies.filter((z) => !z.dead);
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    this.lobs = this.lobs.filter((l) => !l.dead);
    this.enemyShots = this.enemyShots.filter((s) => !s.dead);
    this.suns = this.suns.filter((s) => !s.dead);
    this.ladders = this.ladders.filter((l) => !l.dead);
    this.graves = this.graves.filter((g) => !g.dead);

    this.updateTutorial();
    this.checkEnd();
  }

  // -------------------------------------------------------------------------
  // 阳光
  // -------------------------------------------------------------------------

  private updateSkySun(dt: number): void {
    if (this.mode === 'vasebreaker') return;
    const interval = this.level.skySunInterval;
    if (!(interval > 0)) return;
    this.skySunTimer -= dt;
    if (this.skySunTimer <= 0) {
      this.skySunTimer = interval;
      if (this.suns.length < 70) {
        const x = this.rng.range(BOARD_X + 30, BOARD_X + BOARD_W - 20);
        const targetY = this.rng.range(210, 650);
        this.suns.push({
          uid: this.uid++, x, y: BOARD_Y - 18, prevX: x, prevY: BOARD_Y - 18, targetY, value: 25, state: 'falling',
          life: 11, age: 0, fromSky: true,
        });
      }
    }
  }

  private spawnPlantSun(p: PlantEntity, value: number): void {
    if (this.suns.length >= 70) return;
    const x = p.x + this.rng.range(-16, 16);
    const y = p.y - 22;
    const targetY = Math.min(665, p.y + 24);
    this.suns.push({
      uid: this.uid++, x, y, prevX: x, prevY: y, targetY, value, state: 'falling', life: 11, age: 0, fromSky: false,
    });
    this.emit({ type: 'produce', x, y, row: p.row, col: p.col });
  }

  private updateSuns(dt: number): void {
    for (const s of this.suns) {
      if (s.dead) continue;
      s.age += dt;
      if (s.state === 'falling') {
        s.y += 68 * dt;
        if (s.y >= s.targetY) { s.y = s.targetY; s.state = 'resting'; s.life = 10; }
      } else {
        s.life -= dt;
        if (s.life <= 0) s.dead = true;
      }
      if (this.autoCollect && !s.dead && s.age >= 0.3) this.collectSun(s);
    }
  }

  /** 点击收集阳光；返回是否成功（热区半径 56 逻辑像素，对移动端友好） */
  collectSunAt(x: number, y: number): boolean {
    let best: SunEntity | null = null;
    let bestDist = SUN_CLICK_RADIUS;
    for (const s of this.suns) {
      if (s.dead) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= bestDist) { best = s; bestDist = d; }
    }
    if (!best) return false;
    this.collectSun(best);
    return true;
  }

  private collectSun(s: SunEntity): void {
    if (s.dead) return;
    s.dead = true;
    this.sun = Math.min(SUN_CAP, this.sun + s.value);
    this.stats.sunCollected += s.value;
    this.sunCollections++;
    this.emit({ type: 'sun', x: s.x, y: s.y, value: s.value });
  }

  // -------------------------------------------------------------------------
  // 植物行为
  // -------------------------------------------------------------------------

  private updatePlants(dt: number): void {
    const snapshot = [...this.plants];
    for (const p of snapshot) {
      if (!this.plants.includes(p)) continue;
      const def = PLANT_BY_ID[p.type];
      if (!def) continue;
      p.anim += dt;
      p.age += dt;

      // 墓碑吞噬者
      if (def.onlyOnGrave) {
        p.timer -= dt;
        if (p.timer <= 0) {
          const g = this.graveAt(p.row, p.col);
          if (g) g.dead = true;
          const x = p.x, y = p.y, row = p.row;
          this.removePlantNow(p);
          this.emit({ type: 'graveClear', x, y, row });
        }
        continue;
      }

      // 睡着的蘑菇不行动（不产阳光、不攻击、不成长）
      if (p.sleeping) continue;

      // 一次性植物的收尾计时
      if (p.type === 'iceberg' || p.type === 'blover') {
        p.timer -= dt;
        if (p.timer <= 0) this.removePlantNow(p);
        continue;
      }
      if (p.type === 'cherrybomb') {
        p.timer -= dt;
        if (p.timer <= 0) {
          this.explodeRows(p.x, p.y, p.row, 1, def.blastRadius ?? 150, def.damage ?? 1800, 'cherry');
          this.removePlantNow(p);
        }
        continue;
      }
      if (p.type === 'jalapeno') {
        p.timer -= dt;
        if (p.timer <= 0) {
          this.explodeRows(p.x, p.y, p.row, 0, 99999, def.damage ?? 1800, 'jalapeno');
          this.removePlantNow(p);
        }
        continue;
      }
      if (p.type === 'potatomine') {
        if (!p.armed) {
          p.timer -= dt;
          if (p.timer <= 0) { p.armed = true; p.timer = 0; this.emit({ type: 'armed', x: p.x, y: p.y, row: p.row, col: p.col }); }
        } else if (!p.triggered) {
          if (this.findTriggerZombie(p, (def.triggerRange ?? 58) + 24)) {
            p.triggered = true;
            p.timer = def.fuse ?? 0.12;
          }
        } else {
          p.timer -= dt;
          if (p.timer <= 0) {
            this.explodeLocal(p, 20, def);
            this.removePlantNow(p);
          }
        }
        continue;
      }
      if (p.type === 'squash') {
        if (!p.triggered) {
          if (this.findTriggerZombie(p, (def.triggerRange ?? 98) + 10)) {
            p.triggered = true;
            p.timer = def.effectTime ?? 0.36;
            this.emit({ type: 'squashJump', x: p.x, y: p.y, row: p.row, col: p.col });
          }
        } else {
          p.timer -= dt;
          if (p.timer <= 0) {
            this.explodeLocal(p, 50, def);
            this.removePlantNow(p);
          }
        }
        continue;
      }

      // 底座与南瓜头不主动行动
      if (def.kind) continue;

      // 玉米加农炮：装填
      if (p.type === 'corncannon') {
        if (p.loaded) continue;
        p.timer -= dt;
        if (p.timer <= 0) {
          p.timer = 0;
          p.loaded = true;
          this.emit({ type: 'cannonReady', x: p.x, y: p.y, row: p.row, col: p.col });
        }
        continue;
      }

      // 生产植物
      if (def.sun) {
        if (this.mode === 'vasebreaker' || this.mode === 'izombie') continue;
        if (def.growthTime !== undefined && !p.grown) {
          p.growTimer = (p.growTimer ?? def.growthTime) - dt;
          if (p.growTimer <= 0) {
            p.grown = true;
            p.growTimer = 0;
            this.emit({ type: 'grow', x: p.x, y: p.y, row: p.row, col: p.col });
          }
        }
        p.timer -= dt;
        if (p.timer <= 0) {
          const amount = def.growthTime !== undefined && !p.grown ? (def.sun ?? 15) : (def.grownSun ?? def.sun ?? 25);
          this.spawnPlantSun(p, amount);
          p.timer = def.sunInterval ?? 22;
        }
        continue;
      }

      // 磁力菇
      if (def.magnet) {
        const interval = def.interval ?? 12;
        p.timer -= dt;
        if (p.timer <= 0) {
          if (this.tryMagnet(p, def)) {
            p.timer = interval;
            p.magnetActive = true;
          } else {
            p.timer = 1.2;
            p.magnetActive = false;
          }
        }
        if (p.magnetActive && p.timer < interval - 0.5) p.magnetActive = false;
        continue;
      }

      // 大嘴花
      if (p.type === 'chomper') {
        if ((p.chew ?? 0) > 0) {
          p.chew = (p.chew ?? 0) - dt;
          if (p.chew <= 1e-6) {
            p.chew = 0;
            p.anim = 0;
            this.emit({ type: 'chompReady', x: p.x, y: p.y, row: p.row, col: p.col });
          }
          continue;
        }
        const range = def.triggerRange ?? 108;
        let best: ZombieEntity | null = null;
        for (const z of this.zombies) {
          if (z.dead || z.row !== p.row) continue;
          const zd = this.zdef(z.type);
          if (!zd || zd.flying || zd.bungee || z.underground || z.flying || (z.landing ?? 0) > 0 || z.vault) continue;
          if (zd.giant || (z.vehicleHp > 0 && !z.vehicleBroken)) continue;
          if (z.x < p.x - 8 || z.x > p.x + range + 30) continue;
          if (!best || z.x < best.x) best = z;
        }
        if (best) {
          const tx = best.x, ty = best.y, trow = best.row;
          this.killZombie(best, { instant: true, eventType: 'chomp' });
          p.chew = def.chewTime ?? 14;
          p.anim = 0;
          this.emit({ type: 'chomp', x: tx, y: ty, row: trow });
        }
        continue;
      }

      // 地刺 / 地刺王
      if (def.walkOver) {
        p.timer -= dt;
        if (p.timer <= 0) {
          p.timer = def.spikeInterval ?? 0.7;
          const half = CELL_W * 0.62;
          let any = false;
          for (const z of [...this.zombies]) {
            if (z.dead || z.row !== p.row) continue;
            const zd = this.zdef(z.type);
            if (!zd || zd.flying || zd.bungee || z.underground || z.flying || z.vault || (z.landing ?? 0) > 0) continue;
            if (Math.abs(z.x - p.x) > half) continue;
            any = true;
            this.damageZombie(z, def.spikeDamage ?? 20, { kind: 'spike', fromX: p.x });
            if (!z.dead && z.vehicleHp > 0 && !z.vehicleBroken) this.damageVehicle(z, def.vehicleDamage ?? 200, p.x);
          }
          if (any) this.emit({ type: 'spike', x: p.x, y: p.y, row: p.row });
        }
        continue;
      }

      // 忧郁菇：自身周围范围伤害（穿透铁门；可击落飞贼、扎破气球）
      if (def.damage !== undefined && def.blastRadius !== undefined && !def.lob && !def.projectile) {
        p.timer -= dt;
        if (p.timer <= 0) {
          p.timer = def.interval ?? 1.8;
          const radius = def.blastRadius;
          let any = false;
          for (const z of [...this.zombies]) {
            if (z.dead || z.underground || z.bungeeFlee || z.vault || (z.landing ?? 0) > 0) continue;
            if (Math.abs(z.x - p.x) > radius) continue;
            if (Math.abs(this.rowY(z.row) - p.y) > this.cellH * 1.05) continue;
            if (this.isSubmergedUntargetable(z)) continue;
            any = true;
            this.damageZombie(z, def.damage, { kind: 'splash', antiAir: true, fromX: p.x });
          }
          if (any) this.emit({ type: 'gloom', x: p.x, y: p.y, row: p.row });
        }
        continue;
      }

      // 抛物线投手
      if (def.lob) {
        p.timer -= dt;
        if (p.timer > 0) continue;
        let best: ZombieEntity | null = null;
        for (const z of this.zombies) {
          if (z.dead || z.row !== p.row || z.x < p.x - 8) continue;
          if (!this.canBeHitByLob(z)) continue;
          if (!best || z.x < best.x) best = z;
        }
        if (!best) continue;
        p.timer = def.interval ?? 2.9;
        this.launchLob(p, def, best.x - 18);
        continue;
      }

      // 射手
      if (def.projectile) {
        p.timer -= dt;
        if (p.timer > 0) continue;
        const rowCount = def.rowCount ?? 1;
        const half = Math.floor(rowCount / 2);
        const lanes: number[] = [];
        for (let r = p.row - half; r <= p.row + half; r++) if (r >= 0 && r < this.rows) lanes.push(r);
        const kind = def.projectile;
        const homing = def.homing || kind === 'homing';
        // 追踪射手（香蒲）可以跨行锁定目标；普通射手只检查自己覆盖的行
        const hasTarget = homing
          ? this.zombies.some((z) => !z.dead && this.canBeHitByStraight(z, !!def.antiAir))
          : lanes.some((r) => this.zombies.some((z) =>
            !z.dead && z.row === r && z.x > p.x - 12 && z.x < LOGICAL_W + 80 && this.canBeHitByStraight(z, !!def.antiAir),
          ));
        if (!hasTarget) continue;
        p.timer = def.interval ?? 1.5;
        const shots = Math.max(1, def.shots ?? 1);
        const speed = def.projSpeed ?? 560;
        const range = this.getStraightRange(p);
        for (const r of lanes) {
          for (let s = 0; s < shots; s++) {
            const sx = p.x + 24 - s * 20;
            const sy = this.rowY(r) - 28;
            let targetUid: number | undefined;
            if (homing) {
              const t = this.pickHomingTarget(p, !!def.antiAir);
              if (!t) continue;
              targetUid = t.uid;
            }
            this.projectiles.push({
              uid: this.uid++, kind, row: r, x: sx, y: sy, prevX: sx, prevY: sy, vx: speed, vy: 0,
              damage: def.damage ?? 20, sourceKind: homing ? 'homing' : 'straight', antiAir: !!def.antiAir,
              slow: def.slow ? { ...def.slow } : undefined, fromX: p.x, rangeLeft: range,
              stunChance: def.stunChance, stunDuration: def.stunDuration, targetUid,
            });
          }
        }
        this.emit({ type: 'shoot', x: p.x, y: p.y, row: p.row, col: p.col, text: kind });
      }
    }
  }

  private getStraightRange(p: PlantEntity): number {
    if (this.scene.roof && p.col < this.scene.roofFlatCol) return this.scene.roofStraightRange;
    return 1200;
  }

  private findTriggerZombie(p: PlantEntity, reach: number): ZombieEntity | null {
    let best: ZombieEntity | null = null;
    for (const z of this.zombies) {
      if (z.dead || z.row !== p.row) continue;
      const zd = this.zdef(z.type);
      if (!zd || zd.flying || zd.bungee || z.underground || z.flying || z.vault || (z.landing ?? 0) > 0) continue;
      if (z.x < p.x - 30 || z.x > p.x + reach) continue;
      if (!best || z.x < best.x) best = z;
    }
    return best;
  }

  /** 局部爆炸（土豆雷/窝瓜）：仅本行，以落点为中心的横向范围 */
  private explodeLocal(p: PlantEntity, offsetX: number, def: PlantDef): void {
    const centerX = p.x + offsetX;
    const radius = def.blastRadius ?? 60;
    const dmg = def.damage ?? 1800;
    for (const z of [...this.zombies]) {
      if (z.dead || z.row !== p.row || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0) continue;
      if (Math.abs(z.x - centerX) > radius) continue;
      this.damageZombie(z, dmg, { kind: 'explosion', fromX: centerX });
    }
    this.emit({ type: 'explosion', x: centerX, y: p.y, row: p.row, text: def.id, value: radius });
  }

  /** 范围爆炸（樱桃/辣椒/玉米炮）：rowSpan 为上下各覆盖的行数，0 表示整行 */
  private explodeRows(x: number, y: number, row: number, rowSpan: number, radius: number, dmg: number, text: string): void {
    for (const z of [...this.zombies]) {
      if (z.dead || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0) continue;
      if (rowSpan === 0) {
        if (z.row !== row) continue;
      } else {
        if (Math.abs(z.row - row) > rowSpan) continue;
        if (Math.abs(z.x - x) > radius) continue;
      }
      this.damageZombie(z, dmg, { kind: 'explosion', fromX: x });
    }
    this.emit({ type: 'explosion', x, y, row, text, value: rowSpan === 0 ? 0 : radius });
  }

  private launchLob(p: PlantEntity, def: PlantDef, targetX: number): void {
    const fromX = p.x + 10;
    const fromY = p.y - 34;
    const targetY = this.rowY(p.row);
    const dist = Math.max(20, targetX - fromX);
    const duration = Math.min(1.4, Math.max(0.55, dist / 310));
    const arc = 80 + dist * 0.08;
    const kind = def.projectile ?? 'cabbage';
    const big = kind === 'melon' || kind === 'wintermelon';
    this.lobs.push({
      uid: this.uid++, kind, row: p.row, fromX, fromY, targetX, targetY, x: fromX, y: fromY, prevX: fromX, prevY: fromY,
      t: 0, duration, arcHeight: arc, damage: def.damage ?? 20, splashDamage: def.splashDamage ?? 0,
      splashRadius: def.splashRadius ?? 0, hitRadius: big ? 54 : 44,
      slow: def.slow ? { ...def.slow } : undefined, stunChance: def.stunChance, stunDuration: def.stunDuration,
    });
    this.emit({ type: 'lob', x: p.x, y: p.y, row: p.row, text: kind });
  }

  private pickHomingTarget(p: PlantEntity, antiAir: boolean): ZombieEntity | null {
    let best: ZombieEntity | null = null;
    let bestD = Infinity;
    for (const z of this.zombies) {
      if (z.dead || !this.canBeHitByStraight(z, antiAir)) continue;
      const d = Math.abs(z.x - p.x) + Math.abs(z.row - p.row) * 40;
      if (d < bestD) { best = z; bestD = d; }
    }
    return best;
  }

  private launchPlayerShotImpact(z: ZombieEntity, pr: ProjectileEntity): void {
    const wasFlying = !!z.flying;
    this.damageZombie(z, pr.damage, { kind: pr.sourceKind, antiAir: pr.antiAir, fromX: pr.fromX });
    if (!z.dead && pr.slow && !wasFlying) this.applySlow(z, pr.slow);
    if (!z.dead && pr.stunChance && pr.stunDuration && this.rng.chance(pr.stunChance)) {
      this.stunZombie(z, pr.stunDuration);
      this.emit({ type: 'butter', x: z.x, y: z.y, row: z.row });
    }
    this.emit({ type: 'hit', x: pr.x, y: this.rowY(pr.row), row: pr.row });
  }

  private updateProjectiles(dt: number): void {
    for (const pr of this.projectiles) {
      if (pr.dead) continue;
      if (pr.sourceKind === 'homing') {
        let target = pr.targetUid !== undefined
          ? this.zombies.find((z) => z.uid === pr.targetUid && !z.dead && this.canBeHitByStraight(z, pr.antiAir))
          : undefined;
        if (!target) {
          // 重新锁定最近的合法目标
          let bestD = Infinity;
          for (const z of this.zombies) {
            if (z.dead || !this.canBeHitByStraight(z, pr.antiAir)) continue;
            const d = (z.x - pr.x) ** 2 + (z.y - pr.y) ** 2;
            if (d < bestD) { target = z; bestD = d; }
          }
          if (!target) { pr.dead = true; continue; }
          pr.targetUid = target.uid;
        }
        const tx = target.x - 10;
        const ty = this.zombieHitY(target);
        const dx = tx - pr.x, dy = ty - pr.y;
        const dist = Math.hypot(dx, dy);
        const stepLen = pr.vx * dt;
        pr.rangeLeft -= stepLen;
        if (dist <= stepLen + 14) {
          pr.x = tx; pr.y = ty; pr.dead = true;
          this.launchPlayerShotImpact(target, pr);
          continue;
        }
        pr.x += (dx / dist) * stepLen;
        pr.y += (dy / dist) * stepLen;
        if (pr.rangeLeft <= 0) pr.dead = true;
        continue;
      }

      const oldX = pr.x;
      pr.x += pr.vx * dt;
      pr.y = this.rowY(pr.row) - 28;
      pr.rangeLeft -= Math.abs(pr.vx * dt);

      // 命中“可命中的最近目标”：扫描扫过区间，取最靠左（最靠近植物）的合法僵尸
      let best: ZombieEntity | null = null;
      for (const z of this.zombies) {
        if (z.dead || z.row !== pr.row) continue;
        if (!this.canBeHitByStraight(z, pr.antiAir)) continue;
        const zl = z.x - 24, zr = z.x + 16;
        const sweepL = oldX - 4, sweepR = pr.x + 8;
        if (sweepR >= zl && sweepL <= zr) {
          if (!best || z.x < best.x || (z.x === best.x && z.uid < best.uid)) best = z;
        }
      }
      if (best) {
        pr.dead = true;
        this.launchPlayerShotImpact(best, pr);
        continue;
      }
      if (pr.rangeLeft <= 0 || pr.x > LOGICAL_W + 80) pr.dead = true;
    }
  }

  private zombieHitY(z: ZombieEntity): number {
    const zd = this.zdef(z.type);
    let y = this.rowY(z.row) - HOMING_HIT_Y_OFFSET;
    if (z.flying) y -= 34;
    if (zd?.bungee) y -= 110;
    if (z.vault) y -= 26;
    return y;
  }

  private updateLobs(dt: number): void {
    for (const l of this.lobs) {
      if (l.dead) continue;
      l.t += dt / l.duration;
      const t = Math.min(1, l.t);
      l.x = l.fromX + (l.targetX - l.fromX) * t;
      l.y = l.fromY + (l.targetY - l.fromY) * t - Math.sin(Math.PI * t) * l.arcHeight;
      if (l.t >= 1) {
        l.dead = true;
        this.resolveLob(l);
      }
    }
  }

  private resolveLob(l: LobEntity): void {
    const centerX = l.targetX;
    // 直击目标：落点附近最近的可命中僵尸（同一行）
    let direct: ZombieEntity | null = null;
    let bestD = Infinity;
    for (const z of this.zombies) {
      if (z.dead || z.row !== l.row || !this.canBeHitByLob(z)) continue;
      const d = Math.abs(z.x - centerX);
      if (d <= l.hitRadius + 12 && d < bestD) { direct = z; bestD = d; }
    }
    const hit = new Set<number>();
    if (direct) {
      hit.add(direct.uid);
      this.damageZombie(direct, l.damage, { kind: 'lob', fromX: centerX });
      if (!direct.dead && l.slow) this.applySlow(direct, l.slow);
      if (!direct.dead && l.stunChance && l.stunDuration && this.rng.chance(l.stunChance)) {
        this.stunZombie(direct, l.stunDuration);
        this.emit({ type: 'butter', x: direct.x, y: direct.y, row: direct.row });
      }
    }
    if (l.splashDamage > 0) {
      const r = l.splashRadius;
      for (const z of this.zombies) {
        if (z.dead || hit.has(z.uid) || !this.canBeHitByLob(z)) continue;
        const rd = Math.abs(z.row - l.row);
        const dx = Math.abs(z.x - centerX);
        const inSplash = rd === 0 ? dx <= r : rd === 1 ? dx <= r * 0.72 : false;
        if (!inSplash) continue;
        hit.add(z.uid);
        this.damageZombie(z, l.splashDamage, { kind: 'splash', fromX: centerX });
        if (!z.dead && l.slow) this.applySlow(z, l.slow);
      }
    }
    this.emit({ type: 'land', x: centerX, y: l.targetY, row: l.row, text: l.kind, value: hit.size });
  }

  private updateEnemyShots(dt: number): void {
    for (const s of this.enemyShots) {
      if (s.dead) continue;
      s.t += dt / s.duration;
      const t = Math.min(1, s.t);
      s.x = s.fromX + (s.targetX - s.fromX) * t;
      s.y = s.fromY + (s.targetY - s.fromY) * t - Math.sin(Math.PI * t) * 70;
      if (s.t >= 1) {
        s.dead = true;
        const target = this.plantByUid(s.targetUid);
        if (target) {
          this.damagePlant(target, s.damage, 'shot');
          this.emit({ type: 'enemyHit', x: s.targetX, y: s.targetY, row: target.row, text: 'basketball' });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 磁力菇
  // -------------------------------------------------------------------------

  private magnetizable(z: ZombieEntity): boolean {
    if (z.dead || z.bungeeFlee || (z.landing ?? 0) > 0) return false;
    const zd = this.zdef(z.type);
    if (!zd) return false;
    if (z.armor > 0 && (z.armorType === 'bucket' || z.armorType === 'screen' || z.armorType === 'football')) return true;
    if (zd.ladder && z.ladderCarried) return true;
    if (zd.jump === 'pogo' && z.jumpLeft > 0 && !z.pogoBroken) return true;
    if (zd.dig && z.underground) return true;
    return false;
  }

  private tryMagnet(p: PlantEntity, def: PlantDef): boolean {
    const radius = def.magnetRadius ?? 265;
    let best: ZombieEntity | null = null;
    for (const z of this.zombies) {
      if (!this.magnetizable(z)) continue;
      const d = Math.hypot(z.x - p.x, this.rowY(z.row) - p.y);
      if (d > radius) continue;
      if (!best || z.x < best.x) best = z;
    }
    if (best) {
      this.applyMagnet(best);
      return true;
    }
    // 已搭好的梯子也可以被吸走
    const lad = this.ladders
      .filter((l) => Math.hypot(l.x - p.x, l.y - p.y) <= radius)
      .sort((a, b) => a.x - b.x)[0];
    if (lad) {
      lad.dead = true;
      this.emit({ type: 'magnetPull', x: lad.x, y: lad.y, row: lad.row, col: lad.col, text: 'ladderField' });
      return true;
    }
    return false;
  }

  private applyMagnet(z: ZombieEntity): void {
    const zd = this.zdef(z.type);
    if (z.armor > 0 && (z.armorType === 'bucket' || z.armorType === 'screen' || z.armorType === 'football')) {
      const what = z.armorType;
      z.armor = 0;
      this.emit({ type: 'magnetPull', x: z.x, y: z.y, row: z.row, text: what });
      return;
    }
    if (zd?.ladder && z.ladderCarried) {
      z.ladderCarried = false;
      z.ladderBroken = true;
      this.emit({ type: 'magnetPull', x: z.x, y: z.y, row: z.row, text: 'ladder' });
      return;
    }
    if (zd?.jump === 'pogo' && z.jumpLeft > 0 && !z.pogoBroken) {
      z.jumpLeft = 0;
      z.pogoBroken = true;
      z.baseSpeed = Math.min(z.baseSpeed, (zd.speed ?? 36) * 0.62);
      this.emit({ type: 'magnetPull', x: z.x, y: z.y, row: z.row, text: 'pogo' });
      return;
    }
    if (zd?.dig && z.underground) {
      z.underground = false;
      z.dir = 1;
      z.emerging = 0.35;
      z.targetUid = undefined;
      this.emit({ type: 'magnetPull', x: z.x, y: z.y, row: z.row, text: 'pickaxe' });
    }
  }

  // -------------------------------------------------------------------------
  // 僵尸生成与更新
  // -------------------------------------------------------------------------

  spawnZombie(type: string, row: number, x: number, opts: { landing?: number } = {}): ZombieEntity | null {
    const def = ZOMBIE_BY_ID[type];
    if (!def) return null;
    if (!Number.isInteger(row) || row < 0 || row >= this.rows) row = 0;
    const y = this.rowY(row);
    const z: ZombieEntity = {
      uid: this.uid++, type, row, x, y, prevX: x, prevY: y,
      hp: def.health, maxHp: def.health, armor: def.armor ?? 0, maxArmor: def.armor ?? 0, armorType: def.armorType,
      speed: def.speed, baseSpeed: def.speed, attackTimer: 0, eating: false,
      slowFactor: 1, slowTimer: 0, freezeTimer: 0, stunTimer: 0, berserk: false,
      jumpLeft: def.jump ? (def.jump === 'pogo' ? 999 : 1) : 0,
      ladderCarried: !!def.ladder, dir: -1,
      vehicleHp: def.vehicleHealth ?? 0, crushCooldown: 0,
      underground: !!def.dig, flying: !!def.flying, submergedNow: !!def.submerged,
      catapultTimer: 0, anim: 0, landing: opts.landing ?? 0,
    };
    z.attackTimer = 0;
    this.zombies.push(z);
    if (z.landing && z.landing > 0) this.emit({ type: 'throwStart', x, y, row });
    return z;
  }

  private spawnBungee(): ZombieEntity | null {
    // 目标优先级：玉米加农炮 > 冰西瓜 > 西瓜 > 双子向日葵 > 向日葵 > 其它
    const score = (p: PlantEntity): number => {
      switch (p.type) {
        case 'corncannon': return 100;
        case 'wintermelon': return 95;
        case 'melon': return 80;
        case 'twinsunflower': return 75;
        case 'sunflower': return 65;
        case 'lilypad': case 'flowerpot': return 5;
        case 'pumpkin': return 8;
        default: return 30;
      }
    };
    let best: PlantEntity | null = null;
    let bestScore = -1;
    for (const p of this.plants) {
      const s = score(p) + this.rng.range(0, 0.4);
      // 同格有主植物时，不偷底座
      const def = PLANT_BY_ID[p.type];
      if (def?.kind && this.plants.some((q) => q.row === p.row && q.col === p.col && q.layer === 'main')) continue;
      if (s > bestScore) { best = p; bestScore = s; }
    }
    if (!best) return null;
    const def = ZOMBIE_BY_ID['bungee'];
    const z = this.spawnZombie('bungee', best.row, best.x + 72);
    if (!z) return null;
    z.bungeeTimer = def?.bungeeDelay ?? 2.6;
    z.bungeeTargetUid = best.uid;
    this.emit({ type: 'bungeeDrop', x: z.x, y: z.y, row: z.row, text: best.type });
    return z;
  }

  private updateBungee(z: ZombieEntity, def: ZombieDef, dt: number): void {
    if (!z.bungeeFlee) {
      const target = z.bungeeTargetUid !== undefined ? this.plantByUid(z.bungeeTargetUid) : undefined;
      if (!target) {
        z.bungeeFlee = true;
        z.fleeTimer = 0.6;
        return;
      }
      z.bungeeTimer = (z.bungeeTimer ?? def.bungeeDelay ?? 2.6) - dt;
      if (z.bungeeTimer <= 0) {
        const tx = target.x, ty = target.y, trow = target.row, ttype = target.type;
        this.removePlantWithLoss(target, 'steal');
        z.bungeeFlee = true;
        z.fleeTimer = 0.85;
        z.bungeeTargetUid = undefined;
        this.emit({ type: 'steal', x: tx, y: ty, row: trow, text: ttype });
      }
    } else {
      z.fleeTimer = (z.fleeTimer ?? 0.85) - dt;
      if (z.fleeTimer <= 0) {
        z.dead = true;
        this.emit({ type: 'bungeeFlee', x: z.x, y: z.y, row: z.row });
      }
    }
  }

  private updateZombies(dt: number): void {
    const snapshot = [...this.zombies];
    for (const z of snapshot) {
      if (z.dead) continue;
      const def = this.zdef(z.type);
      if (!def) continue;
      z.anim += dt;

      if (z.slowTimer > 0) {
        z.slowTimer -= dt;
        if (z.slowTimer <= 0) { z.slowTimer = 0; z.slowFactor = 1; }
      }
      // 冻结与定身：完全停止移动、攻击与技能计时
      if (z.freezeTimer > 0) {
        z.freezeTimer -= dt;
        if (z.freezeTimer <= 0) z.freezeTimer = 0;
        else continue;
      }
      if (z.stunTimer > 0) {
        z.stunTimer -= dt;
        if (z.stunTimer <= 0) z.stunTimer = 0;
        else continue;
      }

      if (def.bungee) { this.updateBungee(z, def, dt); continue; }

      if ((z.landing ?? 0) > 0) {
        z.landing = (z.landing ?? 0) - dt;
        if (z.landing <= 0) {
          z.landing = 0;
          this.emit({ type: 'landing', x: z.x, y: z.y, row: z.row, text: z.type });
        }
        continue;
      }

      if (z.impWindup && z.impWindup > 0) {
        z.impWindup -= dt;
        if (z.impWindup <= 0) {
          z.impWindup = 0;
          this.gargThrowImp(z, def);
        }
        continue;
      }

      // 矿工：地下潜行，到最左侧后反向出土
      if (z.underground) {
        const slow = z.slowTimer > 0 ? z.slowFactor : 1;
        z.x -= z.baseSpeed * 2.0 * slow * dt;
        if (z.x <= DIG_EMERGE_X) {
          z.x = DIG_EMERGE_X;
          z.underground = false;
          z.dir = 1;
          z.emerging = 0.35;
          z.targetUid = undefined;
          this.emit({ type: 'digEmerge', x: z.x, y: z.y, row: z.row });
        }
        continue;
      }

      // 气球：飞行时无视植物与割草机
      if (z.flying) {
        z.x -= z.baseSpeed * dt;
        if (z.x <= HOUSE_X + 6) {
          this.finish('lost', 'house');
          return;
        }
        continue;
      }

      // 翻越动作
      if (z.vault) {
        const v = z.vault;
        v.t += dt / v.dur;
        const t = Math.min(1, v.t);
        z.x = v.fromX + (v.toX - v.fromX) * t;
        if (v.t >= 1) {
          z.x = v.toX;
          z.vault = undefined;
          if (def.jump === 'pole') { z.jumpLeft = 0; z.baseSpeed *= 0.78; }
          else if (def.jump === 'dolphin') { z.jumpLeft = 0; z.baseSpeed *= 0.48; }
          else if (def.jump === 'pogo') { z.jumpLeft = 999; }
          else { z.jumpLeft = 0; }
          this.emit({ type: 'landVault', x: z.x, y: z.y, row: z.row, text: def.jump ?? 'ladder' });
        }
        continue;
      }

      if (z.emerging && z.emerging > 0) {
        z.emerging -= dt;
        if (z.emerging <= 0) z.emerging = 0;
        else continue;
      }

      // 车辆（冰车）碾压沿途植物
      if (def.vehicle && z.vehicleHp > 0 && !z.vehicleBroken) {
        if (z.crushCooldown > 0) z.crushCooldown -= dt;
        else {
          let crushed = false;
          for (const p of [...this.plants]) {
            if (p.row !== z.row) continue;
            if (Math.abs(p.x - z.x) > CELL_W * 0.5) continue;
            const pd = PLANT_BY_ID[p.type];
            const dmg = pd?.crushDamage ?? 9999;
            this.damagePlant(p, dmg, 'crush');
            crushed = true;
          }
          if (crushed) {
            z.crushCooldown = 4.0;
            this.emit({ type: 'crush', x: z.x, y: z.y, row: z.row });
          }
        }
      }

      // 投篮车：在射程内停车投球
      if (def.catapult && this.updateCatapult(z, def, dt)) continue;

      // 找阻挡植物
      const blocker = this.findBlocker(z);
      if (blocker) {
        // 梯子僵尸：在无梯子的第一株阻挡植物上搭梯并翻越
        if (def.ladder && z.ladderCarried && !this.cellHasLadder(z.row, blocker.col)) {
          this.ladders.push({ row: z.row, col: blocker.col, x: this.cellX(blocker.col), y: this.rowY(z.row), age: 0 });
          z.ladderCarried = false;
          z.eating = false;
          z.targetUid = undefined;
          z.vault = { fromX: z.x, toX: blocker.px - 58, t: 0, dur: 0.75 };
          this.emit({ type: 'ladderPlace', x: blocker.px, y: this.rowY(z.row), row: z.row, col: blocker.col });
          continue;
        }

        // 撑杆跳 / 海豚跳 / 跳跳僵尸
        if (z.jumpLeft > 0 && def.jump) {
          if (blocker.blocksJump) {
            z.jumpLeft = 0;
            if (def.jump === 'pogo') {
              z.pogoBroken = true;
              z.baseSpeed = Math.min(z.baseSpeed, def.speed * 0.62);
            }
            this.emit({ type: 'jumpBlocked', x: blocker.px, y: this.rowY(z.row), row: z.row, text: def.jump });
          } else {
            z.eating = false;
            z.targetUid = undefined;
            z.vault = { fromX: z.x, toX: blocker.px - 58, t: 0, dur: def.jump === 'dolphin' ? 0.55 : 0.62 };
            this.emit({ type: 'vault', x: z.x, y: this.rowY(z.row), row: z.row, text: def.jump });
            continue;
          }
        }

        const target = this.plantByUid(blocker.uid);
        if (target) {
          z.eating = true;
          z.submergedNow = false;
          if (z.targetUid !== target.uid) {
            z.targetUid = target.uid;
            z.attackTimer = Math.min(0.35, def.biteInterval);
          }
          z.attackTimer -= dt;
          if (z.attackTimer <= 0) {
            z.attackTimer = def.biteInterval;
            const dmg = def.damage * (z.berserk && def.doubleDamageWhenBerserk ? 2 : 1);
            this.damagePlant(target, dmg, def.giant ? 'smash' : 'bite');
            this.emit({ type: def.giant ? 'smash' : 'bite', x: target.x, y: target.y, row: z.row, text: z.type });
          }
          this.checkGargThrow(z, def);
          continue;
        }
      }

      // 未接触植物：前进
      z.eating = false;
      z.targetUid = undefined;
      z.submergedNow = !!def.submerged;
      const speed = this.effectiveSpeed(z);
      z.x += z.dir * speed * dt;

      // 我是僵尸：走到最左侧吃掉脑子
      if (this.mode === 'izombie' && z.dir === -1 && z.x <= BRAIN_X + 20) {
        if (this.brains[z.row]) {
          this.brains[z.row] = false;
          this.emit({ type: 'brain', x: BRAIN_X, y: this.rowY(z.row), row: z.row });
        }
        z.dead = true;
        continue;
      }

      // 反向行走的僵尸（被磁力菇逼出的矿工）走出右侧后离场
      if (z.dir === 1 && z.x > LOGICAL_W + 130) {
        z.dead = true;
        this.emit({ type: 'leave', x: z.x, y: z.y, row: z.row });
        continue;
      }

      this.checkGargThrow(z, def);
    }
  }

  private effectiveSpeed(z: ZombieEntity): number {
    const def = this.zdef(z.type);
    if (!def) return 0;
    let f = 1;
    if (z.slowTimer > 0) f *= z.slowFactor;
    if (z.berserk && def.doubleDamageWhenBerserk) f *= 2.4;
    if (def.vehicle && z.vehicleBroken) f *= 0.65;
    return z.baseSpeed * f;
  }

  private checkGargThrow(z: ZombieEntity, def: ZombieDef): void {
    if (!def.throwImp || z.impThrown || (z.impWindup && z.impWindup > 0)) return;
    const threshold = def.throwThreshold ?? 0.5;
    if (z.hp <= z.maxHp * threshold) {
      z.impWindup = 0.7;
      z.eating = false;
      z.targetUid = undefined;
      this.emit({ type: 'gargWindup', x: z.x, y: z.y, row: z.row });
    }
  }

  private gargThrowImp(z: ZombieEntity, def: ZombieDef): void {
    const range = def.impColRange ?? [0, 2];
    const col = this.rng.int(range[0], range[1]);
    const tx = this.cellX(col) + 20;
    z.impThrown = true;
    const imp = this.spawnZombie('imp', z.row, tx, { landing: 0.55 });
    if (imp) imp.prevX = imp.x;
    this.emit({ type: 'throwImp', x: tx, y: z.y, row: z.row, text: 'imp' });
  }

  private updateCatapult(z: ZombieEntity, def: ZombieDef, dt: number): boolean {
    const range = def.throwRange ?? 430;
    let target: PlantEntity | null = null;
    for (const p of this.plants) {
      if (p.row !== z.row) continue;
      const pd = PLANT_BY_ID[p.type];
      if (pd?.walkOver) continue;
      const dx = z.x - p.x;
      if (dx < 24 || dx > range) continue;
      if (!target || p.x > target.x) target = p;
    }
    if (!target) { z.targetUid = undefined; return false; }
    const prev = z.targetUid;
    z.targetUid = target.uid;
    z.eating = false;
    if (prev !== target.uid) z.catapultTimer = Math.min(0.8, def.biteInterval);
    z.catapultTimer = (z.catapultTimer ?? 0.8) - dt;
    if (z.catapultTimer <= 0) {
      z.catapultTimer = def.biteInterval;
      const fromX = z.x - 20, fromY = this.rowY(z.row) - 78;
      this.enemyShots.push({
        uid: this.uid++, x: fromX, y: fromY, prevX: fromX, prevY: fromY, fromX, fromY,
        targetX: target.x, targetY: target.y - 8, targetUid: target.uid, t: 0, duration: 1.1, damage: def.damage,
      });
      this.emit({ type: 'catapult', x: z.x, y: z.y, row: z.row });
    }
    return true;
  }

  /** 当前格可被啃食/阻挡的防御层：南瓜头外壳 > 主植物 > 底座；地刺不阻挡 */
  private cellDefenders(row: number, col: number): PlantEntity[] {
    const out: PlantEntity[] = [];
    for (const layer of ['cover', 'main', 'support'] as const) {
      const p = this.plantAtLayer(row, col, layer);
      if (!p) continue;
      const pd = PLANT_BY_ID[p.type];
      if (pd?.walkOver) continue;
      out.push(p);
    }
    return out;
  }

  private findBlocker(z: ZombieEntity): BlockerInfo | null {
    const cols: number[] = [];
    if (z.dir === -1) for (let c = COLS - 1; c >= 0; c--) cols.push(c);
    else for (let c = 0; c < COLS; c++) cols.push(c);

    for (const col of cols) {
      // 已有梯子的格子：所有僵尸直接翻越，不触发战斗
      if (this.cellHasLadder(z.row, col)) continue;
      const defenders = this.cellDefenders(z.row, col);
      if (defenders.length === 0) continue;
      const px = this.cellX(col);
      const inReach = z.dir === -1
        ? z.x - 16 <= px + 32 && z.x >= px - 28
        : z.x + 16 >= px - 32 && z.x <= px + 28;
      if (!inReach) continue;
      const blocksJump = defenders.some((p) => !!PLANT_BY_ID[p.type]?.blocksJump);
      return { uid: defenders[0].uid, col, px, blocksJump };
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // 伤害、减速、冻结
  // -------------------------------------------------------------------------

  private canBeHitByStraight(z: ZombieEntity, antiAir: boolean): boolean {
    if (z.dead || z.bungeeFlee || z.underground || z.vault || (z.landing ?? 0) > 0) return false;
    const def = this.zdef(z.type);
    if (!def) return false;
    if (def.bungee) return true;
    if (z.flying) return antiAir;
    if (this.isSubmergedUntargetable(z)) return false;
    return true;
  }

  private canBeHitByLob(z: ZombieEntity): boolean {
    if (z.dead || z.bungeeFlee || z.underground || z.vault || (z.landing ?? 0) > 0) return false;
    const def = this.zdef(z.type);
    if (!def) return false;
    if (z.flying || def.bungee) return false;
    if (this.isSubmergedUntargetable(z)) return false;
    return true;
  }

  private isSubmergedUntargetable(z: ZombieEntity): boolean {
    return !!(this.zdef(z.type)?.submerged && z.submergedNow && !z.eating);
  }

  applySlow(z: ZombieEntity, slow: SlowSpec): void {
    if (z.dead) return;
    const def = this.zdef(z.type);
    if (!def || def.freezeImmune) return;
    // 不叠加：取最强（factor 最小），持续时间取最长（刷新）
    z.slowFactor = Math.min(z.slowTimer > 0 ? z.slowFactor : 1, slow.factor);
    z.slowTimer = Math.max(z.slowTimer, slow.duration);
  }

  freezeZombie(z: ZombieEntity, duration: number): boolean {
    if (z.dead) return false;
    const def = this.zdef(z.type);
    if (!def || def.freezeImmune) return false;
    z.freezeTimer = Math.max(z.freezeTimer, duration);
    return true;
  }

  private freezeAll(duration: number): void {
    for (const z of this.zombies) {
      if (z.dead || z.bungeeFlee) continue;
      this.freezeZombie(z, duration);
    }
  }

  stunZombie(z: ZombieEntity, duration: number): void {
    if (z.dead) return;
    z.stunTimer = Math.max(z.stunTimer, duration);
  }

  private blowAwayBalloons(): void {
    for (const z of [...this.zombies]) {
      if (z.dead) continue;
      const def = this.zdef(z.type);
      if (def?.flying && z.flying) {
        // 三叶草直接吹走气球僵尸
        this.killZombie(z, { instant: true, eventType: 'blowAway' });
        this.emit({ type: 'blown', x: z.x, y: z.y, row: z.row });
      }
    }
  }

  private onArmorBroken(z: ZombieEntity): void {
    const def = this.zdef(z.type);
    this.emit({ type: 'armorBreak', x: z.x, y: z.y, row: z.row, text: z.armorType });
    if (def?.doubleDamageWhenBerserk) {
      z.berserk = true;
      this.emit({ type: 'berserk', x: z.x, y: z.y, row: z.row });
    }
  }

  private breakVehicle(z: ZombieEntity): void {
    if (z.vehicleBroken) return;
    z.vehicleBroken = true;
    z.vehicleHp = 0;
    this.emit({ type: 'vehicleBreak', x: z.x, y: z.y, row: z.row });
  }

  private damageVehicle(z: ZombieEntity, amount: number, _fromX?: number): void {
    if (z.dead || z.vehicleBroken || z.vehicleHp <= 0) return;
    z.vehicleHp -= amount;
    if (z.vehicleHp <= 0) this.breakVehicle(z);
  }

  private damageZombie(z: ZombieEntity, amount: number, source: DamageSource): void {
    if (z.dead || z.bungeeFlee || z.underground) return;
    const def = this.zdef(z.type);
    if (!def) return;

    // 气球：需要防空/爆炸/范围伤害才能击破；击破后落地继续行走
    if (def.flying && z.flying) {
      const canPop = source.kind === 'explosion' || source.kind === 'splash' || source.kind === 'blover' || !!source.antiAir;
      if (!canPop) return;
      z.flying = false;
      z.balloonPopped = true;
      z.baseSpeed = 17;
      z.freezeTimer = 0;
      z.stunTimer = 0;
      z.y = this.rowY(z.row);
      this.emit({ type: 'pop', x: z.x, y: z.y, row: z.row });
      return;
    }

    // 冰车：先打车辆；地刺的 body 伤害走下面，车辆伤害由地刺单独结算
    if (def.vehicle && z.vehicleHp > 0 && !z.vehicleBroken && source.kind !== 'spike') {
      z.vehicleHp -= amount;
      if (z.vehicleHp > 0) return;
      amount = -z.vehicleHp;
      this.breakVehicle(z);
      if (amount <= 0) return;
    }

    // 护甲：铁栅门只挡直线/地刺，抛投与溅射绕过
    if (z.armor > 0) {
      const bypass = z.armorType === 'screen' && (source.kind === 'lob' || source.kind === 'splash');
      if (!bypass) {
        const absorbed = Math.min(z.armor, amount);
        z.armor -= absorbed;
        amount -= absorbed;
        if (z.armor <= 1e-9) {
          z.armor = 0;
          this.onArmorBroken(z);
        }
        if (amount <= 1e-9) return;
      }
    }

    z.hp -= amount;
    if (z.hp <= 0) this.killZombie(z, { eventType: 'die' });
  }

  private killZombie(z: ZombieEntity, opts: { instant?: boolean; count?: boolean; eventType?: string } = {}): void {
    if (z.dead) return;
    z.dead = true;
    z.hp = 0;
    if (opts.count !== false) this.stats.kills++;
    this.emit({ type: 'zombieDie', x: z.x, y: z.y, row: z.row, text: opts.eventType ?? z.type, value: z.uid });
  }

  // -------------------------------------------------------------------------
  // 割草机 / 危险判定
  // -------------------------------------------------------------------------

  private updateMowers(dt: number): void {
    for (const m of this.mowers) {
      if (!m.active) continue;
      m.prevX = m.x;
      m.x += 560 * dt;
      for (const z of [...this.zombies]) {
        if (z.dead || z.row !== m.row) continue;
        const def = this.zdef(z.type);
        if (!def) continue;
        if (z.underground || z.flying || def.bungee || (z.landing ?? 0) > 0) continue;
        if (Math.abs(z.x - m.x) <= 54) {
          this.killZombie(z, { instant: true, eventType: 'mower' });
        }
      }
      if (m.x > LOGICAL_W + 80) m.active = false;
    }
  }

  private updateDanger(): void {
    for (const z of this.zombies) {
      if (z.dead) continue;
      const def = this.zdef(z.type);
      if (!def) continue;
      if (def.bungee || z.underground || z.flying || (z.landing ?? 0) > 0 || z.dir !== -1 || z.vault) continue;
      // 僵尸已进入房屋：该行没有可用割草机（或割草机已开走）即失败
      if (z.x <= HOUSE_X) {
        this.finish('lost', 'house');
        return;
      }
      if (z.x <= MOWER_TRIGGER_X) {
        const m = this.mowers.find((mw) => mw.row === z.row);
        if (m && m.available && !m.active) {
          m.available = false;
          m.used = true;
          m.active = true;
          m.prevX = m.x;
          this.emit({ type: 'mower', x: m.x, y: m.y, row: m.row });
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 波次、墓碑、陶罐
  // -------------------------------------------------------------------------

  getWave(index: number): WaveDef | null {
    if (this.mode === 'endless') return generateEndlessWave(this.endlessNextWave + index, this.seed);
    return this.waves[index] ?? null;
  }

  private resolveRows(group: SpawnGroup): number[] {
    const def = this.zdef(group.type);
    const all = Array.from({ length: this.rows }, (_, i) => i);
    const land = all.filter((r) => !this.isWaterRow(r));
    const pool = [...this.waterRows];
    let allowed: number[];
    if (typeof group.row === 'number') {
      allowed = this.inBounds(Math.round(group.row), 0) ? [Math.round(group.row)] : all;
    } else if (group.row === 'pool') {
      allowed = pool.length ? pool : all;
    } else if (group.row === 'land') {
      allowed = land.length ? land : all;
    } else {
      if (def?.poolOnly && pool.length) allowed = pool;
      else if (pool.length && land.length) allowed = land;
      else allowed = all;
    }
    const seq: number[] = [];
    while (seq.length < group.count) {
      const shuffled = this.rng.shuffle([...allowed]);
      for (const r of shuffled) {
        seq.push(r);
        if (seq.length >= group.count) break;
      }
    }
    return seq;
  }

  private launchWave(index: number, wave: WaveDef): void {
    this.waveIndex = index;
    this.waveTimer = 0;
    this.currentWave = this.mode === 'endless' ? this.endlessNextWave + index : index + 1;
    if (this.mode === 'endless') {
      this.bestWave = Math.max(this.bestWave, this.currentWave);
      if (this.endless) this.endless.bestWave = this.bestWave;
    }
    let t = 0;
    const items: SpawnQueueItem[] = [];
    for (const group of wave.spawns) {
      const rows = this.resolveRows(group);
      for (let i = 0; i < group.count; i++) {
        t += wave.huge ? 0.34 : 0.28;
        items.push({ type: group.type, row: rows[i], delay: t });
      }
    }
    this.spawnQueue.push(...items);
    const kind = wave.huge ? 'huge' : wave.flag ? 'flag' : 'normal';
    this.emit({ type: 'wave', value: this.currentWave, row: kind === 'huge' ? 2 : kind === 'flag' ? 1 : 0, text: kind });
    if (wave.huge) this.setBanner('一大波僵尸正在接近！', 'A huge wave of zombies is approaching!', 'huge', 3.2);
    else if (wave.flag) this.setBanner(`第 ${this.currentWave} 波来袭！`, `Wave ${this.currentWave} incoming!`, 'wave', 2.2);
    else if (index === 0) this.setBanner(`第 ${this.currentWave} 波`, `Wave ${this.currentWave}`, 'info', 1.8);
  }

  setBanner(zh: string, en: string, kind: BannerState['kind'], duration: number): void {
    this.banner = { zh, en, kind, timer: duration, duration };
  }

  private updateWaves(dt: number): void {
    if (this.mode === 'vasebreaker' || this.mode === 'izombie') return;

    if (this.spawnQueue.length > 0) {
      const head = this.spawnQueue[0];
      head.delay -= dt;
      if (head.delay <= 0 && this.activeZombies() < this.level.maxAlive) {
        this.spawnQueue.shift();
        if (head.type === 'bungee') this.spawnBungee();
        else this.spawnZombie(head.type, head.row, ZOMBIE_SPAWN_X);
      }
    }

    const nextIndex = this.waveIndex + 1;
    const next = this.getWave(nextIndex);
    if (!next) return;
    this.waveTimer += dt;
    if (this.waveTimer < next.delay) return;
    if (this.waveIndex >= 0) {
      // 大波分批入场：上一波队列未放完或同屏达到上限时，下一波等待
      if (this.spawnQueue.length > 0) return;
      if (this.activeZombies() >= this.level.maxAlive) return;
    }
    this.launchWave(nextIndex, next);
  }

  private spawnRandomGrave(): boolean {
    const candidates: { row: number; col: number }[] = [];
    for (let r = 0; r < this.rows; r++) {
      if (this.isWaterRow(r)) continue;
      for (let c = 2; c <= 7; c++) {
        if (this.graveAt(r, c) || this.plantsAt(r, c).length > 0) continue;
        candidates.push({ row: r, col: c });
      }
    }
    if (candidates.length === 0) return false;
    const pick = this.rng.pick(candidates);
    this.graves.push({ row: pick.row, col: pick.col, x: this.cellX(pick.col), y: this.cellY(pick.row), age: 0 });
    this.emit({ type: 'graveSpawn', x: this.cellX(pick.col), y: this.cellY(pick.row), row: pick.row, col: pick.col });
    return true;
  }

  private updateGraves(dt: number): void {
    const every = this.level.graveEvery;
    if (!(every > 0) || this.level.maxGraves <= 0) return;
    this.graveTimer -= dt;
    if (this.graveTimer <= 0) {
      this.graveTimer = every;
      if (this.graves.length < this.level.maxGraves) this.spawnRandomGrave();
    }
  }

  private updateVases(dt: number): void {
    for (const v of this.vases) {
      v.anim += dt;
      if (v.broken) v.breakTimer -= dt;
    }
    this.vases = this.vases.filter((v) => !(v.broken && v.breakTimer <= 0));
  }

  // -------------------------------------------------------------------------
  // 解谜操作
  // -------------------------------------------------------------------------

  breakVaseAt(row: number, col: number): PlaceResult {
    if (this.mode !== 'vasebreaker') return { ok: false, reason: 'no-target' };
    if (!this.inBounds(row, col)) return { ok: false, reason: 'out-of-bounds' };
    const v = this.vases.find((x) => !x.broken && x.row === row && x.col === col);
    if (!v) return { ok: false, reason: 'no-target' };
    v.broken = true;
    v.breakTimer = 0.28;
    if (v.content.kind === 'plant') {
      const p = this.addPlantEntity(v.content.type, row, col);
      this.stats.plantsPlanted++;
      this.plantedByType[p.type] = (this.plantedByType[p.type] ?? 0) + 1;
      this.emit({ type: 'vase', x: v.x, y: v.y, row, col, text: p.type });
      this.emit({ type: 'plant', x: p.x, y: p.y, row, col, text: p.type });
    } else {
      // 陶罐里的僵尸从右侧边界入场，让已开出的植物有反应距离（本作对破罐者的明确规则）
      const z = this.spawnZombie(v.content.type, row, ZOMBIE_SPAWN_X);
      if (z) z.prevX = z.x;
      this.emit({ type: 'vase', x: v.x, y: v.y, row, col, text: 'zombie:' + v.content.type });
    }
    return { ok: true, reason: 'ok' };
  }

  summonZombie(type: string, row: number, col: number): PlaceResult {
    if (this.mode !== 'izombie') return { ok: false, reason: 'no-card' };
    const card = this.summonCards.find((c) => c.type === type);
    if (!card || card.count <= 0) return { ok: false, reason: 'no-card' };
    if (!this.inBounds(row, col)) return { ok: false, reason: 'out-of-bounds' };
    // 我是僵尸：僵尸只能部署在右侧 3 列（第 7–9 列），给植物留出反应距离
    if (col < IZ_DEPLOY_MIN_COL) return { ok: false, reason: 'invalid-cell' };
    if (card.cooldownLeft > 1e-6) return { ok: false, reason: 'cooldown' };
    if (this.zombieSun + 1e-6 < card.cost) return { ok: false, reason: 'sun' };
    card.count--;
    card.cooldownLeft = card.cooldown;
    this.zombieSun -= card.cost;
    const x = this.cellX(col) + 22;
    this.spawnZombie(type, row, x);
    this.emit({ type: 'summon', x, y: this.rowY(row), row, col, text: type });
    return { ok: true, reason: 'ok' };
  }

  // -------------------------------------------------------------------------
  // 玉米加农炮（手动落点）
  // -------------------------------------------------------------------------

  canFireCorn(uid: number, row: number, col: number): PlaceResult {
    const p = this.plantByUid(uid);
    if (!p || p.type !== 'corncannon') return { ok: false, reason: 'no-target' };
    if (!p.loaded) return { ok: false, reason: 'not-loaded' };
    const def = PLANT_BY_ID[p.type];
    if (!this.inBounds(row, col)) return { ok: false, reason: 'out-of-bounds' };
    const dx = this.cellX(col) - p.x;
    if (dx < (def.minRange ?? 210) - 0.5) return { ok: false, reason: 'too-close' };
    return { ok: true, reason: 'ok' };
  }

  fireCorn(uid: number, row: number, col: number): PlaceResult {
    const chk = this.canFireCorn(uid, row, col);
    if (!chk.ok) return chk;
    const p = this.plantByUid(uid);
    if (!p) return { ok: false, reason: 'no-target' };
    const def = PLANT_BY_ID[p.type];
    p.loaded = false;
    p.timer = def.reloadTime ?? 20;
    p.anim = 0;
    const cx = this.cellX(col), cy = this.rowY(row);
    for (const z of [...this.zombies]) {
      if (z.dead || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0) continue;
      if (Math.abs(z.row - row) > 1) continue;
      if (Math.abs(z.x - cx) > CELL_W + 16) continue;
      this.damageZombie(z, def.damage ?? 1800, { kind: 'explosion', fromX: cx });
    }
    this.emit({ type: 'cannonFire', x: p.x, y: p.y, row: p.row, col: p.col });
    this.emit({ type: 'explosion', x: cx, y: cy, row, col, text: 'cannon', value: CELL_W + 16 });
    return { ok: true, reason: 'ok' };
  }

  // -------------------------------------------------------------------------
  // 教学提示与结束判定
  // -------------------------------------------------------------------------

  private updateTutorial(): void {
    if (!this.tutorial || this.tutorial.done) return;
    let guard = 0;
    while (this.tutorial && !this.tutorial.done && guard++ < 12) {
      const step = this.tutorial.steps[this.tutorial.index];
      if (!step) { this.tutorial.done = true; break; }
      let cur = 0;
      if (step.done === 'collectSun') cur = this.sunCollections;
      else if (step.done === 'plant') cur = this.plantedByType[step.target ?? ''] ?? 0;
      else if (step.done === 'kill') cur = this.stats.kills;
      if (cur < (step.count ?? 1)) break;
      this.tutorial.index++;
      if (this.tutorial.index >= this.tutorial.steps.length) this.tutorial.done = true;
      this.emit({ type: 'tutorial', value: this.tutorial.index });
    }
  }

  getTutorialStep(): TutorialStepDef | null {
    if (!this.tutorial || this.tutorial.done) return null;
    return this.tutorial.steps[this.tutorial.index] ?? null;
  }

  private checkEnd(): void {
    if (this.outcome !== 'playing') return;
    if (this.mode === 'izombie') {
      if (this.brains.every((b) => !b)) {
        this.finish('won', 'brains');
        return;
      }
      if (this.zombies.length === 0) {
        const canContinue = this.summonCards.some((c) => c.count > 0 && c.cost <= this.zombieSun + 1e-6);
        if (!canContinue) this.finish('lost', 'budget');
      }
      return;
    }
    if (this.mode === 'vasebreaker') {
      if (this.zombies.length === 0 && this.vases.every((v) => v.broken)) this.finish('won', 'vases');
      return;
    }
    if (this.mode === 'endless') return;
    if (this.waveIndex + 1 >= this.totalWaves && this.spawnQueue.length === 0 && this.zombies.length === 0) {
      this.finish('won', 'waves');
    }
  }

  private finish(outcome: 'won' | 'lost', reason: GameOverResult['reason']): void {
    if (this.outcome !== 'playing') return;
    this.outcome = outcome;
    this.endReason = reason;
    this.stats.time = this.time;
    this.emit({ type: outcome === 'won' ? 'win' : 'lose', text: reason, value: this.currentWave });
  }

  getResult(): GameOverResult {
    return {
      outcome: this.outcome === 'won' ? 'won' : 'lost',
      reason: this.endReason,
      stats: { ...this.stats, time: this.time },
      wave: this.currentWave,
      totalWaves: this.mode === 'endless' ? this.currentWave : this.totalWaves === Infinity ? this.currentWave : this.totalWaves,
    };
  }

  /** 解谜“撤销”用的完整逻辑快照（不含渲染/音频）；RNG 状态单独保存 */
  snapshot(): string {
    const { rng, events, ...rest } = this;
    return JSON.stringify({ ...rest, _rngState: rng.state });
  }

  restore(snap: string): void {
    const data = JSON.parse(snap) as Record<string, unknown> & { _rngState?: number };
    const rngState = data._rngState ?? 1;
    delete data._rngState;
    Object.assign(this, data);
    this.rng = new RNG(1);
    this.rng.state = rngState >>> 0;
    this.events = [];
  }
}

/** 空波次关卡（解谜模式不使用波次） */
export function emptyLevel(partial: Partial<LevelDef> & Pick<LevelDef, 'id' | 'name' | 'nameEn' | 'scene'>): LevelDef {
  return {
    key: `custom-${partial.id}`, world: 0, startSun: 0, skySunInterval: 0, skySunFirst: 0, maxAlive: 20, slots: 0,
    cards: [], forced: [], recommended: [], waves: [], graves: [], graveEvery: 0, maxGraves: 0, introZombies: [],
    ...partial,
  };
}

export function makeVaseLevel(def: VasebreakerDef): LevelDef {
  return emptyLevel({
    id: 8000 + (def.seed % 1000), name: def.name, nameEn: def.nameEn, scene: def.scene, startSun: def.startSun,
    skySunInterval: 0, skySunFirst: 0, maxAlive: 20, hint: def.desc, hintEn: def.descEn,
  });
}

export function makeIZombieLevel(def: IZombieDef): LevelDef {
  return emptyLevel({
    id: 8100 + (def.seed % 1000), name: def.name, nameEn: def.nameEn, scene: def.scene, startSun: 0,
    skySunInterval: 0, skySunFirst: 0, maxAlive: 20, hint: def.desc, hintEn: def.descEn,
  });
}

/** 无尽模式使用统一配置，关卡对象仅承载场景/经济等固定项 */
export function makeEndlessLevel(): LevelDef {
  return emptyLevel({
    id: 9900, name: '生存无尽', nameEn: 'Survival Endless', scene: ENDLESS.scene, startSun: ENDLESS.startSun,
    skySunInterval: ENDLESS.skySunInterval, skySunFirst: ENDLESS.skySunFirst, maxAlive: ENDLESS.maxAlive,
    slots: ENDLESS.slots, cards: [...ENDLESS.cardPool], forced: [], recommended: [...ENDLESS.defaultDeck],
    hint: '无尽尸潮会越来越强。每 5 波是大波，巨人、飞贼与气球都会登场。',
    hintEn: 'Endless waves keep escalating. Every 5th wave is a huge wave with giants, bungees, and balloons.',
  });
}

export { ENDLESS };
export type { Quality };
