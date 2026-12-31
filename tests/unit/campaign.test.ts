import { describe, expect, it } from 'vitest';
import { LEVELS, MINIGAMES, VASEBREAKERS, IZOMBIES, TOTAL_LEVELS } from '../../src/data/levels';
import { runLevel, runEndless } from '../helpers/bot';
import { VaseBot, IZ_PLANS, runIzombie } from '../helpers/puzzleBots';
import { GameEngine, makeVaseLevel } from '../../src/engine/engine';

describe('冒险模式：50 关全部可通（推荐卡组 + 稳健机器人）', () => {
  it('50 个关卡在固定种子下逐一通关', () => {
    expect(LEVELS.length).toBe(TOTAL_LEVELS);
    const failures: string[] = [];
    for (const level of LEVELS) {
      const res = runLevel(level);
      if (!res.won) failures.push(`L${level.id} ${level.name}: ${res.reason} t=${res.time.toFixed(0)}s wave=${res.wave}`);
    }
    expect(failures).toEqual([]);
  }, 120000);

  it('每关获胜后统计完整（击杀/收集阳光/种植/损失/用时均为非负数且用时 > 0）', () => {
    for (const level of [LEVELS[0], LEVELS[19], LEVELS[49]]) {
      const res = runLevel(level);
      expect(res.won, `L${level.id}`).toBe(true);
      expect(res.stats.kills).toBeGreaterThan(0);
      expect(res.stats.plantsPlanted).toBeGreaterThan(0);
      expect(res.stats.plantsLost).toBeGreaterThanOrEqual(0);
      expect(res.stats.sunCollected).toBeGreaterThan(0);
      expect(res.stats.time).toBeGreaterThan(10);
      expect(res.time).toBeCloseTo(res.stats.time, 5);
    }
  });

  it('同一关同一卡组两次运行结果一致（确定性）', () => {
    const level = LEVELS[9];
    const a = runLevel(level);
    const b = runLevel(level);
    expect(b.won).toBe(a.won);
    expect(b.time).toBeCloseTo(a.time, 5);
    expect(b.stats.kills).toBe(a.stats.kills);
  });
});

describe('迷你游戏：4 个规则配置化关卡均可通', () => {
  it('每个迷你游戏都能在自身规则/卡组/波次下通关', () => {
    expect(MINIGAMES.length).toBe(4);
    const failures: string[] = [];
    for (const m of MINIGAMES) {
      const res = runLevel(m.level);
      if (!res.won) failures.push(`${m.id}: ${res.reason} t=${res.time.toFixed(0)}s wave=${res.wave}`);
    }
    expect(failures).toEqual([]);
  });
});

describe('破罐者：2 个关卡均可通', () => {
  it('按罐子内容逐个砸开并清完僵尸获胜', () => {
    expect(VASEBREAKERS.length).toBe(2);
    for (const v of VASEBREAKERS) {
      const engine = new GameEngine({
        mode: 'vasebreaker', level: makeVaseLevel(v), vase: v, deck: [], seed: v.seed, autoCollect: true,
      });
      expect(engine.vases.length, v.id).toBe(v.vases.length);
      const res = VaseBot.run(engine);
      expect(res.won, `${v.id} ${res.reason} t=${res.time.toFixed(1)}`).toBe(true);
      expect(res.reason).toBe('vases');
    }
  });
});

describe('我是僵尸：2 个关卡均可通', () => {
  it('按固定行动序列部署僵尸、吃掉全部 5 个脑子', () => {
    expect(IZOMBIES.length).toBe(2);
    for (const z of IZOMBIES) {
      expect(IZ_PLANS[z.id]?.length, z.id).toBeGreaterThan(0);
      const res = runIzombie(z, IZ_PLANS[z.id]);
      expect(res.won, `${z.id} ${res.reason} t=${res.time.toFixed(1)} placed=${res.placed}`).toBe(true);
      expect(res.reason).toBe('brains');
      expect(res.brains).toEqual([false, false, false, false, false]);
    }
  });
});

describe('生存无尽：多种子多波次稳定性', () => {
  it('8 个种子（含极端值）均能稳定推进到第 30 波以上且不崩溃', () => {
    const seeds = [1, 2, 3, 4, 5, 42, 777, 20240601];
    const failures: string[] = [];
    for (const seed of seeds) {
      const res = runEndless({ seed, maxWave: 30, maxTime: 6000 });
      if (res.wave < 30) failures.push(`seed=${seed} wave=${res.wave} reason=${res.reason} t=${res.time.toFixed(0)}`);
      expect(res.reason, `seed=${seed}`).toBe('running');
    }
    expect(failures).toEqual([]);
  }, 120000);
});
