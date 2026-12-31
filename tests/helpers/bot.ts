import { GameEngine, IZ_DEPLOY_MIN_COL, ENDLESS } from '../../src/engine/engine';
import { PLANT_BY_ID } from '../../src/data/plants';
import { ZOMBIE_BY_ID } from '../../src/data/zombies';
import { BOARD_X, CELL_W, COLS, type LevelDef, type ZombieEntity } from '../../src/engine/types';

/**
 * 自动化测试/平衡机器人：只通过引擎公开接口操作，不修改内部状态。
 * 它代表一个“稳健但不极限操作”的普通玩家，用来验证关卡可通、经济曲线合理与无尽稳定性。
 */

const PRODUCERS = ['sunflower', 'twinsunflower', 'sunshroom'];
const ATTACK_ORDER = ['wintermelon', 'melon', 'kernel', 'cabbage', 'snowpea', 'repeater', 'peashooter', 'cactus', 'threepeater', 'gatling'];
const CANNON_PREF: Record<number, number[]> = { 5: [1, 3, 0, 2, 4], 6: [1, 4, 0, 5, 2, 3] };
const GLOOM_PREF: Record<number, number[]> = { 5: [2, 1, 3, 0, 4], 6: [2, 3, 1, 4, 0, 5] };
const GLOOM_COLS = [4, 3, 5, 2, 1, 6];
const ATTACK_COLS = [2, 3, 4, 5, 1];
const PRODUCER_COLS = [0, 1];

function zombieWeight(z: ZombieEntity): number {
  if (z.dead) return 0;
  switch (z.type) {
    case 'gargantuar': return 10;
    case 'zomboni': return z.vehicleBroken ? 2.5 : 4;
    case 'football': return 3;
    case 'bucket': return 2.4;
    case 'screen': return 2.2;
    case 'catapult': return 2.5;
    case 'bungee': return 3.2;
    case 'imp': return 0.7;
    case 'balloon': return 0.9;
    case 'newspaper': return 1.6;
    case 'jack': return 1.8;
    case 'ladder': return 1.7;
    case 'digger': return 1.6;
    case 'pole': return 1.4;
    case 'cone': return 1.5;
    case 'dolphin': return 1.6;
    case 'snorkel': return 1.2;
    default: return 1;
  }
}

export interface BotOptions {
  /** 允许额外等待的最长时间（秒） */
  maxTime?: number;
}

export class Bot {
  private lastSlot = -1;
  private acted = 0;
  log: string[] = [];

  onBattle: boolean;
  constructor(onBattle = true) { this.onBattle = onBattle; }

  tick(engine: GameEngine, _dt: number): void {
    const slot = Math.floor(engine.time / 0.2);
    if (slot !== this.lastSlot) {
      this.lastSlot = slot;
      if (this.onBattle) this.act(engine);
    }
  }

  // ------------------------------------------------------------------
  // 通用种植辅助
  // ------------------------------------------------------------------

  private has(engine: GameEngine, type: string): boolean {
    return engine.deck.includes(type);
  }

  private baseType(engine: GameEngine, row: number): string | null {
    if (engine.scene.roof) return 'flowerpot';
    if (engine.isWaterRow(row)) return 'lilypad';
    return null;
  }

  /** 在指定格种下植物；必要时先自动补花盆/睡莲；reserve 表示账户里必须保留的阳光 */
  private tryPlant(engine: GameEngine, type: string, row: number, col: number, reserve = 0): boolean {
    const def = PLANT_BY_ID[type];
    if (!def || !engine.deck.includes(type)) return false;
    if (!engine.inBounds(row, col)) return false;
    if (!engine.isCardReady(type)) return false;

    let base: string | null = null;
    if (type !== 'flowerpot' && type !== 'lilypad' && type !== 'coffee' && type !== 'gravebuster') {
      const hasSupport = !!engine.plantAtLayer(row, col, 'support');
      if (!hasSupport) base = this.baseType(engine, row);
    }
    let extra = 0;
    if (base) {
      const bdef = PLANT_BY_ID[base];
      if (!bdef || !this.has(engine, base) || !engine.isCardReady(base)) return false;
      if (!engine.checkPlacement(base, row, col).ok) return false;
      extra = bdef.cost;
    }
    if (engine.sun < def.cost + extra + reserve) return false;

    if (base) {
      const r = engine.plant(base, row, col);
      if (!r.ok) return false;
    }
    const res = engine.plant(type, row, col);
    return res.ok;
  }

  /** 找到该行可种主植物的空位（无主植物、无墓碑；可在已有花盆/睡莲上直接种） */
  private findCell(engine: GameEngine, row: number, cols: number[], avoidCover = false): number | null {
    const cands: number[] = [];
    for (const c of cols) {
      if (!engine.inBounds(row, c)) continue;
      if (engine.plantAtLayer(row, c, 'main')) continue;
      if (engine.graveAt(row, c)) continue;
      if (avoidCover && engine.plantAtLayer(row, c, 'cover')) continue;
      cands.push(c);
    }
    if (cands.length === 0) return null;
    // 已有底座（花盆/睡莲）的格子优先，省阳光也省冷却
    cands.sort((a, b) => Number(!!engine.plantAtLayer(row, b, 'support')) - Number(!!engine.plantAtLayer(row, a, 'support')));
    return cands[0];
  }

  private count(engine: GameEngine, types: string[], row?: number): number {
    return engine.plants.filter((p) => types.includes(p.type) && (row === undefined || p.row === row)).length;
  }

  private isLaneAttacker(type: string): boolean {
    const d = PLANT_BY_ID[type];
    if (!d) return false;
    if (type === 'corncannon' || type === 'cattail') return false;
    if (d.category === 'shooter' || d.category === 'lobber') return true;
    return type === 'gloom';
  }

  private laneAttackers(engine: GameEngine, row: number): number {
    return engine.plants.filter((p) => p.row === row && this.isLaneAttacker(p.type)).length;
  }

  private attackerCost(engine: GameEngine, type: string, row: number): number {
    const def = PLANT_BY_ID[type];
    if (!def) return Infinity;
    let cost = def.cost;
    if (!engine.plantAtLayer(row, 2, 'support') && this.baseType(engine, row)) {
      const b = PLANT_BY_ID[this.baseType(engine, row)!];
      cost += b?.cost ?? 0;
    }
    return cost;
  }

  private cannonTarget(engine: GameEngine): number {
    if (engine.mode === 'endless') return 3;
    if (engine.mode === 'minigame') return 2;
    return engine.level.id >= 28 ? 2 : 1;
  }

  private cattailTarget(engine: GameEngine): number {
    if (engine.waterRows.length === 0) return 0;
    if (engine.mode === 'endless' || engine.level.id >= 28) return 3;
    return 2;
  }

  // ------------------------------------------------------------------
  // 主决策
  // ------------------------------------------------------------------

  act(engine: GameEngine): void {
    if (engine.outcome !== 'playing') return;
    this.fireCannons(engine);
    if (this.wakeSleeping(engine)) return;
    if (this.emergency(engine)) return;

    const producerCount = this.count(engine, PRODUCERS);
    const hasCannon = this.has(engine, 'corncannon');
    const cannonCount = this.count(engine, ['corncannon']);
    // 无尽：先把香蒲与范围投手（西瓜/冰西瓜）铺好，再允许花 500 阳光起玉米加农炮
    const cannonGoal = engine.mode === 'endless'
      ? (this.count(engine, ['melon', 'wintermelon']) >= 2 && this.count(engine, ['cattail']) >= 2 ? this.cannonTarget(engine) : 0)
      : this.cannonTarget(engine);
    const cannonCost = 500 + (engine.scene.roof ? 25 : 0);
    const lanes = Array.from({ length: engine.rows }, (_, r) => r);
    const allCovered = lanes.every((r) => this.laneAttackers(engine, r) > 0);
    const threatened = lanes
      .filter((r) => engine.zombies.some((z) => !z.dead && z.row === r && !z.underground && z.x < 1120))
      .sort((a, b) => this.rowThreatX(engine, a) - this.rowThreatX(engine, b));
    const producerTarget = engine.mode === 'endless' ? 6 : Math.min(8, engine.rows + (this.has(engine, 'twinsunflower') ? 1 : 0));
    const hasWallCard = this.has(engine, 'wallnut') || this.has(engine, 'tallnut');
    const wallsPlaced = this.count(engine, ['wallnut', 'tallnut']);
    const cannonReadyPhase = allCovered && producerCount >= producerTarget && (!hasWallCard || wallsPlaced >= Math.min(2, engine.rows));

    // 经济早期目标：无论有没有僵尸威胁，先把生产铺到 4 个（有僵尸的无输出行已在上面优先补防）
    const earlyTarget = Math.min(4, producerTarget);

    // 水路空行：需要先攒够“睡莲 + 最便宜的输出”；攒钱期间暂停可选的强化消费
    const waterNeedsCover = this.has(engine, 'lilypad') && engine.waterRows.some((r) => this.laneAttackers(engine, r) === 0);
    const waterCoverCost = waterNeedsCover ? this.waterCoverCost(engine) : 0;

    // 1) 最优先：有僵尸且完全没有输出的行，立刻补输出；水路无处可退，优先于陆路处理
    const threatenedWaterFirst = [...threatened].sort((a, b) => Number(!engine.isWaterRow(a)) - Number(!engine.isWaterRow(b)));
    for (const r of threatenedWaterFirst) {
      if (this.laneAttackers(engine, r) === 0 && this.tryAttackerForRow(engine, r)) return;
    }

    // 2) 开局经济：先把前两个生产植物种下，避免把起始阳光全部砸进防线导致经济崩盘
    if (producerCount < 2) {
      if (this.tryProducer(engine)) return;
    }

    // 3) 水路空行的日常补防：至少有两个生产者后，攒够就补
    if (waterNeedsCover && producerCount >= 2 && engine.sun >= waterCoverCost) {
      for (const r of engine.waterRows) {
        if (this.laneAttackers(engine, r) === 0 && this.tryAttackerForRow(engine, r)) return;
      }
    }

    // 4) 玉米加农炮的攒钱阶段：经济与基础防线就绪后，停止可选消费，只处理紧急情况/空行
    const savingForCannon = hasCannon && cannonCount < cannonGoal && cannonReadyPhase && engine.sun < cannonCost;
    if (savingForCannon && !waterNeedsCover) {
      for (const r of lanes) {
        if (this.laneAttackers(engine, r) === 0 && this.tryAttackerForRow(engine, r)) return;
      }
      return;
    }

    // 5) 阳光够就直接起炮
    if (hasCannon && cannonCount < cannonGoal && engine.sun >= cannonCost) {
      if (this.tryCannon(engine)) return;
    }

    // 6) 早期经济：把生产铺到 4 个；但水路还没覆盖时先攒水路预算
    if (!waterNeedsCover && producerCount < earlyTarget && this.tryProducer(engine)) return;

    // 7) 补齐没有输出的行（包括陆路空行与屋顶需要花盆的行）；前两个生产者就位前不铺防线
    if (!allCovered && producerCount >= 2) {
      if (this.tryLaneAttacker(engine, true)) return;
      if (this.tryCattail(engine)) return;
    }

    // 8) 有僵尸且只有一个输出的行，补到 2 个输出（集中火力而不是每行摊一个）；攒水路预算时不抢钱
    // 无尽模式所有行都有输出后不再逐个补第二发豌豆，把钱留给香蒲/冰西瓜/玉米炮
    if (!(engine.mode === 'endless' && allCovered) && (!waterNeedsCover || engine.sun >= waterCoverCost)) {
      for (const r of threatened) {
        if (this.laneAttackers(engine, r) === 1 && this.tryAttackerForRow(engine, r)) return;
      }
    }

    // 9) 水路空行还没补上：不再进行可选强化，先攒够（睡莲 + 输出）
    if (waterNeedsCover && (producerCount < 2 || engine.sun < waterCoverCost)) {
      return;
    }

    // 10) 阳光宽裕时把经济补满到目标
    if (producerCount < producerTarget && engine.sun >= 100 && this.tryProducer(engine)) return;

    // 10.5) 重火力攒钱：所有行已有输出、经济达标后，与其继续补廉价射手，不如攒一发范围/减速重火力
    const heavy = this.heavyPreference(engine);
    const heavyCost = heavy ? PLANT_BY_ID[heavy].cost : 0;
    // 空防行只要还有割草机兜底，就可以先攒重火力，不急着拿廉价射手去填
    const safeToSave = allCovered || lanes.every(
      (r) => this.laneAttackers(engine, r) > 0 || engine.mowers.some((m) => m.row === r && m.available && !m.active),
    );
    const saveProducerGoal = engine.mode === 'endless' ? producerTarget : earlyTarget;
    // 无尽：若某行只有 1 个输出且僵尸已逼近到 760 以内，先不攒重火力，优先补墙/补输出
    const underPressure = engine.mode === 'endless'
      && threatened.some((r) => this.laneAttackers(engine, r) <= 1 && this.rowThreatX(engine, r) < 760);
    if (heavy && safeToSave && !underPressure && producerCount >= saveProducerGoal && engine.sun < heavyCost) {
      if (this.tryCattail(engine)) return;
      if (this.tryWall(engine)) return;
      return;
    }

    // 11) 先补基础防御墙，再考虑升级火力
    if (this.tryWall(engine)) return;
    if (hasCannon && cannonCount < cannonGoal) {
      if (this.tryCannon(engine)) return;
      // 满足攒炮条件就等待；否则继续把防线补齐
      if (cannonReadyPhase) return;
    }

    // 12) 常规强化顺序
    if (this.tryCattail(engine)) return;
    if (this.tryGloom(engine)) return;
    if (this.tryLaneAttacker(engine, false)) return;
    if (this.tryPotatoMine(engine)) return;
    if (this.tryPumpkin(engine)) return;
    if (this.trySpikes(engine)) return;
    if (this.tryExtraAttacker(engine)) return;
    // 13) 局面空闲且阳光充裕时，继续补经济
    if (allCovered && producerCount < producerTarget && engine.sun >= 200 && this.tryProducer(engine)) return;
    this.acted++;
  }

  /** 当前值得攒钱购买的范围/减速重火力（有冬爪时优先冬爪） */
  private heavyPreference(engine: GameEngine): string | null {
    if (engine.mode === 'endless') {
      // 无尽：先补两门较便宜的西瓜投手撑住范围输出，再攒冰西瓜升级
      if (this.has(engine, 'melon') && this.count(engine, ['melon']) < 2) return 'melon';
      if (this.has(engine, 'wintermelon')) return 'wintermelon';
      if (this.has(engine, 'melon')) return 'melon';
      return null;
    }
    if (this.has(engine, 'wintermelon')) return 'wintermelon';
    if (this.has(engine, 'melon')) return 'melon';
    return null;
  }

  private rowThreatX(engine: GameEngine, row: number): number {
    let min = Infinity;
    for (const z of engine.zombies) if (!z.dead && z.row === row && !z.underground) min = Math.min(min, z.x);
    return min;
  }

  // ------------------------------------------------------------------
  // 具体策略
  // ------------------------------------------------------------------

  private wakeSleeping(engine: GameEngine): boolean {
    if (!this.has(engine, 'coffee') || !engine.isCardReady('coffee')) return false;
    const cost = PLANT_BY_ID['coffee']?.cost ?? 75;
    if (engine.sun < cost) return false;
    for (const p of engine.plants) {
      if (!p.sleeping) continue;
      const res = engine.plant('coffee', p.row, p.col);
      if (res.ok) {
        this.log.push(`t=${engine.time.toFixed(1)} wake ${p.type} @${p.row},${p.col}`);
        return true;
      }
    }
    return false;
  }

  private tryProducer(engine: GameEngine): boolean {
    const deck = engine.deck;
    const present = PRODUCERS.filter((t) => deck.includes(t));
    if (present.length === 0) return false;
    const count = this.count(engine, PRODUCERS);
    const target = Math.min(8, engine.rows + (deck.includes('twinsunflower') ? 1 : 0));
    if (count >= target) return false;

    const nonNight = !engine.scene.night;
    const candidates: string[] = [];
    if (nonNight) {
      if (count < 2) {
        if (deck.includes('sunflower')) candidates.push('sunflower');
        if (deck.includes('twinsunflower')) candidates.push('twinsunflower');
      } else {
        if (deck.includes('twinsunflower')) candidates.push('twinsunflower');
        if (deck.includes('sunflower')) candidates.push('sunflower');
        if (deck.includes('coffee') && deck.includes('sunshroom')) candidates.push('sunshroom');
      }
    } else {
      if (count < 2 && deck.includes('sunshroom')) candidates.push('sunshroom');
      if (deck.includes('sunflower')) candidates.push('sunflower');
      if (count >= 3 && deck.includes('twinsunflower')) candidates.push('twinsunflower');
      if (deck.includes('sunshroom')) candidates.push('sunshroom');
      if (deck.includes('twinsunflower')) candidates.push('twinsunflower');
    }
    // 陆地行优先放生产者（泳池不要把阳光生产放水路）
    const rows = Array.from({ length: engine.rows }, (_, r) => r);
    const orderedRows = rows.sort((a, b) => Number(engine.isWaterRow(a)) - Number(engine.isWaterRow(b)));
    for (const type of candidates) {
      if (!engine.isCardReady(type)) continue;
      for (const r of orderedRows) {
        if (engine.isWaterRow(r) && orderedRows.some((x) => !engine.isWaterRow(x) && this.findCell(engine, x, PRODUCER_COLS) !== null)) continue;
        const col = this.findCell(engine, r, PRODUCER_COLS);
        if (col === null) continue;
        if (this.tryPlant(engine, type, r, col)) {
          this.log.push(`t=${engine.time.toFixed(1)} producer ${type} @${r},${col}`);
          return true;
        }
      }
    }
    return false;
  }

  private tryCannon(engine: GameEngine): boolean {
    if (!this.has(engine, 'corncannon')) return false;
    if (this.count(engine, ['corncannon']) >= this.cannonTarget(engine)) return false;
    const rows = CANNON_PREF[engine.rows] ?? CANNON_PREF[5];
    for (const r of rows) {
      for (const c of [2, 3]) {
        if (this.tryPlant(engine, 'corncannon', r, c)) {
          this.log.push(`t=${engine.time.toFixed(1)} corncannon @${r},${c}`);
          return true;
        }
      }
    }
    return false;
  }

  private fireCannons(engine: GameEngine): void {
    const cannons = engine.plants.filter((p) => p.type === 'corncannon' && p.loaded);
    if (cannons.length === 0) return;
    let best: { uid: number; row: number; col: number; score: number } | null = null;
    for (const cannon of cannons) {
      for (let row = 0; row < engine.rows; row++) {
        for (let col = 0; col < COLS; col++) {
          if (!engine.canFireCorn(cannon.uid, row, col).ok) continue;
          const cx = engine.cellX(col);
          let score = 0;
          for (const z of engine.zombies) {
            if (z.dead || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0) continue;
            if (Math.abs(z.row - row) > 1) continue;
            if (Math.abs(z.x - cx) > CELL_W + 16) continue;
            score += zombieWeight(z);
          }
          if (!best || score > best.score) best = { uid: cannon.uid, row, col, score };
        }
      }
    }
    if (best && best.score >= 3.0) {
      const r = engine.fireCorn(best.uid, best.row, best.col);
      if (r.ok) this.log.push(`t=${engine.time.toFixed(1)} fireCorn -> ${best.row},${best.col} score=${best.score.toFixed(1)}`);
    }
  }

  private tryCattail(engine: GameEngine): boolean {
    if (!this.has(engine, 'cattail') || engine.waterRows.length === 0) return false;
    if (this.count(engine, ['cattail']) >= this.cattailTarget(engine)) return false;
    for (const r of engine.waterRows) {
      for (const c of [2, 3, 4, 1]) {
        if (this.tryPlant(engine, 'cattail', r, c)) {
          this.log.push(`t=${engine.time.toFixed(1)} cattail @${r},${c}`);
          return true;
        }
      }
    }
    return false;
  }

  private tryGloom(engine: GameEngine): boolean {
    if (!this.has(engine, 'gloom')) return false;
    const needsCoffee = !engine.scene.night;
    if (needsCoffee && !this.has(engine, 'coffee')) return false;
    const target = engine.mode === 'endless' || engine.mode === 'minigame' || engine.level.id >= 37 ? 2 : 1;
    if (this.count(engine, ['gloom']) >= target) return false;
    const rows = GLOOM_PREF[engine.rows] ?? GLOOM_PREF[5];
    const reserve = needsCoffee ? 75 : 0;
    for (const r of rows) {
      for (const c of GLOOM_COLS) {
        if (this.tryPlant(engine, 'gloom', r, c, reserve)) {
          this.log.push(`t=${engine.time.toFixed(1)} gloom @${r},${c}`);
          return true;
        }
      }
    }
    return false;
  }

  private needsCactusFirst(engine: GameEngine): boolean {
    if (!this.has(engine, 'cactus') || this.has(engine, 'blover')) return false;
    return engine.level.introZombies.includes('balloon') || engine.zombies.some((z) => !z.dead && z.flying);
  }

  private attackerOrder(engine: GameEngine, row: number): string[] {
    const here = this.laneAttackers(engine, row);
    if (this.needsCactusFirst(engine)) {
      // 没有三叶草时，仙人掌必须覆盖每一行，否则气球会直接飞过割草机
      return ['cactus', 'snowpea', 'repeater', 'kernel', 'cabbage', 'peashooter', 'melon', 'wintermelon', 'threepeater', 'gatling'].filter((t) => this.has(engine, t));
    }
    const base = engine.scene.roof
      ? ['cabbage', 'melon', 'wintermelon', 'kernel', 'cactus', 'threepeater', 'gatling', 'peashooter', 'snowpea', 'repeater']
      : ['repeater', 'snowpea', 'peashooter', 'cabbage', 'kernel', 'melon', 'wintermelon', 'cactus', 'threepeater', 'gatling'];
    let order = [...base];
    // 该行有举铁栅门的僵尸时，优先抛物投手（直线豌豆会被铁门挡住）
    const screenAhead = engine.zombies.some((z) => !z.dead && z.row === row && z.armorType === 'screen' && z.armor > 0);
    if (screenAhead) {
      const lobbers = ['cabbage', 'kernel', 'melon', 'wintermelon'].filter((t) => this.has(engine, t));
      order = [...lobbers, ...order.filter((t) => !lobbers.includes(t))];
    }
    // 已有一定输出且阳光充裕时，优先升级范围/减速重火力
    if (here >= 1 && engine.sun >= 300) {
      const heavy = ['wintermelon', 'melon'].filter((t) => this.has(engine, t));
      order = [...heavy, ...order.filter((t) => !heavy.includes(t))];
    }
    if (here >= 1 && engine.sun >= 450) {
      const extra = ['gatling'].filter((t) => this.has(engine, t));
      order = [...extra, ...order.filter((t) => !extra.includes(t))];
    }
    return order.filter((t) => this.has(engine, t));
  }

  /** 水路空行补一个输出所需的最低阳光（含睡莲底座） */
  private waterCoverCost(engine: GameEngine): number {
    let best = Infinity;
    for (const r of engine.waterRows) {
      if (this.laneAttackers(engine, r) > 0) continue;
      for (const type of this.attackerOrder(engine, r)) {
        if (!engine.isCardReady(type)) continue;
        best = Math.min(best, this.attackerCost(engine, type, r));
      }
    }
    return Number.isFinite(best) ? best : 125;
  }

  private tryAttackerForRow(engine: GameEngine, row: number): boolean {
    // 该行最近的僵尸：如果已经走到很靠左的位置，植物种下去几秒就被吃掉，不值得送阳光
    const nearest = this.rowThreatX(engine, row);
    for (const type of this.attackerOrder(engine, row)) {
      if (!engine.isCardReady(type)) continue;
      const def = PLANT_BY_ID[type];
      if (!def) continue;
      // 屋顶斜坡：直线射手只放在平缓的右侧列
      let cols = engine.scene.roof && !def.lob ? [4, 5, 6] : ATTACK_COLS;
      if (nearest < 760) {
        const safe = cols.filter((c) => engine.cellX(c) <= nearest - 120);
        if (safe.length > 0) {
          cols = safe;
        } else {
          // 僵尸已经贴到防线脸上：割草机还在就让它清场；没有割草机了才在最左列尽力拖一下
          const mower = engine.mowers.find((mw) => mw.row === row && mw.available && !mw.active);
          if (mower) return false;
          const left = cols.filter((c) => c <= 1);
          if (left.length === 0) continue;
          cols = left;
        }
      }
      // 优先有现成底座的格子（省下花盆/睡莲的阳光与冷却），再按列顺序
      const ordered = this.findCell(engine, row, cols);
      if (ordered !== null && this.tryPlant(engine, type, row, ordered)) {
        this.log.push(`t=${engine.time.toFixed(1)} attacker ${type} @${row},${ordered}`);
        return true;
      }
      for (const alt of cols) {
        if (alt === ordered) continue;
        if (this.tryPlant(engine, type, row, alt)) {
          this.log.push(`t=${engine.time.toFixed(1)} attacker ${type} @${row},${alt}`);
          return true;
        }
      }
    }
    return false;
  }

  private tryLaneAttacker(engine: GameEngine, zeroOnly: boolean): boolean {
    const desired = 2;
    let targetRow = -1;
    let bestCount = Infinity;
    for (let r = 0; r < engine.rows; r++) {
      const raw = this.laneAttackers(engine, r);
      if (zeroOnly && raw > 0) continue;
      let n = raw;
      // 三线射手按覆盖行折算
      if (engine.plants.some((p) => p.row === r && p.type === 'threepeater')) n += 0.5;
      if (n >= desired) continue;
      // 同等缺口时优先补水路（水路没有割草机之外的缓冲，且需要睡莲底座）
      if (n < bestCount - 1e-9 || (Math.abs(n - bestCount) < 1e-9 && engine.isWaterRow(r) && (targetRow < 0 || !engine.isWaterRow(targetRow)))) {
        bestCount = n; targetRow = r;
      }
    }
    if (targetRow < 0) return false;
    return this.tryAttackerForRow(engine, targetRow);
  }

  private tryExtraAttacker(engine: GameEngine): boolean {
    // 所有行都有 2 个输出后，如果阳光充裕（且不在攒炮）再补第 3 个
    if (engine.sun < 350) return false;
    let targetRow = -1;
    let bestCount = Infinity;
    for (let r = 0; r < engine.rows; r++) {
      const n = this.laneAttackers(engine, r);
      if (n >= 4) continue;
      if (n < bestCount) { bestCount = n; targetRow = r; }
    }
    if (targetRow < 0 || bestCount < 2) return false;
    for (const type of this.attackerOrder(engine, targetRow)) {
      if (!engine.isCardReady(type)) continue;
      const cols = engine.scene.roof && !PLANT_BY_ID[type]?.lob ? [4, 5, 6] : [5, 4, 3, 1, 2];
      const col = this.findCell(engine, targetRow, cols);
      if (col === null) continue;
      if (this.tryPlant(engine, type, targetRow, col)) {
        this.log.push(`t=${engine.time.toFixed(1)} extra ${type} @${targetRow},${col}`);
        return true;
      }
    }
    return false;
  }

  private wallTypeFor(engine: GameEngine, row: number): string | null {
    const hasTall = this.has(engine, 'tallnut');
    const hasWall = this.has(engine, 'wallnut');
    const baseCost = this.baseType(engine, row) && !engine.plantAtLayer(row, 6, 'support') ? 25 : 0;
    if (hasTall && engine.isCardReady('tallnut') && engine.sun >= 125 + baseCost) return 'tallnut';
    if (hasWall && engine.isCardReady('wallnut') && engine.sun >= 50 + baseCost) return 'wallnut';
    if (hasTall && engine.isCardReady('tallnut') && engine.sun >= 125 + baseCost) return 'tallnut';
    return null;
  }

  private tryWall(engine: GameEngine): boolean {
    const lanes = Array.from({ length: engine.rows }, (_, r) => r);
    const ordered = [...lanes].sort((a, b) => this.rowThreatX(engine, a) - this.rowThreatX(engine, b));
    for (const r of ordered) {
      const walls = engine.plants.filter((p) => p.row === r && (p.type === 'wallnut' || p.type === 'tallnut'));
      if (walls.length > 0) continue;
      const laneAtk = this.laneAttackers(engine, r);
      if (laneAtk < 1) continue;
      const laneThreat = engine.zombies.some((z) => !z.dead && z.row === r && !z.underground && z.x < 1120);
      // 僵尸已经越过防线（走到墙位左侧）时再补墙没有意义
      if (this.rowThreatX(engine, r) < engine.cellX(6) - 20) continue;
      // 每个有僵尸的行优先补第二个输出而不是先垫墙；没有威胁的行至少两个输出后才考虑墙
      if (laneAtk < 2 && !laneThreat) continue;
      if (engine.isWaterRow(r) && !laneThreat) continue;
      // 该格已有别的植物（例如土豆雷）就暂时不占
      if (engine.plantAtLayer(r, 6, 'main') || engine.plantAtLayer(r, 6, 'cover')) continue;
      if (engine.graveAt(r, 6)) continue;
      const type = this.wallTypeFor(engine, r);
      if (!type) continue;
      if (this.tryPlant(engine, type, r, 6)) {
        this.log.push(`t=${engine.time.toFixed(1)} wall ${type} @${r},6`);
        return true;
      }
    }
    return false;
  }

  private tryPumpkin(engine: GameEngine): boolean {
    if (!this.has(engine, 'pumpkin')) return false;
    const limit = engine.rows >= 6 ? 4 : 3;
    if (this.count(engine, ['pumpkin']) >= limit) return false;
    const priority = ['corncannon', 'gloom', 'cattail', 'wintermelon', 'melon', 'gatling', 'tallnut'];
    for (const type of priority) {
      for (const p of engine.plants) {
        if (p.type !== type || p.layer !== 'main') continue;
        if (engine.plantAtLayer(p.row, p.col, 'cover')) continue;
        if (this.tryPlant(engine, 'pumpkin', p.row, p.col)) {
          this.log.push(`t=${engine.time.toFixed(1)} pumpkin around ${p.type} @${p.row},${p.col}`);
          return true;
        }
      }
    }
    return false;
  }

  private trySpikes(engine: GameEngine): boolean {
    const type = this.has(engine, 'spikerock') ? 'spikerock' : this.has(engine, 'spikeweed') ? 'spikeweed' : null;
    if (!type) return false;
    const threat = engine.level.introZombies.includes('digger') || engine.level.introZombies.includes('zomboni');
    const allCovered = Array.from({ length: engine.rows }, (_, r) => r).every((r) => this.laneAttackers(engine, r) > 0);
    if (!allCovered) return false;
    if (!threat && engine.sun < 450) return false;
    const landRows = Array.from({ length: engine.rows }, (_, r) => r).filter((r) => !engine.isWaterRow(r));
    for (const r of landRows) {
      if (engine.plants.some((p) => p.row === r && (p.type === 'spikeweed' || p.type === 'spikerock'))) continue;
      const col = this.findCell(engine, r, [1, 2, 3, 4, 5], true);
      if (col === null) continue;
      if (this.tryPlant(engine, type, r, col)) {
        this.log.push(`t=${engine.time.toFixed(1)} spike ${type} @${r},${col}`);
        return true;
      }
    }
    return false;
  }

  private tryPotatoMine(engine: GameEngine): boolean {
    if (!this.has(engine, 'potatomine')) return false;
    const limit = engine.rows >= 6 ? 3 : 5;
    if (this.count(engine, ['potatomine']) >= limit) return false;
    const lanes = Array.from({ length: engine.rows }, (_, r) => r);
    if (!lanes.every((r) => this.laneAttackers(engine, r) > 0)) return false;
    for (let r = 0; r < engine.rows; r++) {
      if (this.laneAttackers(engine, r) < 1) continue;
      if (engine.plants.some((p) => p.row === r && (p.type === 'wallnut' || p.type === 'tallnut' || p.type === 'potatomine'))) continue;
      if (engine.graveAt(r, 6)) continue;
      if (engine.plantAtLayer(r, 6, 'main') || engine.plantAtLayer(r, 6, 'cover')) continue;
      if (this.tryPlant(engine, 'potatomine', r, 6)) {
        this.log.push(`t=${engine.time.toFixed(1)} potatomine @${r},6`);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------
  // 应急与反制
  // ------------------------------------------------------------------

  private emergencyCell(engine: GameEngine, row: number, cols: number[]): number | null {
    return this.findCell(engine, row, cols, true);
  }

  private emptyCellAnywhere(engine: GameEngine, preferCols: number[] = [0, 1, 2, 3, 4, 5, 6, 5, 6, 7, 8], avoidWater = true): { row: number; col: number } | null {
    const rows = Array.from({ length: engine.rows }, (_, r) => r).sort((a, b) => Number(engine.isWaterRow(a)) - Number(engine.isWaterRow(b)));
    for (const r of rows) {
      if (avoidWater && engine.isWaterRow(r)) continue;
      for (const c of preferCols) {
        if (!engine.inBounds(r, c)) continue;
        if (engine.plantAtLayer(r, c, 'main') || engine.plantAtLayer(r, c, 'cover')) continue;
        if (engine.graveAt(r, c)) continue;
        return { row: r, col: c };
      }
    }
    return null;
  }

  private emergency(engine: GameEngine): boolean {
    // 1) 三叶草：有气球在天上就吹
    const balloons = engine.zombies.filter((z) => !z.dead && z.flying);
    if (balloons.length > 0 && this.has(engine, 'blover') && engine.isCardReady('blover') && engine.sun >= 100) {
      const cell = this.emptyCellAnywhere(engine);
      if (cell && this.tryPlant(engine, 'blover', cell.row, cell.col)) {
        this.log.push(`t=${engine.time.toFixed(1)} EMERGENCY blover @${cell.row},${cell.col} balloons=${balloons.length}`);
        return true;
      }
    }

    // 1.5) 没有三叶草时，空中有气球的行必须尽快补仙人掌（买不起就等待攒钱）
    if (balloons.length > 0 && this.needsCactusFirst(engine) && engine.isCardReady('cactus')) {
      const rowsNeeding = Array.from(new Set(balloons.map((z) => z.row))).filter((r) => !engine.plants.some((p) => p.row === r && p.type === 'cactus'));
      for (const r of rowsNeeding) {
        if (this.tryAttackerForRow(engine, r)) return true;
      }
    }

    // 2) 墓碑吞噬者：开局经济/防线未稳时不要把钱花在清墓碑上
    const lanesCovered = Array.from({ length: engine.rows }, (_, r) => r).every((r) => this.laneAttackers(engine, r) > 0);
    const graveBudget = lanesCovered ? 150 : 350;
    if (this.has(engine, 'gravebuster') && engine.isCardReady('gravebuster') && engine.sun >= graveBudget) {
      const g = engine.graves.find((x) => !x.dead);
      if (g) {
        const res = engine.plant('gravebuster', g.row, g.col);
        if (res.ok) {
          this.log.push(`t=${engine.time.toFixed(1)} gravebuster @${g.row},${g.col}`);
          return true;
        }
      }
    }

    // 3) 火爆辣椒：整行高威胁
    if (this.has(engine, 'jalapeno') && engine.isCardReady('jalapeno') && engine.sun >= 125) {
      let bestRow = -1;
      let bestScore = 0;
      for (let r = 0; r < engine.rows; r++) {
        let score = 0;
        let danger = false;
        for (const z of engine.zombies) {
          if (z.dead || z.row !== r || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0 || z.vault) continue;
          score += zombieWeight(z);
          if (z.x <= engine.cellX(4) && (z.type === 'gargantuar' || z.type === 'zomboni' || z.type === 'football' || z.type === 'bucket' || z.type === 'screen')) danger = true;
          if (z.x <= engine.cellX(2.6)) danger = true;
        }
        if ((danger && score >= 1.4) || score >= 5.5) {
          if (score > bestScore) { bestScore = score; bestRow = r; }
        }
      }
      if (bestRow >= 0) {
        const col = this.emergencyCell(engine, bestRow, [5, 4, 3, 6, 2, 1, 0]);
        if (col !== null && engine.sun >= 125 + (this.baseType(engine, bestRow) && !engine.plantAtLayer(bestRow, col, 'support') ? 25 : 0)) {
          if (this.tryPlant(engine, 'jalapeno', bestRow, col)) {
            this.log.push(`t=${engine.time.toFixed(1)} EMERGENCY jalapeno @${bestRow},${col} score=${bestScore.toFixed(1)}`);
            return true;
          }
        }
      }
    }

    // 4) 樱桃炸弹：3×3 高价值聚集
    if (this.has(engine, 'cherrybomb') && engine.isCardReady('cherrybomb') && engine.sun >= 150) {
      let best: { row: number; col: number; score: number } | null = null;
      for (let r = 0; r < engine.rows; r++) {
        for (let c = 1; c <= 6; c++) {
          if (engine.plantAtLayer(r, c, 'main') || engine.plantAtLayer(r, c, 'cover') || engine.graveAt(r, c)) continue;
          // 只考虑靠近僵尸群的空格
          const cx = engine.cellX(c);
          let score = 0;
          for (const z of engine.zombies) {
            if (z.dead || z.underground || z.bungeeFlee || (z.landing ?? 0) > 0) continue;
            if (Math.abs(z.row - r) > 1) continue;
            if (Math.abs(z.x - cx) > 150) continue;
            score += zombieWeight(z);
          }
          if (!best || score > best.score) best = { row: r, col: c, score };
        }
      }
      if (best && best.score >= 8.5) {
        const baseCost = this.baseType(engine, best.row) && !engine.plantAtLayer(best.row, best.col, 'support') ? 25 : 0;
        if (engine.sun >= 150 + baseCost && this.tryPlant(engine, 'cherrybomb', best.row, best.col)) {
          this.log.push(`t=${engine.time.toFixed(1)} EMERGENCY cherrybomb @${best.row},${best.col} score=${best.score.toFixed(1)}`);
          return true;
        }
      }
    }

    // 5) 窝瓜：处理突破到后排的单只僵尸
    if (this.has(engine, 'squash') && engine.isCardReady('squash') && engine.sun >= 50) {
      let target: ZombieEntity | null = null;
      for (const z of engine.zombies) {
        if (z.dead || z.underground || z.flying || z.vault || (z.landing ?? 0) > 0) continue;
        const zd = ZOMBIE_BY_ID[z.type];
        if (!zd || zd.bungee || z.x > engine.cellX(3.4)) continue;
        if (!target || z.x < target.x) target = z;
      }
      if (target) {
        const zc = Math.max(0, Math.min(COLS - 1, Math.floor((target.x - BOARD_X) / CELL_W)));
        const offset = target.x - engine.cellX(zc);
        const col = offset >= 0 ? zc : zc - 1;
        for (const c of [col, col - 1, col + 1]) {
          if (c < 0 || c >= COLS) continue;
          if (engine.plantAtLayer(target.row, c, 'main') || engine.plantAtLayer(target.row, c, 'cover') || engine.graveAt(target.row, c)) continue;
          // 落点必须覆盖目标
          const px = engine.cellX(c);
          if (Math.abs(target.x - (px + 50)) > 78) continue;
          if (this.tryPlant(engine, 'squash', target.row, c)) {
            this.log.push(`t=${engine.time.toFixed(1)} EMERGENCY squash @${target.row},${c} for ${target.type}`);
            return true;
          }
        }
      }
    }

    // 6) 冰冻生菜：全场控制
    if (this.has(engine, 'iceberg') && engine.isCardReady('iceberg') && engine.sun >= 75) {
      const ground = engine.zombies.filter((z) => !z.dead && !z.underground && !z.flying && !ZOMBIE_BY_ID[z.type]?.bungee).length;
      if (ground >= 8) {
        const cell = this.emptyCellAnywhere(engine);
        if (cell && this.tryPlant(engine, 'iceberg', cell.row, cell.col)) {
          this.log.push(`t=${engine.time.toFixed(1)} EMERGENCY iceberg @${cell.row},${cell.col} zombies=${ground}`);
          return true;
        }
      }
    }
    return false;
  }
}

export interface BattleRunResult {
  won: boolean;
  reason: string;
  time: number;
  wave: number;
  stats: GameEngine['stats'];
  mowersUsed: number;
  log: string[];
}

/** 运行一场完整战斗（固定 1/60 步长） */
export function runBattle(engine: GameEngine, opts: BotOptions = {}): BattleRunResult {
  const dt = 1 / 60;
  const bot = new Bot(true);
  engine.autoCollect = true;
  const maxTime = opts.maxTime ?? 900;
  let guard = 0;
  while (engine.outcome === 'playing' && engine.time < maxTime && guard++ < maxTime * 60 + 120) {
    bot.tick(engine, dt);
    engine.step(dt);
    if (guard % 60 === 0) engine.drainEvents();
  }
  engine.drainEvents();
  return {
    won: engine.outcome === 'won',
    reason: engine.endReason + (engine.outcome === 'playing' ? ':timeout' : ''),
    time: engine.time,
    wave: engine.currentWave,
    stats: { ...engine.stats, time: engine.time },
    mowersUsed: engine.mowers.filter((m) => m.used).length,
    log: bot.log,
  };
}

/** 运行冒险/迷你关卡：按推荐卡组 */
export function runLevel(level: LevelDef, opts: BotOptions & { seed?: number } = {}): BattleRunResult {
  const engine = new GameEngine({
    mode: level.id >= 900 && level.id < 9900 ? 'minigame' : 'adventure',
    level,
    deck: [...level.recommended],
    seed: opts.seed ?? 12345 + level.id,
    autoCollect: true,
  });
  return runBattle(engine, opts);
}

/** 运行无尽模式：可指定卡组与起始波次 */
export function runEndless(opts: { seed: number; deck?: string[]; startWave?: number; maxTime?: number; maxWave?: number }): BattleRunResult {
  const level = {
    key: 'endless', id: 9900, name: '生存无尽', nameEn: 'Survival Endless', world: 0, scene: 'pool' as const,
    startSun: ENDLESS.startSun, skySunInterval: ENDLESS.skySunInterval, skySunFirst: ENDLESS.skySunFirst,
    maxAlive: ENDLESS.maxAlive, slots: ENDLESS.slots, cards: [...ENDLESS.cardPool], forced: [],
    recommended: [...ENDLESS.defaultDeck], waves: [], graves: [], graveEvery: 0, maxGraves: 0, introZombies: [],
  };
  const engine = new GameEngine({
    mode: 'endless', level, deck: opts.deck ?? [...ENDLESS.defaultDeck], seed: opts.seed, autoCollect: true,
    endless: { seed: opts.seed, startWave: opts.startWave ?? 1, bestWave: 0 },
  });
  const dt = 1 / 60;
  const bot = new Bot(true);
  const maxTime = opts.maxTime ?? 2400;
  const maxWave = opts.maxWave ?? 999;
  let guard = 0;
  while (engine.outcome === 'playing' && engine.time < maxTime && guard++ < maxTime * 60 + 120) {
    bot.tick(engine, dt);
    engine.step(dt);
    if (guard % 60 === 0) engine.drainEvents();
    if (opts.maxWave !== undefined && engine.currentWave >= maxWave && engine.spawnQueue.length === 0) {
      // 到达目标波次并已放完该波队列后，继续跑一小段确认稳定
      if ((engine as any)._stopCount === undefined) (engine as any)._stopCount = 0;
      (engine as any)._stopCount++;
      if ((engine as any)._stopCount > 600) break;
    }
  }
  engine.drainEvents();
  return {
    won: engine.outcome === 'won',
    reason: engine.outcome === 'playing' ? 'running' : engine.endReason,
    time: engine.time, wave: engine.currentWave, stats: { ...engine.stats, time: engine.time },
    mowersUsed: engine.mowers.filter((m) => m.used).length, log: bot.log,
  };
}

export { IZ_DEPLOY_MIN_COL };
