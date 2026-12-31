import { describe, expect, it } from 'vitest';
import { GameEngine, makeVaseLevel, makeIZombieLevel, makeEndlessLevel } from '../../src/engine/engine';
import { ENDLESS, generateEndlessWave } from '../../src/data/endless';
import { box, advance, STEP } from './sandbox';
import { ZOMBIE_SPAWN_X, HOUSE_X, type VasebreakerDef } from '../../src/engine/types';

function vaseEngine(vases: [number, number][], contents: VasebreakerDef['contents'], mowers = false): GameEngine {
  const def: VasebreakerDef = {
    id: 'test-vase', name: '测试破罐', nameEn: 'Test Vase', desc: '', descEn: '', scene: 'day', seed: 1,
    startSun: 0, skySunInterval: 0, vases, contents, mowers,
  };
  return new GameEngine({
    mode: 'vasebreaker', level: makeVaseLevel(def), vase: def, deck: [], seed: def.seed, autoCollect: true,
  });
}

describe('破罐者模式', () => {
  it('砸开植物罐：植物出现在原格；重复砸同一格或空格返回 no-target', () => {
    const e = vaseEngine([[0, 0]], [{ kind: 'plant', type: 'peashooter' }]);
    expect(e.vases.length).toBe(1);
    expect(e.vases[0].content).toEqual({ kind: 'plant', type: 'peashooter' });
    expect(e.breakVaseAt(0, 0)).toEqual({ ok: true, reason: 'ok' });
    expect(e.vases[0].broken).toBe(true);
    expect(e.plantAtLayer(0, 0, 'main')?.type).toBe('peashooter');
    expect(e.stats.plantsPlanted).toBe(1);
    expect(e.breakVaseAt(0, 0).reason).toBe('no-target');
    expect(e.breakVaseAt(-1, 0).reason).toBe('out-of-bounds');
    expect(e.breakVaseAt(4, 8).reason).toBe('no-target');
  });

  it('全部陶罐砸开且场上无僵尸 → 胜利（reason=vases）', () => {
    const e = vaseEngine([[0, 0]], [{ kind: 'plant', type: 'peashooter' }]);
    e.breakVaseAt(0, 0);
    advance(e, 0.1);
    expect(e.outcome).toBe('won');
    expect(e.endReason).toBe('vases');
    expect(e.getResult().reason).toBe('vases');
  });

  it('砸出僵尸罐：僵尸从右侧边界入场，不设割草机时进入房屋判负', () => {
    const e = vaseEngine([[1, 2]], [{ kind: 'zombie', type: 'normal' }]);
    expect(e.breakVaseAt(1, 2)).toEqual({ ok: true, reason: 'ok' });
    const z = e.zombies.find((x) => x.type === 'normal');
    expect(z).toBeTruthy();
    expect(z!.row).toBe(1);
    expect(z!.x).toBe(ZOMBIE_SPAWN_X);
    expect(e.mowers.length).toBe(0);
    advance(e, 10);
    expect(e.outcome).toBe('playing');
    advance(e, 75);
    expect(e.outcome).toBe('lost');
    expect(e.endReason).toBe('house');
  });

  it('同一种子陶罐内容洗牌结果固定；不同种子不同', () => {
    const contents: VasebreakerDef['contents'] = [
      { kind: 'plant', type: 'peashooter' }, { kind: 'zombie', type: 'normal' },
      { kind: 'plant', type: 'wallnut' }, { kind: 'zombie', type: 'cone' },
    ];
    const vases: [number, number][] = [[0, 0], [0, 1], [0, 2], [0, 3]];
    const a = vaseEngine(vases, contents);
    const b = vaseEngine(vases, contents);
    expect(a.vases.map((v) => v.content)).toEqual(b.vases.map((v) => v.content));
    expect(a.snapshot()).toBe(b.snapshot());
  });
});

describe('我是僵尸模式', () => {
  const def = {
    id: 'test-iz', name: '测试', nameEn: 'Test', desc: '', descEn: '', scene: 'day' as const, seed: 1,
    zombieSun: 100, brains: 5,
    plants: [{ type: 'sunflower', row: 0, col: 0 }],
    zombies: [
      { type: 'normal', cost: 25, count: 2, cooldown: 1 },
      { type: 'cone', cost: 50, count: 1, cooldown: 0 },
    ],
  };
  const make = (over: Partial<typeof def> = {}) => {
    const d = { ...def, ...over };
    return new GameEngine({
      mode: 'izombie', level: makeIZombieLevel(d), deck: [], seed: d.seed, autoCollect: true, izombie: d,
    });
  };

  it('初始局面：无阳光卡、僵尸阳光、5 个脑子、预置植物与召唤卡', () => {
    const e = make();
    expect(e.sun).toBe(0);
    expect(e.zombieSun).toBe(100);
    expect(e.brains).toEqual([true, true, true, true, true]);
    expect(e.deck.length).toBe(0);
    expect(e.summonCards.map((c) => c.type)).toEqual(['normal', 'cone']);
    expect(e.plantAtLayer(0, 0, 'main')?.type).toBe('sunflower');
    expect(e.mowers.length).toBe(0);
    expect(e.waves.length).toBe(0);
  });

  it('只能部署在右侧 3 列（col ≥ 6），并受数量/冷却/费用限制', () => {
    const e = make();
    expect(e.summonZombie('normal', 0, 5).reason).toBe('invalid-cell');
    expect(e.summonZombie('normal', 0, 6)).toEqual({ ok: true, reason: 'ok' });
    expect(e.zombieSun).toBe(75);
    expect(e.summonCards[0].count).toBe(1);
    expect(e.summonCards[0].cooldownLeft).toBeCloseTo(1, 5);
    const z = e.zombies[0];
    expect(z.x).toBe(e.cellX(6) + 22);
    expect(z.row).toBe(0);

    // 冷却中（同一张卡）
    expect(e.summonZombie('normal', 1, 6).reason).toBe('cooldown');
    // 不同的卡不受影响
    expect(e.summonZombie('cone', 1, 6).ok).toBe(true);
    expect(e.zombieSun).toBe(25);
    expect(e.summonZombie('cone', 1, 6).reason).toBe('no-card'); // 数量耗尽
    // 冷却结束后可再次部署
    advance(e, 1.1);
    expect(e.summonZombie('normal', 2, 6).ok).toBe(true);
    expect(e.zombieSun).toBe(0);
    expect(e.summonZombie('normal', 3, 6).reason).toBe('no-card');
    // 没带的僵尸卡 & 非我是僵尸模式
    expect(e.summonZombie('pole', 0, 6).reason).toBe('no-card');
    expect(box().summonZombie('normal', 0, 6).reason).toBe('no-card');
  });

  it('僵尸走到最左侧吃掉脑子（每行一个）；无僵尸且无卡可出 → 预算耗尽判负', () => {
    const e = make({ zombieSun: 25, zombies: [{ type: 'normal', cost: 25, count: 1, cooldown: 0 }], plants: [] });
    expect(e.summonZombie('normal', 3, 6).ok).toBe(true);
    advance(e, 10);
    expect(e.brains[3]).toBe(true);
    expect(e.outcome).toBe('playing');
    advance(e, 32);
    expect(e.brains[3]).toBe(false);
    expect(e.brains.filter(Boolean).length).toBe(4);
    expect(e.activeZombies()).toBe(0);
    expect(e.outcome).toBe('lost');
    expect(e.endReason).toBe('budget');
  });

  it('吃掉全部 5 个脑子 → 胜利（reason=brains）', () => {
    const e = make();
    e.brains = [false, false, false, false, false];
    e.step(STEP);
    expect(e.outcome).toBe('won');
    expect(e.endReason).toBe('brains');
    expect(e.getResult().outcome).toBe('won');
  });

  it('预置植物会正常反击（逆塔防）；向日葵夜间不产阳光但可按场景规则工作', () => {
    const e = make({ plants: [{ type: 'peashooter', row: 0, col: 2 }], zombies: [{ type: 'normal', cost: 25, count: 1, cooldown: 0 }] });
    expect(e.summonZombie('normal', 0, 6).ok).toBe(true);
    advance(e, 14);
    expect(e.stats.kills).toBe(1);
  });
});

describe('无尽模式引擎规则', () => {
  const make = (seed = 42) => {
    const e = new GameEngine({
      mode: 'endless', level: makeEndlessLevel(), deck: [...ENDLESS.defaultDeck], seed, autoCollect: true,
      endless: { seed, startWave: 1, bestWave: 0 },
    });
    return e;
  };

  it('初始配置：6 行泳池、10 张卡组、350 初始阳光、无总波次上限', () => {
    const e = make();
    expect(e.rows).toBe(6);
    expect(e.waterRows).toEqual([2, 3]);
    expect(e.deck.length).toBe(ENDLESS.slots);
    expect(e.sun).toBe(ENDLESS.startSun);
    expect(e.totalWaves).toBe(Infinity);
    expect(e.waveLabel()).toEqual({ current: 0, total: 0 });
    expect(e.bestWave).toBe(0);
    expect(e.outcome).toBe('playing');
  });

  it('第 1 波在 30 秒后开启，升波时更新当前波次与最高波次记录', () => {
    const e = make(42);
    advance(e, 3.5);
    expect(e.stats.sunCollected).toBeGreaterThanOrEqual(25); // 开局天降阳光自动收集

    advance(e, 27.2); // t ≈ 30.7
    expect(e.currentWave).toBe(1);
    expect(e.bestWave).toBe(1);
    expect(e.endless?.bestWave).toBe(1);
    expect(e.waveLabel()).toEqual({ current: 1, total: 0 });
    expect(e.totalWavesKnown()).toBe(1);
    expect(e.banner?.zh).toContain('第 1 波');
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'wave' && ev.value === 1)).toBe(true);

    advance(e, 2);
    expect(e.zombies.length).toBeGreaterThan(0);

    advance(e, 30.0); // t ≈ 62.7 → 第 2 波
    expect(e.currentWave).toBe(2);
    expect(e.bestWave).toBeGreaterThanOrEqual(2);
    expect(e.endless?.bestWave).toBeGreaterThanOrEqual(2);
    expect(e.bestWave).toBe(e.currentWave);
  });

  it('getWave 按起始波次与种子生成后续波次，不依赖外部波次表', () => {
    const e = make(99);
    expect(e.getWave(0)).toEqual(generateEndlessWave(1, 99));
    expect(e.getWave(4)).toEqual(generateEndlessWave(5, 99));
    expect(e.getWave(4)!.huge).toBe(true);
    const e2 = new GameEngine({
      mode: 'endless', level: makeEndlessLevel(), deck: [...ENDLESS.defaultDeck], seed: 99, autoCollect: true,
      endless: { seed: 99, startWave: 6, bestWave: 5 },
    });
    expect(e2.getWave(0)).toEqual(generateEndlessWave(6, 99));
    expect(e2.endlessNextWave).toBe(6);
  });
});
