import { GameEngine, makeIZombieLevel } from '../../src/engine/engine';
import { ZOMBIE_BY_ID } from '../../src/data/zombies';

/** 破罐者测试机器人：先砸出植物的罐子建立防线，再逐个放出僵尸（真实玩家可自由选择顺序） */
export class VaseBot {
  static run(engine: GameEngine, maxTime = 300) {
    const dt = 1 / 60;
    engine.autoCollect = false;
    let nextAct = 0;
    let guard = 0;
    while (engine.outcome === 'playing' && engine.time < maxTime && guard++ < maxTime * 60 + 120) {
      if (engine.time >= nextAct) {
        nextAct = engine.time + 0.6;
        const unbroken = engine.vases.filter((v) => !v.broken);
        const plantVase = unbroken.find((v) => v.content.kind === 'plant');
        const zombieCount = engine.zombies.length;
        let target = plantVase;
        if (!target && zombieCount < 2) {
          // 植物已全部开出：优先把罐中僵尸放进防守最强的行（那里能最快解决），同行里先放较弱的
          const zs = unbroken.filter((v) => v.content.kind === 'zombie');
          const defendScore = (row: number): number =>
            engine.plants.filter((p) => p.row === row).reduce((n, p) => n + (p.type === 'wallnut' ? 2 : 1), 0);
          zs.sort((a, b) =>
            defendScore(b.row) - defendScore(a.row) ||
            (ZOMBIE_BY_ID[a.content.type]?.health ?? 0) - (ZOMBIE_BY_ID[b.content.type]?.health ?? 0));
          target = zs[0];
        }
        if (target) engine.breakVaseAt(target.row, target.col);
      }
      engine.step(dt);
      if (guard % 60 === 0) engine.drainEvents();
    }
    engine.drainEvents();
    return {
      won: engine.outcome === 'won', reason: engine.endReason + (engine.outcome === 'playing' ? ':timeout' : ''),
      time: engine.time, stats: { ...engine.stats, time: engine.time },
    };
  }
}

export interface IZombiePlanStep {
  type: string;
  row: number;
  col: number;
}

/** 按预先求得的行动序列执行“我是僵尸”关卡；每步等待对应卡牌冷却完毕 */
export class IZombieBot {
  static run(engine: GameEngine, plan: IZombiePlanStep[], maxTime = 240) {
    const dt = 1 / 60;
    let idx = 0;
    let waitUntil = 0;
    let guard = 0;
    const failedSteps: string[] = [];
    while (engine.outcome === 'playing' && engine.time < maxTime && guard++ < maxTime * 60 + 120) {
      if (idx < plan.length && engine.time >= waitUntil) {
        const step = plan[idx];
        const res = engine.summonZombie(step.type, step.row, step.col);
        if (res.ok) { idx++; waitUntil = engine.time + 0.05; }
        else if (res.reason === 'cooldown' || res.reason === 'sun') {
          // 等待冷却；若阳光不足且没有存活僵尸可继续，交给引擎判负
        } else {
          failedSteps.push(`${step.type}@${step.row},${step.col}:${res.reason}`);
          idx++;
        }
      }
      engine.step(dt);
      if (guard % 60 === 0) engine.drainEvents();
    }
    engine.drainEvents();
    return {
      won: engine.outcome === 'won', reason: engine.endReason + (engine.outcome === 'playing' ? ':timeout' : ''),
      time: engine.time, stats: { ...engine.stats, time: engine.time }, placed: idx, failedSteps,
    };
  }
}

/**
 * “我是僵尸”关卡的部署方案（离线求解得到，I, Zombie 类关卡的固定解）：
 *  - iz-day  : 两发普通吃第 0 行，撑杆跨过第 1 行的豌豆射手吃高坚果，第 2 行两发普通，第 3 行撑杆跨卷心菜，第 4 行路障硬吃寒冰射手
 *  - iz-night: 第 0 行路障硬吃双发，第 1 行普通吃卷心菜+高坚果，第 2 行路障，第 3 行路障，第 4 行撑杆跨过高坚果再吃双发
 */
export const IZ_PLANS: Record<string, IZombiePlanStep[]> = {
  'iz-day': [
    { type: 'normal', row: 0, col: 6 }, { type: 'normal', row: 0, col: 6 },
    { type: 'pole', row: 1, col: 6 },
    { type: 'normal', row: 2, col: 6 }, { type: 'normal', row: 2, col: 6 },
    { type: 'pole', row: 3, col: 6 },
    { type: 'cone', row: 4, col: 6 },
  ],
  'iz-night': [
    { type: 'cone', row: 0, col: 6 },
    { type: 'normal', row: 1, col: 6 },
    { type: 'cone', row: 2, col: 6 },
    { type: 'cone', row: 3, col: 6 },
    { type: 'pole', row: 4, col: 6 },
  ],
};

export function runIzombie(def: any, plan = IZ_PLANS[def.id] ?? []) {
  const engine = new GameEngine({
    mode: 'izombie', level: makeIZombieLevel(def), deck: [], seed: def.seed, autoCollect: true, izombie: def,
  });
  const res = IZombieBot.run(engine, plan, 300);
  return { ...res, brains: [...engine.brains] };
}
