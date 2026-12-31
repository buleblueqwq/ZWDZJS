import { describe, expect, it } from 'vitest';
import { box, advance, give, hasEvent, cx, STEP } from './sandbox';
import { SUN_CAP, ZOMBIE_SPAWN_X, HOUSE_X, MOWER_TRIGGER_X, type LevelDef } from '../../src/engine/types';

describe('固定步长、确定性与快照', () => {
  it('相同种子 + 相同操作 → 状态逐字节一致；不同种子产生差异', () => {
    const make = (seed: number) => {
      const e = box({ skySunInterval: 5, skySunFirst: 1, waves: [] }, ['sunflower', 'peashooter'], 500, { seed, autoCollect: true });
      e.plant('sunflower', 0, 0);
      e.plant('peashooter', 1, 0);
      e.spawnZombie('normal', 1, 900);
      e.spawnZombie('cone', 2, 1000);
      return e;
    };
    const a = make(7), b = make(7), c = make(8);
    advance(a, 12); advance(b, 12); advance(c, 12);
    expect(a.snapshot()).toBe(b.snapshot());
    expect(a.snapshot()).not.toBe(c.snapshot());
    expect(a.time).toBeCloseTo(12, 5);
    expect(a.plants.length + a.zombies.length).toBeGreaterThan(0);
  });

  it('snapshot / restore 可完整回滚逻辑（包括 RNG 状态）', () => {
    const e = box({ skySunInterval: 4, skySunFirst: 1 }, ['sunflower', 'peashooter'], 500, { autoCollect: true });
    e.plant('sunflower', 0, 0);
    e.plant('peashooter', 0, 1);
    e.spawnZombie('cone', 0, 700);
    advance(e, 3);
    const s0 = e.snapshot();
    advance(e, 4);
    const sA = e.snapshot();
    e.restore(s0);
    expect(e.time).toBeCloseTo(3, 5);
    advance(e, 4);
    expect(e.snapshot()).toBe(sA);
  });

  it('step 在结算后不再推进时间（暂停/失焦由外层不调用 step 保证）', () => {
    const e = box({ waves: [] }, [], 0);
    const z = e.spawnZombie('normal', 0, HOUSE_X + 1)!;
    z.x = HOUSE_X;
    e.step(STEP);
    expect(e.outcome).toBe('lost');
    const t = e.time;
    const snap = e.snapshot();
    advance(e, 2);
    expect(e.time).toBe(t);
    expect(e.snapshot()).toBe(snap);
  });
});

describe('格子占用与 checkPlacement 的全部失败原因', () => {
  it('no-card / out-of-bounds / invalid-cell / not-grave / not-sleeping / occupied / cooldown / sun', () => {
    const e = box({}, ['peashooter', 'wallnut', 'lilypad', 'flowerpot', 'gravebuster', 'coffee', 'sunshroom'], 9999);
    give(e, 'peashooter', 'wallnut', 'lilypad', 'flowerpot', 'gravebuster', 'coffee', 'sunshroom');

    expect(e.checkPlacement('not-a-plant', 0, 0)).toEqual({ ok: false, reason: 'no-card' });
    expect(e.checkPlacement('peashooter', -1, 0).reason).toBe('out-of-bounds');
    expect(e.checkPlacement('peashooter', 0, 9).reason).toBe('out-of-bounds');
    expect(e.checkPlacement('peashooter', 5, 0).reason).toBe('out-of-bounds');
    expect(e.checkPlacement('lilypad', 0, 0).reason).toBe('invalid-cell');
    expect(e.checkPlacement('flowerpot', 0, 0).reason).toBe('invalid-cell');
    expect(e.checkPlacement('gravebuster', 0, 0).reason).toBe('not-grave');
    expect(e.checkPlacement('coffee', 0, 0).reason).toBe('not-sleeping');

    // 卡组里没有的卡即使给了阳光也不能种
    expect(e.plant('cherrybomb', 0, 0).reason).toBe('no-card');

    expect(e.plant('peashooter', 0, 0).ok).toBe(true);
    expect(e.sun).toBe(9999 - 100);
    expect(e.getCooldown('peashooter')).toBeCloseTo(7.5, 5);
    expect(e.isCardReady('peashooter')).toBe(false);
    // 冷却中
    expect(e.plant('peashooter', 0, 1).reason).toBe('cooldown');
    // 位置被占
    expect(e.plant('wallnut', 0, 0).reason).toBe('occupied');
    // 阳光不足（换一个冷却已好的卡）
    e.sun = 0;
    expect(e.plant('wallnut', 0, 2).reason).toBe('sun');
    expect(e.sun).toBe(0);
    expect(e.getCooldown('wallnut')).toBe(0);
    // 冷却恢复
    advance(e, 7.6);
    expect(e.isCardReady('peashooter')).toBe(true);
  });

  it('墓碑：普通植物不能种在墓碑上，墓碑吞噬者只能种在墓碑上并定时清除', () => {
    const e = box({ graves: [{ row: 2, col: 3 }] }, ['peashooter', 'gravebuster'], 9999);
    give(e, 'peashooter', 'gravebuster');
    expect(e.graveAt(2, 3)).toBeTruthy();
    expect(e.plant('peashooter', 2, 3).reason).toBe('grave');
    expect(e.plant('gravebuster', 2, 2).reason).toBe('not-grave');
    expect(e.plant('gravebuster', 2, 3).ok).toBe(true);
    expect(e.plantAtLayer(2, 3, 'main')?.type).toBe('gravebuster');
    e.drainEvents();
    advance(e, 4.0);
    expect(e.graveAt(2, 3)).toBeTruthy();
    advance(e, 0.7);
    expect(e.graveAt(2, 3)).toBeUndefined();
    expect(e.plantAtLayer(2, 3, 'main')).toBeUndefined();
    expect(hasEvent(e.drainEvents(), 'graveClear')).toBe(true);
    // 墓碑清除后同一格可以正常种植
    give(e, 'peashooter');
    expect(e.plant('peashooter', 2, 3).ok).toBe(true);
  });

  it('泳池：水路必须睡莲，睡莲只能种水路，水路只能有一个底座', () => {
    const e = box({ scene: 'pool' }, ['peashooter', 'lilypad', 'pumpkin', 'cattail'], 9999);
    give(e, 'peashooter', 'lilypad', 'pumpkin', 'cattail');
    expect(e.rows).toBe(6);
    expect(e.waterRows).toEqual([2, 3]);
    expect(e.checkPlacement('peashooter', 2, 0).reason).toBe('needs-lilypad');
    expect(e.checkPlacement('cattail', 3, 0).reason).toBe('needs-lilypad');
    expect(e.checkPlacement('pumpkin', 2, 0).reason).toBe('needs-lilypad');
    expect(e.checkPlacement('lilypad', 0, 0).reason).toBe('invalid-cell');
    expect(e.plant('lilypad', 2, 0).ok).toBe(true);
    expect(e.plantAtLayer(2, 0, 'support')?.type).toBe('lilypad');
    expect(e.checkPlacement('lilypad', 2, 0).reason).toBe('occupied');
    expect(e.plant('peashooter', 2, 0).ok).toBe(true);
    expect(e.plant('cattail', 3, 0).reason).toBe('needs-lilypad');
    // 南瓜头套在水路植物外
    give(e, 'lilypad');
    expect(e.plant('lilypad', 2, 1).ok).toBe(true);
    expect(e.plant('pumpkin', 2, 1).ok).toBe(true);
    expect(e.plantAtLayer(2, 1, 'cover')?.type).toBe('pumpkin');
    expect(e.checkPlacement('pumpkin', 2, 1).reason).toBe('occupied');
    // 陆地行不强制睡莲
    give(e, 'peashooter');
    expect(e.plant('peashooter', 0, 0).ok).toBe(true);
  });

  it('屋顶：必须花盆；花盆只能种屋顶；支持 花盆+主植物+南瓜头 三层', () => {
    const e = box({ scene: 'roof' }, ['cabbage', 'flowerpot', 'pumpkin', 'peashooter'], 9999);
    give(e, 'cabbage', 'flowerpot', 'pumpkin', 'peashooter');
    expect(e.checkPlacement('cabbage', 0, 0).reason).toBe('needs-flowerpot');
    expect(e.checkPlacement('pumpkin', 0, 0).reason).toBe('needs-flowerpot');
    expect(e.checkPlacement('flowerpot', 0, 0).ok).toBe(true);
    expect(e.plant('flowerpot', 0, 0).ok).toBe(true);
    expect(e.plant('cabbage', 0, 0).ok).toBe(true);
    expect(e.plant('pumpkin', 0, 0).ok).toBe(true);
    expect(e.plantAtLayer(0, 0, 'support')?.type).toBe('flowerpot');
    expect(e.plantAtLayer(0, 0, 'main')?.type).toBe('cabbage');
    expect(e.plantAtLayer(0, 0, 'cover')?.type).toBe('pumpkin');
  });

  it('铲子按 南瓜头外壳 → 主植物 → 底座 的顺序铲除', () => {
    const e = box({ scene: 'roof' }, [], 0);
    e.addPlantEntity('flowerpot', 0, 1);
    e.addPlantEntity('peashooter', 0, 1);
    e.addPlantEntity('pumpkin', 0, 1);
    expect(e.shovelAt(0, 1)?.type).toBe('pumpkin');
    expect(e.shovelAt(0, 1)?.type).toBe('peashooter');
    expect(e.shovelAt(0, 1)?.type).toBe('flowerpot');
    expect(e.shovelAt(0, 1)).toBeNull();
    expect(e.shovelAt(9, 9)).toBeNull();
    expect(e.plants.length).toBe(0);
  });
});

describe('阳光经济', () => {
  it('点击收集：56 像素热区、阳光上限、统计', () => {
    const e = box({}, [], 0);
    e.suns.push({ uid: 9001, x: 300, y: 300, prevX: 300, prevY: 300, targetY: 300, value: 25, state: 'resting', life: 10, age: 0, fromSky: false });
    expect(e.collectSunAt(357, 300)).toBe(false);
    expect(e.collectSunAt(355, 300)).toBe(true);
    expect(e.sun).toBe(25);
    expect(e.stats.sunCollected).toBe(25);
    expect(e.sunCollections).toBe(1);
    expect(e.collectSunAt(300, 300)).toBe(false);

    e.sun = SUN_CAP - 5;
    e.suns.push({ uid: 9002, x: 300, y: 300, prevX: 300, prevY: 300, targetY: 300, value: 25, state: 'resting', life: 10, age: 0, fromSky: false });
    expect(e.collectSunAt(300, 300)).toBe(true);
    expect(e.sun).toBe(SUN_CAP);
    expect(e.stats.sunCollected).toBe(50);
  });

  it('白天：天降阳光按间隔落下并自动收集；夜晚没有天降阳光', () => {
    const day = box({ skySunInterval: 5, skySunFirst: 1 }, [], 0, { autoCollect: true });
    advance(day, 2.2);
    expect(day.stats.sunCollected).toBe(25);
    expect(day.sun).toBe(25);
    advance(day, 4.4);
    expect(day.stats.sunCollected).toBe(50);
    expect(day.sun).toBe(50);

    const night = box({ scene: 'night', skySunInterval: 0, skySunFirst: 0 }, [], 0, { autoCollect: true });
    advance(night, 30);
    expect(night.sun).toBe(0);
    expect(night.suns.length).toBe(0);
    expect(night.stats.sunCollected).toBe(0);
  });

  it('向日葵：首次 6 秒产 25，此后每 22 秒产一次', () => {
    const e = box({}, [], 0, { autoCollect: true });
    e.addPlantEntity('sunflower', 0, 0);
    advance(e, 6.5);
    expect(e.sun).toBe(25);
    advance(e, 22.0);
    expect(e.sun).toBe(50);
    advance(e, 22.0);
    expect(e.sun).toBe(75);
  });

  it('阳光菇：夜间直接工作，先产 20，60 秒后成长为 25；白天睡觉不产出，咖啡豆唤醒后工作', () => {
    const night = box({ scene: 'night', skySunInterval: 0 }, [], 0, { autoCollect: true });
    const p = night.addPlantEntity('sunshroom', 0, 0);
    expect(p.sleeping).toBe(false);
    advance(night, 6.5);
    expect(night.sun).toBe(20);
    expect(p.grown).toBe(false);
    advance(night, 55.0);
    expect(p.grown).toBe(true);
    expect(night.sun).toBe(85);

    const day = box({}, ['coffee'], 9999, { autoCollect: true });
    give(day, 'coffee');
    const q = day.addPlantEntity('sunshroom', 0, 0);
    expect(q.sleeping).toBe(true);
    advance(day, 20);
    expect(day.sun).toBe(9999);
    day.drainEvents();
    expect(day.plant('coffee', 0, 0).ok).toBe(true);
    expect(q.sleeping).toBe(false);
    expect(day.sun).toBe(9999 - 75);
    expect(hasEvent(day.drainEvents(), 'wake')).toBe(true);
    advance(day, 6.5);
    expect(day.sun).toBe(9999 - 75 + 20);
    // 非睡着的格子不能再种咖啡豆
    give(day, 'coffee');
    expect(day.plant('coffee', 0, 0).reason).toBe('not-sleeping');
  });

  it('经济曲线：白天 90 秒内天降阳光 10 次 + 向日葵 4 次以上，且总量随生产植物增加', () => {
    const run = (sunflowers: number) => {
      const e = box({ skySunInterval: 9, skySunFirst: 9 }, ['sunflower'], 50, { autoCollect: true });
      for (let c = 0; c < sunflowers; c++) e.addPlantEntity('sunflower', 0, c);
      advance(e, 95);
      return e.stats.sunCollected;
    };
    const base = run(0);
    const withTwo = run(2);
    expect(base).toBe(250); // 90/9 = 10 次天降
    expect(withTwo).toBeGreaterThan(base + 100);
  });

  it('天降阳光数量有上限（对象池保护）', () => {
    const e = box({ skySunInterval: 0.05, skySunFirst: 0.05 }, [], 0, { autoCollect: false });
    advance(e, 20);
    expect(e.suns.length).toBeLessThanOrEqual(70);
  });
});

describe('减速、冻结与定身', () => {
  it('减速不叠加：取最强并刷新持续时间', () => {
    const e = box({ waves: [] }, [], 0);
    const z = e.spawnZombie('normal', 0, 800)!;
    e.applySlow(z, { factor: 0.8, duration: 5 });
    e.applySlow(z, { factor: 0.5, duration: 10 });
    expect(z.slowFactor).toBe(0.5);
    expect(z.slowTimer).toBe(10);
    e.applySlow(z, { factor: 0.3, duration: 2 });
    expect(z.slowFactor).toBe(0.3);
    expect(z.slowTimer).toBe(10);
    e.applySlow(z, { factor: 0.9, duration: 3 });
    expect(z.slowFactor).toBe(0.3);
    expect(z.slowTimer).toBe(10);
    advance(e, 10.2);
    expect(z.slowFactor).toBe(1);
    expect(z.slowTimer).toBe(0);
  });

  it('减速实际降低移动速度（普通僵尸 17 → 8.5 px/s）', () => {
    const e = box({ waves: [] }, [], 0);
    const z = e.spawnZombie('normal', 0, 800)!;
    e.applySlow(z, { factor: 0.5, duration: 10 });
    const x0 = z.x;
    advance(e, 1);
    expect(x0 - z.x).toBeGreaterThan(8);
    expect(x0 - z.x).toBeLessThan(9);
  });

  it('冻结停止移动与倒计时，结束后恢复；冻结与减速是两种状态', () => {
    const e = box({ waves: [] }, [], 0);
    const z = e.spawnZombie('normal', 0, 800)!;
    e.applySlow(z, { factor: 0.5, duration: 10 });
    expect(e.freezeZombie(z, 2)).toBe(true);
    const x0 = z.x;
    advance(e, 1);
    expect(z.x).toBe(x0);
    expect(z.slowFactor).toBe(0.5);
    advance(e, 1.3);
    expect(z.x).toBeLessThan(x0);
    expect(z.freezeTimer).toBe(0);
  });

  it('免疫冻结的僵尸（冰车/气球）不受冻结与减速影响', () => {
    const e = box({ waves: [] }, [], 0);
    const zomboni = e.spawnZombie('zomboni', 0, 800)!;
    const balloon = e.spawnZombie('balloon', 1, 800)!;
    expect(e.freezeZombie(zomboni, 3)).toBe(false);
    expect(e.freezeZombie(balloon, 3)).toBe(false);
    e.applySlow(zomboni, { factor: 0.5, duration: 10 });
    e.applySlow(balloon, { factor: 0.5, duration: 10 });
    expect(zomboni.freezeTimer).toBe(0);
    expect(zomboni.slowTimer).toBe(0);
    expect(zomboni.slowFactor).toBe(1);
    expect(balloon.slowFactor).toBe(1);
  });

  it('冰冻生菜：冻结全场可冻结僵尸 4 秒，免疫者不受影响', () => {
    const e = box({}, ['iceberg'], 9999);
    give(e, 'iceberg');
    const normal = e.spawnZombie('normal', 0, 900)!;
    const cone = e.spawnZombie('cone', 1, 900)!;
    const zomboni = e.spawnZombie('zomboni', 2, 900)!;
    const balloon = e.spawnZombie('balloon', 3, 900)!;
    expect(e.plant('iceberg', 0, 4).ok).toBe(true);
    expect(normal.freezeTimer).toBeGreaterThan(3.9);
    expect(cone.freezeTimer).toBeGreaterThan(3.9);
    expect(zomboni.freezeTimer).toBe(0);
    expect(balloon.freezeTimer).toBe(0);
    expect(hasEvent(e.drainEvents(), 'freeze')).toBe(true);
    advance(e, 0.7);
    expect(e.plants.length).toBe(0); // 冰冻生菜一次性消失
    expect(normal.freezeTimer).toBeGreaterThan(3);
    expect(normal.freezeTimer).toBeLessThan(3.5);
  });

  it('黄油定身：stun 期间不移动，结束后恢复', () => {
    const e = box({ waves: [] }, [], 0);
    const z = e.spawnZombie('normal', 0, 800)!;
    e.stunZombie(z, 1.5);
    const x0 = z.x;
    advance(e, 1);
    expect(z.x).toBe(x0);
    advance(e, 0.8);
    expect(z.x).toBeLessThan(x0);
  });
});

describe('直线弹道、投手与铁栅门', () => {
  it('铁栅门挡住直线豌豆：只掉护甲，不掉本体', () => {
    const e = box({}, ['peashooter'], 9999);
    give(e, 'peashooter');
    expect(e.plant('peashooter', 0, 0).ok).toBe(true);
    const z = e.spawnZombie('screen', 0, cx(e, 6))!;
    advance(e, 4);
    expect(z.armor).toBeLessThan(1100);
    expect(z.hp).toBe(200);
    expect(!!z.dead).toBe(false);
  });

  it('投手越过铁栅门直接伤害本体', () => {
    const e = box({}, ['cabbage'], 9999);
    give(e, 'cabbage');
    expect(e.plant('cabbage', 0, 0).ok).toBe(true);
    const z = e.spawnZombie('screen', 0, cx(e, 5))!;
    advance(e, 2.6);
    expect(z.armor).toBe(1100);
    expect(z.hp).toBeLessThan(200);
  });

  it('路障/铁桶吃物理伤害；磁力菇只吸金属护甲（铁桶/铁门/头盔），不吸路障', () => {
    const e = box({ scene: 'night' }, ['magnet'], 9999);
    give(e, 'magnet');
    e.addPlantEntity('magnet', 0, 0);
    const bucket = e.spawnZombie('bucket', 0, cx(e, 0) + 150)!;
    const cone = e.spawnZombie('cone', 1, cx(e, 0) + 150)!;
    e.drainEvents();
    advance(e, 1.0);
    expect(bucket.armor).toBe(0);
    expect(cone.armor).toBe(370);
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'magnetPull' && ev.text === 'bucket')).toBe(true);
  });

  it('磁力菇吸走足球头盔、已搭好的梯子与跳跳杆，并逼出地下矿工', () => {
    const mk = () => {
      const e = box({ scene: 'night' }, ['magnet'], 9999);
      e.addPlantEntity('magnet', 0, 0);
      return e;
    };
    // 足球头盔
    const e1 = mk();
    const football = e1.spawnZombie('football', 0, cx(e1, 0) + 160)!;
    advance(e1, 1.0);
    expect(football.armor).toBe(0);
    expect(e1.drainEvents().some((ev) => ev.type === 'magnetPull' && ev.text === 'football')).toBe(true);
    // 已搭好的梯子（附近没有僵尸时才会吸梯子）
    const e2 = mk();
    e2.ladders.push({ row: 1, col: 2, x: cx(e2, 2), y: e2.rowY(1), age: 0 });
    advance(e2, 1.0);
    expect(e2.ladders.length).toBe(0);
    expect(e2.drainEvents().some((ev) => ev.type === 'magnetPull' && ev.text === 'ladderField')).toBe(true);
    // 跳跳杆
    const e3 = mk();
    const jack = e3.spawnZombie('jack', 0, cx(e3, 0) + 160)!;
    advance(e3, 1.0);
    expect(jack.jumpLeft).toBe(0);
    expect(jack.pogoBroken).toBe(true);
    expect(jack.baseSpeed).toBeLessThan(30);
    expect(e3.drainEvents().some((ev) => ev.type === 'magnetPull' && ev.text === 'pogo')).toBe(true);
    // 矿镐：逼出地下矿工并调头向右离场
    const e4 = mk();
    const digger = e4.spawnZombie('digger', 0, cx(e4, 0) + 160)!;
    advance(e4, 1.0);
    expect(digger.underground).toBe(false);
    expect(digger.dir).toBe(1);
    expect(e4.drainEvents().some((ev) => ev.type === 'magnetPull' && ev.text === 'pickaxe')).toBe(true);
  });

  it('磁力菇有 12 秒冷却：一次只吸一个目标', () => {
    const e = box({ scene: 'night' }, ['magnet'], 9999);
    give(e, 'magnet');
    e.addPlantEntity('magnet', 0, 0);
    const a = e.spawnZombie('bucket', 0, cx(e, 0) + 140)!;
    const b = e.spawnZombie('bucket', 0, cx(e, 0) + 250)!;
    a.baseSpeed = 0; // 原地站定，只观察磁力菇冷却（避免走到近前啃掉磁力菇）
    b.baseSpeed = 0;
    advance(e, 1.0);
    expect(a.armor).toBe(0);
    expect(b.armor).toBe(1100);
    advance(e, 10);
    expect(b.armor).toBe(1100);
    advance(e, 2.2);
    expect(b.armor).toBe(0);
  });
});

describe('撑杆、海豚、跳跳与高坚果', () => {
  it('撑杆跳越过普通坚果（不伤害它），但被高坚果挡住并开始啃食', () => {
    const e = box({}, ['wallnut', 'tallnut'], 9999);
    give(e, 'wallnut', 'tallnut');
    expect(e.plant('wallnut', 0, 2).ok).toBe(true);
    const pole = e.spawnZombie('pole', 0, cx(e, 2) + 40)!;
    e.drainEvents();
    advance(e, 0.1);
    expect(hasEvent(e.drainEvents(), 'vault')).toBe(true);
    expect(pole.vault).toBeTruthy();
    advance(e, 1.5);
    expect(pole.vault).toBeUndefined();
    expect(pole.jumpLeft).toBe(0);
    expect(pole.x).toBeLessThan(cx(e, 2));
    expect(e.plantAtLayer(0, 2, 'main')?.hp).toBe(4000);

    expect(e.plant('tallnut', 1, 2).ok).toBe(true);
    const pole2 = e.spawnZombie('pole', 1, cx(e, 2) + 40)!;
    e.drainEvents();
    advance(e, 0.2);
    const evs = e.drainEvents();
    expect(hasEvent(evs, 'jumpBlocked')).toBe(true);
    expect(pole2.jumpLeft).toBe(0);
    expect(pole2.vault).toBeUndefined();
    advance(e, 1.5);
    expect(e.plantAtLayer(1, 2, 'main')!.hp).toBeLessThan(8000);
  });

  it('海豚骑士在泳池：越过普通阻挡，被高坚果挡住', () => {
    const e = box({ scene: 'pool' }, ['tallnut', 'wallnut'], 9999);
    e.addPlantEntity('wallnut', 2, 2);
    e.addPlantEntity('tallnut', 3, 2);
    const d1 = e.spawnZombie('dolphin', 2, cx(e, 2) + 40)!;
    const d2 = e.spawnZombie('dolphin', 3, cx(e, 2) + 40)!;
    e.drainEvents();
    advance(e, 0.2);
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'vault' && ev.text === 'dolphin')).toBe(true);
    expect(evs.some((ev) => ev.type === 'jumpBlocked' && ev.text === 'dolphin')).toBe(true);
    advance(e, 1.2);
    expect(d1.vault).toBeUndefined();
    expect(d1.baseSpeed).toBeLessThan(30);
    expect(d2.jumpLeft).toBe(0);
    expect(e.plantAtLayer(2, 2, 'main')?.hp).toBe(4000);
    expect(e.plantAtLayer(3, 2, 'main')!.hp).toBeLessThan(8000);
  });

  it('跳跳僵尸连续越过普通植物，高坚果挡下并废掉跳杆', () => {
    const e = box({}, ['wallnut', 'tallnut'], 9999);
    e.addPlantEntity('wallnut', 0, 4);
    e.addPlantEntity('wallnut', 0, 1);
    const jack = e.spawnZombie('jack', 0, cx(e, 4) + 40)!;
    advance(e, 1.2);
    expect(jack.x).toBeLessThan(cx(e, 4));
    advance(e, 8);
    expect(jack.x).toBeLessThan(cx(e, 1));
    expect(e.plantAtLayer(0, 4, 'main')?.hp).toBe(4000);
    expect(e.plantAtLayer(0, 1, 'main')?.hp).toBe(4000);

    e.addPlantEntity('tallnut', 1, 2);
    const jack2 = e.spawnZombie('jack', 1, cx(e, 2) + 40)!;
    e.drainEvents();
    advance(e, 0.4);
    expect(hasEvent(e.drainEvents(), 'jumpBlocked')).toBe(true);
    expect(jack2.pogoBroken).toBe(true);
    expect(jack2.jumpLeft).toBe(0);
    expect(jack2.baseSpeed).toBeLessThan(30);
  });
});

describe('气球、三叶草与香蒲', () => {
  it('普通直线射手打不到气球；仙人掌可击破气球，落地后正常受伤', () => {
    const pea = box({}, ['peashooter'], 9999);
    give(pea, 'peashooter');
    pea.plant('peashooter', 0, 0);
    const b1 = pea.spawnZombie('balloon', 0, cx(pea, 6))!;
    advance(pea, 4);
    expect(b1.hp).toBe(200);
    expect(b1.flying).toBe(true);

    const cac = box({}, ['cactus'], 9999);
    give(cac, 'cactus');
    cac.plant('cactus', 0, 0);
    const b2 = cac.spawnZombie('balloon', 0, cx(cac, 6))!;
    advance(cac, 3.2);
    expect(b2.flying).toBe(false);
    expect(b2.balloonPopped).toBe(true);
    expect(b2.hp).toBeLessThan(200);
  });

  it('三叶草吹走全场气球僵尸（不计入击杀之外的额外效果）并驱散浓雾 15 秒', () => {
    const e = box({ scene: 'fog' }, ['blover'], 9999);
    give(e, 'blover');
    const balloon = e.spawnZombie('balloon', 0, 700)!;
    const normal = e.spawnZombie('normal', 1, 700)!;
    e.drainEvents();
    expect(e.plant('blover', 0, 4).ok).toBe(true);
    expect(balloon.dead).toBe(true);
    expect(!!normal.dead).toBe(false);
    expect(e.stats.kills).toBe(1);
    expect(hasEvent(e.drainEvents(), 'blown')).toBe(true);
    expect(e.fogClearTimer).toBe(15);
    advance(e, 2);
    expect(e.fogClearTimer).toBeGreaterThan(12.9);
    expect(e.fogClearTimer).toBeLessThan(13.1);
  });

  it('香蒲必须种在睡莲上，可跨行追踪并击落气球', () => {
    const e = box({ scene: 'pool' }, ['lilypad', 'cattail'], 9999);
    give(e, 'lilypad', 'cattail');
    expect(e.plant('cattail', 2, 0).reason).toBe('needs-lilypad');
    expect(e.plant('lilypad', 2, 0).ok).toBe(true);
    expect(e.plant('cattail', 2, 0).ok).toBe(true);
    const balloon = e.spawnZombie('balloon', 0, cx(e, 7))!;
    advance(e, 11);
    expect(balloon.dead).toBe(true);
    expect(e.stats.kills).toBe(1);
  });

  it('气球飞过割草机与植物：不会触发割草机，抵达房屋判负', () => {
    const e = box({ waves: [] }, [], 0);
    const b = e.spawnZombie('balloon', 0, HOUSE_X + 12)!;
    advance(e, 1.5);
    expect(e.outcome).toBe('lost');
    expect(e.endReason).toBe('house');
    expect(e.mowers.every((m) => !m.used)).toBe(true);
    expect(!!b.dead).toBe(false);
  });
});

describe('一次性植物：土豆雷、樱桃炸弹、火爆辣椒、窝瓜', () => {
  it('土豆雷：未准备完成不触发；准备完成后炸死触发范围内的僵尸', () => {
    const e = box({ waves: [] }, [], 0);
    const mine = e.addPlantEntity('potatomine', 0, 2);
    const z = e.spawnZombie('normal', 0, cx(e, 2) + 60)!;
    advance(e, 0.3);
    expect(!!z.dead).toBe(false);
    expect(mine.triggered).toBe(false);
    mine.timer = 0.05; // 模拟已接近准备完成
    e.drainEvents();
    advance(e, 0.6);
    expect(z.dead).toBe(true);
    expect(e.stats.kills).toBe(1);
    expect(e.plants.length).toBe(0);
    expect(hasEvent(e.drainEvents(), 'explosion')).toBe(true);
  });

  it('樱桃炸弹延迟 1 秒后爆炸，覆盖 3×3 范围（半径 150），行距 2 与远处僵尸不受影响', () => {
    const e = box({ waves: [] }, [], 0);
    e.addPlantEntity('cherrybomb', 1, 2);
    const near = [
      e.spawnZombie('normal', 0, cx(e, 2) + 20),
      e.spawnZombie('normal', 1, cx(e, 2) + 60),
      e.spawnZombie('normal', 2, cx(e, 2) - 40),
    ];
    const farRow = e.spawnZombie('normal', 3, cx(e, 2))!;
    const farX = e.spawnZombie('normal', 1, cx(e, 2) + 200)!;
    advance(e, 0.5);
    expect(near.every((z) => !z!.dead)).toBe(true);
    expect(e.plants.length).toBe(1);
    advance(e, 0.7);
    expect(near.every((z) => z!.dead)).toBe(true);
    expect(!!farRow.dead).toBe(false);
    expect(!!farX.dead).toBe(false);
    expect(e.plants.length).toBe(0);
    expect(e.stats.kills).toBe(3);
  });

  it('火爆辣椒延迟 0.8 秒后烧尽一整行，不影响其他行', () => {
    const e = box({ waves: [] }, [], 0);
    e.addPlantEntity('jalapeno', 0, 2);
    const a = e.spawnZombie('bucket', 0, cx(e, 7), { })!;
    const b = e.spawnZombie('normal', 0, cx(e, 1) - 60)!;
    const other = e.spawnZombie('normal', 1, cx(e, 7))!;
    advance(e, 0.5);
    expect(!!a.dead).toBe(false);
    advance(e, 0.5);
    expect(a.dead).toBe(true);
    expect(b.dead).toBe(true);
    expect(!!other.dead).toBe(false);
    expect(e.plants.length).toBe(0);
  });

  it('窝瓜触发后短暂跃起砸下，秒杀落点附近的僵尸；远处僵尸不触发', () => {
    const e = box({ waves: [] }, [], 0);
    const squash = e.addPlantEntity('squash', 0, 2);
    const z = e.spawnZombie('normal', 0, cx(e, 2) + 80)!;
    const otherRow = e.spawnZombie('normal', 1, cx(e, 2) + 60)!;
    advance(e, 0.1);
    expect(squash.triggered).toBe(true);
    expect(!!z.dead).toBe(false);
    advance(e, 0.5);
    expect(z.dead).toBe(true);
    expect(!!otherRow.dead).toBe(false);
    expect(e.plants.length).toBe(0);

    const e2 = box({ waves: [] }, [], 0);
    const sq2 = e2.addPlantEntity('squash', 0, 2);
    const far = e2.spawnZombie('normal', 0, cx(e2, 2) + 260)!;
    advance(e2, 0.5);
    expect(sq2.triggered).toBe(false);
    expect(far.x).toBeGreaterThan(cx(e2, 2) + 150);
    expect(e2.plants.length).toBe(1);
  });
});

describe('玉米加农炮、大嘴花、地刺、墓碑与矿工', () => {
  it('玉米加农炮：20 秒装填、最小射程 210、手动落点 3×3 爆炸、发射后重新装填', () => {
    const e = box({ waves: [] }, ['corncannon'], 9999);
    give(e, 'corncannon');
    const p = e.addPlantEntity('corncannon', 0, 0);
    expect(e.canFireCorn(p.uid, 0, 3).reason).toBe('not-loaded');
    expect(e.fireCorn(p.uid, 0, 3).reason).toBe('not-loaded');
    advance(e, 20.2);
    expect(p.loaded).toBe(true);
    expect(e.canFireCorn(p.uid, 0, 0).reason).toBe('too-close');
    expect(e.canFireCorn(p.uid, 0, 2).reason).toBe('too-close');
    expect(e.canFireCorn(p.uid, 0, 9).reason).toBe('out-of-bounds');
    expect(e.canFireCorn(p.uid, 0, 3)).toEqual({ ok: true, reason: 'ok' });
    expect(e.canFireCorn(99999, 0, 3).reason).toBe('no-target');

    const row0 = e.spawnZombie('bucket', 0, cx(e, 3))!;
    const row1 = e.spawnZombie('normal', 1, cx(e, 3) + 60)!;
    const row2 = e.spawnZombie('normal', 2, cx(e, 3))!;
    const far = e.spawnZombie('normal', 0, cx(e, 3) + 170)!;
    e.drainEvents();
    const r = e.fireCorn(p.uid, 0, 3);
    expect(r.ok).toBe(true);
    expect(row0.dead).toBe(true);
    expect(row1.dead).toBe(true);
    expect(!!row2.dead).toBe(false);
    expect(!!far.dead).toBe(false);
    expect(p.loaded).toBe(false);
    expect(p.timer).toBeCloseTo(20, 5);
    const evs = e.drainEvents();
    expect(hasEvent(evs, 'cannonFire')).toBe(true);
    expect(hasEvent(evs, 'explosion')).toBe(true);
    advance(e, 19);
    expect(p.loaded).toBe(false);
    advance(e, 1.3);
    expect(p.loaded).toBe(true);
  });

  it('大嘴花：吞掉前方地面僵尸并咀嚼 14 秒，咀嚼期间无法再次吞食；不吃巨人/车辆', () => {
    const e = box({ waves: [] }, [], 0);
    const chomper = e.addPlantEntity('chomper', 0, 2);
    const z1 = e.spawnZombie('normal', 0, cx(e, 2) + 60)!;
    advance(e, 0.1);
    expect(z1.dead).toBe(true);
    expect(chomper.chew).toBeGreaterThan(13.5);
    const z2 = e.spawnZombie('normal', 0, cx(e, 2) + 60)!;
    advance(e, 0.3);
    expect(!!z2.dead).toBe(false);
    chomper.chew = 0.05;
    advance(e, 0.15);
    expect(z2.dead).toBe(true);

    const e2 = box({ waves: [] }, [], 0);
    e2.addPlantEntity('chomper', 0, 2);
    const giant = e2.spawnZombie('gargantuar', 0, cx(e2, 2) + 60)!;
    const car = e2.spawnZombie('zomboni', 1, cx(e2, 2) + 60)!;
    advance(e2, 0.5);
    expect(!!giant.dead).toBe(false);
    expect(!!car.dead).toBe(false);
  });

  it('地刺：扎地面僵尸、扎冰车；冰车会碾碎地刺；地刺王可承受两次碾压', () => {
    const e = box({ waves: [] }, [], 0);
    const spike = e.addPlantEntity('spikeweed', 0, 4);
    const normal = e.spawnZombie('normal', 0, cx(e, 4))!;
    advance(e, 0.8);
    expect(normal.hp).toBeLessThan(200);
    expect(spike.hp).toBe(200);

    // 地刺扎车（不触发碾压的时机）
    const e2 = box({ waves: [] }, [], 0);
    const sp2 = e2.addPlantEntity('spikeweed', 0, 4);
    sp2.timer = 0.05;
    const car = e2.spawnZombie('zomboni', 0, cx(e2, 4) + 55)!;
    advance(e2, 0.12);
    expect(car.vehicleHp).toBeLessThan(900);
    expect(car.hp).toBeLessThan(300);
    expect(sp2.hp).toBe(200);

    // 冰车贴脸碾碎地刺
    const e3 = box({ waves: [] }, [], 0);
    e3.addPlantEntity('spikeweed', 0, 4);
    const car3 = e3.spawnZombie('zomboni', 0, cx(e3, 4) + 10)!;
    e3.drainEvents();
    advance(e3, 0.1);
    expect(hasEvent(e3.drainEvents(), 'crush')).toBe(true);
    expect(e3.plants.length).toBe(0);
    expect(e3.stats.plantsLost).toBe(1);
    expect(!!car3.dead).toBe(false);

    // 地刺王：第一次碾压剩 700 血，第二次才碎
    const e4 = box({ waves: [] }, [], 0);
    const rock = e4.addPlantEntity('spikerock', 0, 4);
    e4.spawnZombie('zomboni', 0, cx(e4, 4) + 10);
    advance(e4, 0.1);
    expect(rock.hp).toBe(700);
    expect(e4.plants.length).toBe(1);
    e4.spawnZombie('zomboni', 0, cx(e4, 4) + 10);
    advance(e4, 0.1);
    expect(e4.plants.length).toBe(0);
    expect(e4.stats.plantsLost).toBe(1);
  });

  it('夜幕：墓碑按间隔生成且有数量上限；墓碑上的植物不能种普通植物', () => {
    const e = box({ scene: 'night', graveEvery: 0.5, maxGraves: 3 }, [], 0);
    advance(e, 5);
    expect(e.graves.length).toBe(3);
    for (const g of e.graves) {
      expect(g.row).toBeGreaterThanOrEqual(0);
      expect(g.row).toBeLessThan(5);
      expect(g.col).toBeGreaterThanOrEqual(2);
      expect(g.col).toBeLessThanOrEqual(7);
    }
    const before = e.graves.length;
    advance(e, 5);
    expect(e.graves.length).toBe(before);
  });

  it('矿工：地下潜行到最左侧后反向出土，啃食后排植物；无植物时从右侧离场', () => {
    const e = box({ waves: [] }, [], 0);
    const digger = e.spawnZombie('digger', 0, ZOMBIE_SPAWN_X)!;
    expect(digger.underground).toBe(true);
    advance(e, 1);
    expect(digger.x).toBeLessThan(ZOMBIE_SPAWN_X - 60);
    e.drainEvents();
    advance(e, 17.2);
    expect(digger.underground).toBe(false);
    expect(digger.dir).toBe(1);
    expect(hasEvent(e.drainEvents(), 'digEmerge')).toBe(true);
    advance(e, 42);
    expect(e.activeZombies()).toBe(0);
    expect(e.stats.kills).toBe(0);
    expect(e.outcome).toBe('playing');
  });

  it('矿工出土后反向啃食第 0 列植物', () => {
    const e = box({ waves: [] }, [], 0);
    e.addPlantEntity('wallnut', 0, 0);
    const digger = e.spawnZombie('digger', 0, ZOMBIE_SPAWN_X)!;
    advance(e, 18.3);
    expect(digger.underground).toBe(false);
    expect(digger.dir).toBe(1);
    advance(e, 2.5);
    expect(e.plantAtLayer(0, 0, 'main')!.hp).toBeLessThan(4000);
  });
});

describe('梯子、南瓜头、飞贼与巨人', () => {
  it('梯子僵尸搭梯后自己与后续僵尸都能直接翻越该格（不再啃食）', () => {
    const e = box({ waves: [] }, ['wallnut'], 9999);
    give(e, 'wallnut');
    expect(e.plant('wallnut', 0, 3).ok).toBe(true);
    const lad = e.spawnZombie('ladder', 0, cx(e, 3) + 60)!;
    e.drainEvents();
    advance(e, 0.8);
    expect(hasEvent(e.drainEvents(), 'ladderPlace')).toBe(true);
    expect(e.ladders.length).toBe(1);
    expect(e.ladders[0]).toMatchObject({ row: 0, col: 3 });
    expect(lad.ladderCarried).toBe(false);
    advance(e, 3);
    expect(lad.x).toBeLessThan(cx(e, 3));
    expect(e.plantAtLayer(0, 3, 'main')?.hp).toBe(4000);

    const follow = e.spawnZombie('normal', 0, cx(e, 3) + 70)!;
    advance(e, 5);
    expect(follow.x).toBeLessThan(cx(e, 3) - 14);
    expect(e.plantAtLayer(0, 3, 'main')?.hp).toBe(4000);
  });

  it('南瓜头作为外壳优先承受啃咬，里面的植物继续输出', () => {
    const e = box({ waves: [] }, ['peashooter', 'pumpkin'], 9999);
    give(e, 'peashooter', 'pumpkin');
    e.plant('peashooter', 0, 2);
    e.plant('pumpkin', 0, 2);
    const z = e.spawnZombie('normal', 0, cx(e, 2) + 36)!;
    z.baseSpeed = 0;
    advance(e, 2.5);
    const pumpkin = e.plantAtLayer(0, 2, 'cover')!;
    const plant = e.plantAtLayer(0, 2, 'main')!;
    expect(pumpkin.hp).toBeLessThan(4000);
    expect(plant.hp).toBe(300);
    expect(z.hp).toBeLessThan(200); // 里面的豌豆射手仍在攻击
  });

  it('巨人的砸击可以一击摧毁普通植物（1800 伤害）', () => {
    const e = box({ waves: [] }, [], 0);
    e.addPlantEntity('peashooter', 0, 2);
    const g = e.spawnZombie('gargantuar', 0, cx(e, 2) + 80)!;
    e.drainEvents();
    advance(e, 3.2);
    expect(e.plantAtLayer(0, 2, 'main')).toBeUndefined();
    expect(e.stats.plantsLost).toBe(1);
    expect(hasEvent(e.drainEvents(), 'smash')).toBe(true);
    expect(!!g.dead).toBe(false);
  });

  it('巨人半血时投掷小鬼到后排（第 0–2 列）', () => {
    const e = box({ waves: [] }, [], 0);
    const g = e.spawnZombie('gargantuar', 0, 800)!;
    g.hp = g.maxHp * 0.5 - 10; // 跌破半血
    e.drainEvents();
    advance(e, 0.2);
    expect(g.impWindup).toBeGreaterThan(0);
    advance(e, 0.7);
    const evs = e.drainEvents();
    expect(hasEvent(evs, 'throwImp')).toBe(true);
    const imp = e.zombies.find((z) => z.type === 'imp');
    expect(imp).toBeTruthy();
    expect(imp!.row).toBe(0);
    expect(imp!.x).toBeLessThanOrEqual(cx(e, 2) + 20 + 1);
    advance(e, 2);
    expect(imp!.landing).toBe(0);
    expect(imp!.x).toBeLessThan(cx(e, 2) + 21);
  });

  it('飞贼优先偷走高价值植物（玉米加农炮），得手后撤离', () => {
    const waves = [{ delay: 0.1, flag: false, huge: false, spawns: [{ type: 'bungee', count: 1, row: 0 }] }];
    const e = box({ waves }, [], 0);
    e.addPlantEntity('sunflower', 0, 0);
    e.addPlantEntity('wintermelon', 0, 5);
    const cannon = e.addPlantEntity('corncannon', 0, 6);
    e.drainEvents();
    advance(e, 4);
    expect(e.plants.some((p) => p.uid === cannon.uid)).toBe(false);
    expect(e.plantAtLayer(0, 0, 'main')?.type).toBe('sunflower');
    expect(e.plantAtLayer(0, 5, 'main')?.type).toBe('wintermelon');
    expect(e.stats.plantsLost).toBe(1);
    const evs = e.drainEvents();
    expect(evs.some((ev) => ev.type === 'steal' && ev.text === 'corncannon')).toBe(true);
    expect(e.activeZombies()).toBe(0);
  });

  it('飞贼垂降期间可被直线火力击落，保住植物', () => {
    const e = box({ waves: [] }, ['gatling'], 9999);
    for (let c = 0; c < 4; c++) {
      give(e, 'gatling');
      expect(e.plant('gatling', 0, c).ok).toBe(true);
    }
    const wm = e.addPlantEntity('melon', 0, 6);
    const bungee = e.spawnZombie('bungee', 0, cx(e, 6) + 72)!;
    bungee.bungeeTargetUid = wm.uid;
    bungee.bungeeTimer = 2.6;
    advance(e, 2.7);
    expect(bungee.dead).toBe(true);
    expect(e.plantAtLayer(0, 6, 'main')?.type).toBe('melon');
    expect(e.stats.plantsLost).toBe(0);
  });
});

describe('割草机与胜负条件', () => {
  it('割草机每行只触发一次：触发后清场，同侧第二只僵尸进入房屋判负', () => {
    const e = box({ waves: [] }, [], 0);
    const first = e.spawnZombie('normal', 1, MOWER_TRIGGER_X + 1)!;
    e.drainEvents();
    advance(e, 0.1);
    const mower = e.mowers.find((m) => m.row === 1)!;
    expect(mower.used).toBe(true);
    expect(mower.active).toBe(true);
    expect(hasEvent(e.drainEvents(), 'mower')).toBe(true);
    expect(e.mowers.filter((m) => m.row !== 1).every((m) => m.available && !m.used)).toBe(true);
    advance(e, 2.5);
    expect(first.dead).toBe(true);
    expect(e.stats.kills).toBe(1);
    expect(mower.active).toBe(false);

    e.spawnZombie('normal', 1, 300);
    advance(e, 13.5);
    expect(e.outcome).toBe('lost');
    expect(e.endReason).toBe('house');
  });

  it('清完最后一波全部僵尸 → 胜利并写入统计', () => {
    const waves = [{ delay: 0.1, flag: false, huge: false, spawns: [{ type: 'normal', count: 1, row: 0 }] }];
    const e = box({ waves }, ['peashooter'], 100, { autoCollect: true });
    e.plant('peashooter', 0, 0);
    e.drainEvents();
    advance(e, 0.2);
    expect(e.currentWave).toBe(1);
    expect(e.waveLabel()).toEqual({ current: 1, total: 1 });
    advance(e, 25);
    expect(e.outcome).toBe('won');
    expect(e.endReason).toBe('waves');
    const res = e.getResult();
    expect(res.outcome).toBe('won');
    expect(res.reason).toBe('waves');
    expect(res.stats.kills).toBe(1);
    expect(res.stats.plantsPlanted).toBe(1);
    expect(res.stats.time).toBeCloseTo(e.time, 6);
    expect(e.stats.sunCollected).toBeGreaterThanOrEqual(0);
    expect(hasEvent(e.drainEvents(), 'win')).toBe(true);
  });

  it('未建防线时割草机只能救一次：第二只僵尸再进同一行 → 失败', () => {
    const e = box({}, [], 0);
    e.spawnZombie('normal', 0, MOWER_TRIGGER_X + 1);
    advance(e, 3);
    expect(e.outcome).toBe('playing');
    expect(e.mowers.find((m) => m.row === 0)!.used).toBe(true);
    expect(e.activeZombies()).toBe(0);
    e.spawnZombie('normal', 0, 300);
    advance(e, 14);
    expect(e.outcome).toBe('lost');
    expect(e.endReason).toBe('house');
  });

  it('波次按间隔依次开启，引导僵尸与教学提示按条件推进', () => {
    const tutorial = [
      { id: 't1', zh: '收集阳光', en: 'Collect sun', done: 'collectSun' as const, count: 1 },
      { id: 't2', zh: '种向日葵', en: 'Plant a Sunflower', done: 'plant' as const, target: 'sunflower', count: 1 },
    ];
    const waves = [
      { delay: 3, flag: false, huge: false, spawns: [{ type: 'normal', count: 1, row: 0 }] },
      { delay: 8, flag: false, huge: false, spawns: [{ type: 'cone', count: 1, row: 1 }] },
    ];
    const e = box({ waves, skySunInterval: 1, skySunFirst: 0.5, tutorial }, ['sunflower'], 50, { autoCollect: true });
    e.drainEvents();
    expect(e.getTutorialStep()?.id).toBe('t1');
    advance(e, 1.2);
    expect(e.getTutorialStep()?.id).toBe('t2');
    expect(e.plant('sunflower', 0, 0).ok).toBe(true);
    advance(e, 0.2);
    expect(e.tutorial?.done).toBe(true);
    expect(e.getTutorialStep()).toBeNull();

    advance(e, 3.2);
    expect(e.currentWave).toBe(1);
    expect(e.waveLabel()).toEqual({ current: 1, total: 2 });
    advance(e, 9);
    expect(e.currentWave).toBe(2);
  });
});
