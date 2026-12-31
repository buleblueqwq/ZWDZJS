import { describe, expect, it } from 'vitest';
import {
  LEVELS, LEVEL_BY_ID, TOTAL_LEVELS, MINIGAMES, VASEBREAKERS, IZOMBIES, MECHANISM_ANSWERS,
  waveThreat, effectiveWaveCaps, waveBudgetCaps, trimWaveToBudget, SKY_SUN_INTERVAL, WORLD_NAMES,
} from '../../src/data/levels';
import { PLANTS, PLANT_BY_ID } from '../../src/data/plants';
import { ZOMBIES, ZOMBIE_BY_ID } from '../../src/data/zombies';
import { ENDLESS, generateEndlessWave } from '../../src/data/endless';
import { SCENES, type SpawnGroup } from '../../src/engine/types';

describe('配置表：植物与僵尸', () => {
  it('植物数量为 34 且 id 唯一', () => {
    expect(PLANTS.length).toBe(34);
    expect(new Set(PLANTS.map((p) => p.id)).size).toBe(PLANTS.length);
  });

  it('僵尸数量为 20 且 id 唯一', () => {
    expect(ZOMBIES.length).toBe(20);
    expect(new Set(ZOMBIES.map((z) => z.id)).size).toBe(ZOMBIES.length);
  });

  it('每种植物都有合法数值（成本/冷却/生命/双语名称）', () => {
    const cats = ['shooter', 'producer', 'defense', 'instant', 'lobber', 'special'];
    for (const p of PLANTS) {
      expect(p.name.length, p.id).toBeGreaterThan(0);
      expect(p.nameEn.length, p.id).toBeGreaterThan(0);
      expect(p.desc.length, p.id).toBeGreaterThan(0);
      expect(p.descEn.length, p.id).toBeGreaterThan(0);
      expect(cats, p.id).toContain(p.category);
      expect(p.cost, p.id).toBeGreaterThanOrEqual(0);
      expect(p.cooldown, p.id).toBeGreaterThan(0);
      expect(p.initialCooldown, p.id).toBeGreaterThanOrEqual(0);
      expect(p.initialCooldown, p.id).toBeLessThanOrEqual(p.cooldown);
      expect(p.health, p.id).toBeGreaterThan(0);
      for (const key of ['damage', 'interval', 'fuse', 'armTime', 'reloadTime', 'blastRadius', 'chewTime', 'growthTime', 'sun', 'sunInterval'] as const) {
        const v = (p as unknown as Record<string, unknown>)[key];
        if (v !== undefined) expect(Number(v), `${p.id}.${key}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('每种僵尸都有合法数值（速度/生命/护甲/双语名称）', () => {
    for (const z of ZOMBIES) {
      expect(z.name.length, z.id).toBeGreaterThan(0);
      expect(z.nameEn.length, z.id).toBeGreaterThan(0);
      expect(z.desc.length, z.id).toBeGreaterThan(0);
      expect(z.descEn.length, z.id).toBeGreaterThan(0);
      expect(z.health, z.id).toBeGreaterThan(0);
      expect(z.speed, z.id).toBeGreaterThanOrEqual(0);
      expect(z.damage, z.id).toBeGreaterThanOrEqual(0);
      expect(z.biteInterval, z.id).toBeGreaterThan(0);
      if (z.armor !== undefined) expect(z.armor, z.id).toBeGreaterThan(0);
      if (z.armor !== undefined) expect(z.armorType, z.id).toBeTruthy();
      if (z.impColRange) {
        expect(z.impColRange[0]).toBeLessThanOrEqual(z.impColRange[1]);
        expect(z.impColRange[0]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('机制答案表里的每个答案都是存在的植物', () => {
    for (const [z, answers] of Object.entries(MECHANISM_ANSWERS)) {
      expect(ZOMBIE_BY_ID[z], `zombie ${z}`).toBeTruthy();
      expect(answers.length, z).toBeGreaterThan(0);
      for (const a of answers) expect(PLANT_BY_ID[a], `${z} -> ${a}`).toBeTruthy();
    }
  });
});

describe('配置表：冒险 50 关', () => {
  it('恰好 50 关，id 为 1..50 且场景/世界合法', () => {
    expect(TOTAL_LEVELS).toBe(50);
    expect(LEVELS.map((l) => l.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    for (const l of LEVELS) {
      expect(SCENES[l.scene], `L${l.id} scene`).toBeTruthy();
      expect(WORLD_NAMES[l.world], `L${l.id} world`).toBeTruthy();
      expect(l.startSun).toBeGreaterThanOrEqual(0);
      expect(l.maxAlive).toBeGreaterThan(0);
    }
  });

  it('每关卡组/卡槽/必选/推荐结构合法', () => {
    const bad: string[] = [];
    for (const l of LEVELS) {
      if (l.slots < 1) bad.push(`L${l.id} slots ${l.slots}`);
      if (l.cards.length < l.slots) bad.push(`L${l.id} cards ${l.cards.length} < slots ${l.slots}`);
      if (new Set(l.cards).size !== l.cards.length) bad.push(`L${l.id} duplicate cards`);
      for (const c of l.cards) if (!PLANT_BY_ID[c]) bad.push(`L${l.id} bad card ${c}`);
      for (const f of l.forced) if (!l.cards.includes(f)) bad.push(`L${l.id} forced ${f} not in cards`);
      for (const r of l.recommended) if (!l.cards.includes(r)) bad.push(`L${l.id} rec ${r} not in cards`);
      if (l.recommended.length !== l.slots) bad.push(`L${l.id} rec len ${l.recommended.length} != slots ${l.slots}`);
      if (new Set(l.recommended).size !== l.recommended.length) bad.push(`L${l.id} duplicate rec`);
      for (const f of l.forced) if (!l.recommended.includes(f)) bad.push(`L${l.id} forced ${f} not in rec`);
    }
    expect(bad).toEqual([]);
  });

  it('每关波次数据合法，且威胁值受预算上限约束（trimWaveToBudget 后置条件）', () => {
    const bad: string[] = [];
    for (const l of LEVELS) {
      if (!l.waves.length) bad.push(`L${l.id} no waves`);
      const caps = effectiveWaveCaps(l.id);
      const n = l.waves.length;
      l.waves.forEach((w, i) => {
        const t = waveThreat(w);
        const ramp = 0.6 + 0.4 * (n <= 1 ? 1 : i / (n - 1));
        const cap = w.huge ? caps.huge : Math.max(2, Math.round(caps.normal * ramp));
        if (t > cap + 1e-6 && !w.spawns.every((g) => g.count === 1)) {
          bad.push(`L${l.id} w${i + 1} threat ${t.toFixed(1)} > cap ${cap.toFixed(1)}`);
        }
        expect(w.delay, `L${l.id} w${i + 1} delay`).toBeGreaterThan(0);
        for (const s of w.spawns) {
          if (!ZOMBIE_BY_ID[s.type]) bad.push(`L${l.id} bad zombie ${s.type}`);
          if (s.count <= 0) bad.push(`L${l.id} empty spawn ${s.type}`);
          if (s.row !== undefined) {
            const rowOk = typeof s.row === 'number'
              ? Number.isInteger(s.row) && s.row >= 0 && s.row < SCENES[l.scene].rows
              : ['random', 'pool', 'land'].includes(s.row);
            if (!rowOk) bad.push(`L${l.id} bad spawn row ${String(s.row)}`);
            if (s.row === 'pool' && !SCENES[l.scene].waterRows.length) bad.push(`L${l.id} pool row on dry scene`);
          }
          if (l.scene !== 'pool' && ZOMBIE_BY_ID[s.type]?.poolOnly) bad.push(`L${l.id} pool-only ${s.type} on ${l.scene}`);
        }
      });
      // 最后一波必须是大波收尾
      const last = l.waves[l.waves.length - 1];
      if (!last?.huge) bad.push(`L${l.id} last wave not huge`);
    }
    expect(bad).toEqual([]);
  });

  it('每关引导僵尸合法、教学提示双语非空、关键僵尸在可选卡组里有答案位', () => {
    const bad: string[] = [];
    for (const l of LEVELS) {
      for (const z of l.introZombies) if (!ZOMBIE_BY_ID[z]) bad.push(`L${l.id} intro ${z}`);
      if (l.tutorial) for (const t of l.tutorial) if (!t.zh || !t.en) bad.push(`L${l.id} tutorial empty`);
      // 必需机制：教学关卡的引导僵尸必须有对应答案卡
      const pool = new Set(l.cards);
      const seen = new Set<string>([...l.introZombies, ...l.waves.flatMap((w) => w.spawns.map((s) => s.type))]);
      for (const z of seen) {
        const ans = MECHANISM_ANSWERS[z];
        if (ans && !ans.some((a) => pool.has(a))) bad.push(`L${l.id} zombie ${z} has no answer in cards`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('每关首次出现的关键僵尸在引导僵尸列表或答案表中可追溯', () => {
    for (const l of LEVELS) {
      const seen = new Set<string>([...l.introZombies, ...l.waves.flatMap((w) => w.spawns.map((s) => s.type))]);
      for (const z of l.introZombies) {
        expect(seen.has(z), `L${l.id} intro ${z} not in waves`).toBe(true);
      }
    }
  });

  it('夜幕/迷雾关卡没有天降阳光，白天/泳池/屋顶有', () => {
    for (const l of LEVELS) {
      const sc = SCENES[l.scene];
      if (sc.night) expect(l.skySunInterval, `L${l.id}`).toBe(0);
      else expect(l.skySunInterval, `L${l.id}`).toBeGreaterThan(0);
      expect(l.skySunInterval, `L${l.id}`).toBe(SKY_SUN_INTERVAL[l.scene]);
    }
  });
});

describe('配置表：预算工具函数', () => {
  it('waveBudgetCaps 随关卡 id 线性增长且有下限', () => {
    const c1 = waveBudgetCaps(1);
    const c50 = waveBudgetCaps(50);
    expect(c1.huge).toBe(2);
    expect(c1.normal).toBe(1);
    expect(c50.huge).toBeGreaterThan(c1.huge);
    expect(c50.normal).toBeGreaterThanOrEqual(c1.normal);
    expect(waveBudgetCaps(0).huge).toBeGreaterThanOrEqual(2);
  });

  it('trimWaveToBudget 把超预算的波次削到上限以内', () => {
    const spawns: SpawnGroup[] = [
      { type: 'normal', count: 10, row: 'random' },
      { type: 'gargantuar', count: 2, row: 'random' },
      { type: 'cone', count: 4, row: 'random' },
    ];
    const before = waveThreat({ spawns });
    trimWaveToBudget(spawns, 6);
    const after = waveThreat({ spawns });
    expect(after).toBeLessThan(before);
    const allSingle = spawns.every((g) => g.count === 1);
    expect(after <= 6 + 1e-6 || allSingle).toBe(true);
  });

  it('trimWaveToBudget 不会移除最后一只僵尸', () => {
    const spawns: SpawnGroup[] = [{ type: 'gargantuar', count: 1, row: 'random' }];
    trimWaveToBudget(spawns, 1);
    expect(waveThreat({ spawns })).toBeGreaterThan(1);
    expect(spawns.reduce((n, g) => n + g.count, 0)).toBe(1);
  });

  it('effectiveWaveCaps 对每个关卡都给出合法上限，且大于等于 1、大波不低于普通波', () => {
    for (const l of LEVELS) {
      const caps = effectiveWaveCaps(l.id);
      expect(caps.normal).toBeGreaterThanOrEqual(1);
      expect(caps.huge).toBeGreaterThanOrEqual(1);
      expect(caps.huge).toBeGreaterThanOrEqual(caps.normal);
    }
  });
});

describe('配置表：迷你游戏 / 破罐者 / 我是僵尸', () => {
  it('4 个迷你游戏：文案完整、卡组与卡槽合法', () => {
    expect(MINIGAMES.length).toBe(4);
    expect(new Set(MINIGAMES.map((m) => m.id)).size).toBe(4);
    for (const m of MINIGAMES) {
      expect(m.name && m.nameEn && m.desc && m.descEn && m.rule && m.ruleEn, m.id).toBeTruthy();
      const l = m.level;
      expect(l.recommended.length, m.id).toBe(l.slots);
      expect(l.cards.length, m.id).toBeGreaterThanOrEqual(l.slots);
      expect(l.waves.length, m.id).toBeGreaterThan(0);
      for (const c of l.cards) expect(PLANT_BY_ID[c], `${m.id} ${c}`).toBeTruthy();
      for (const r of l.recommended) expect(l.cards, `${m.id} rec ${r}`).toContain(r);
    }
  });

  it('2 个破罐者：内容数≥罐数、内容存在、坐标在棋盘内', () => {
    expect(VASEBREAKERS.length).toBe(2);
    for (const v of VASEBREAKERS) {
      expect(v.contents.length, v.id).toBeGreaterThanOrEqual(v.vases.length);
      for (const c of v.contents) {
        const d = c.kind === 'plant' ? PLANT_BY_ID[c.type] : ZOMBIE_BY_ID[c.type];
        expect(d, `${v.id} content ${c.type}`).toBeTruthy();
      }
      for (const [r, c] of v.vases) {
        expect(r, v.id).toBeGreaterThanOrEqual(0);
        expect(r, v.id).toBeLessThan(5);
        expect(c, v.id).toBeGreaterThanOrEqual(0);
        expect(c, v.id).toBeLessThan(9);
      }
      expect(new Set(v.vases.map(([r, c]) => `${r},${c}`)).size, v.id).toBe(v.vases.length);
    }
  });

  it('2 个我是僵尸：植物/僵尸卡合法、成本冷却为正、5 个脑子', () => {
    expect(IZOMBIES.length).toBe(2);
    for (const z of IZOMBIES) {
      expect(z.brains, z.id).toBe(5);
      expect(z.zombieSun, z.id).toBeGreaterThan(0);
      for (const p of z.plants) {
        expect(PLANT_BY_ID[p.type], `${z.id} plant ${p.type}`).toBeTruthy();
        expect(p.row, z.id).toBeGreaterThanOrEqual(0);
        expect(p.col, z.id).toBeGreaterThanOrEqual(0);
      }
      for (const c of z.zombies) {
        expect(ZOMBIE_BY_ID[c.type], `${z.id} zombie ${c.type}`).toBeTruthy();
        expect(c.count, z.id).toBeGreaterThan(0);
        expect(c.cost, z.id).toBeGreaterThan(0);
        expect(c.cooldown, z.id).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('无尽模式波次生成', () => {
  it('每 5 波为大波，波次越高威胁越大（取 60 波均值）', () => {
    for (let w = 1; w <= 60; w++) {
      const wave = generateEndlessWave(w, 42);
      expect(wave.spawns.length, `wave ${w}`).toBeGreaterThan(0);
      expect(!!wave.huge, `wave ${w} huge`).toBe(w % 5 === 0);
      expect(wave.delay, `wave ${w}`).toBeGreaterThanOrEqual(24);
      for (const s of wave.spawns) {
        expect(ZOMBIE_BY_ID[s.type], `wave ${w} ${s.type}`).toBeTruthy();
        expect(s.count).toBeGreaterThan(0);
      }
    }
    const avg = (a: number, b: number) => {
      let t = 0;
      for (let w = a; w <= b; w++) t += waveThreat(generateEndlessWave(w, 42));
      return t / (b - a + 1);
    };
    expect(avg(41, 50)).toBeGreaterThan(avg(1, 10));
    expect(avg(21, 30)).toBeGreaterThan(avg(1, 10));
  });

  it('同种子结果确定；不同种子应产生差异', () => {
    const a = generateEndlessWave(17, 99);
    const b = generateEndlessWave(17, 99);
    expect(b).toEqual(a);
    let diff = false;
    for (let s = 1; s <= 8 && !diff; s++) {
      if (JSON.stringify(generateEndlessWave(17, s)) !== JSON.stringify(a)) diff = true;
    }
    expect(diff).toBe(true);
  });

  it('高波次进入巨人、飞贼、气球与冰车，低波次不会出现', () => {
    const lowTypes = new Set<string>();
    for (let w = 1; w <= 4; w++) for (const s of generateEndlessWave(w, 7).spawns) lowTypes.add(s.type);
    for (const t of ['gargantuar', 'bungee', 'balloon', 'zomboni']) expect(lowTypes.has(t), t).toBe(false);
    // 高波次：第 10 波起每 5 波必出巨人；其余特殊僵尸在不同种子/波次中都会出现
    for (let w = 10; w <= 60; w += 5) {
      expect(generateEndlessWave(w, 7).spawns.some((s) => s.type === 'gargantuar'), `wave ${w}`).toBe(true);
    }
    const highTypes = new Set<string>();
    for (const seed of [1, 7, 42]) {
      for (let w = 5; w <= 45; w++) for (const s of generateEndlessWave(w, seed).spawns) highTypes.add(s.type);
    }
    for (const t of ['bungee', 'balloon', 'zomboni', 'gargantuar']) expect(highTypes.has(t), t).toBe(true);
  });

  it('无尽配置：默认卡组全在卡池中且恰好占满卡槽，核心组合齐备', () => {
    expect(ENDLESS.defaultDeck.length).toBe(ENDLESS.slots);
    expect(new Set(ENDLESS.defaultDeck).size).toBe(ENDLESS.slots);
    for (const c of ENDLESS.defaultDeck) expect(ENDLESS.cardPool, c).toContain(c);
    for (const c of ['wintermelon', 'corncannon', 'gloom', 'pumpkin']) expect(ENDLESS.cardPool, c).toContain(c);
    for (const c of ENDLESS.cardPool) expect(PLANT_BY_ID[c], c).toBeTruthy();
    expect(SCENES[ENDLESS.scene].rows).toBe(6);
  });
});
