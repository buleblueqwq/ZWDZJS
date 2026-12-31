import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SAVE_KEY, SAVE_VERSION, defaultSave, migrateSave, loadSave, persistSave, exportSave, importSave, type SaveData,
} from '../../src/core/save';
import { ENDLESS } from '../../src/data/endless';

interface MockStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  clear(): void;
  key(i: number): string | null;
  readonly length: number;
  _map: Map<string, string>;
}

function mockStorage(opts: { failGet?: boolean; failSet?: boolean } = {}): MockStorage {
  const map = new Map<string, string>();
  return {
    _map: map,
    getItem(k) {
      if (opts.failGet) throw new Error('storage disabled');
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k, v) {
      if (opts.failSet) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    get length() { return map.size; },
  };
}

let store: MockStorage;
beforeEach(() => {
  store = mockStorage();
  (globalThis as unknown as { localStorage: MockStorage }).localStorage = store;
});
afterEach(() => {
  delete (globalThis as unknown as { localStorage?: MockStorage }).localStorage;
});

describe('存档：默认值与读写', () => {
  it('默认存档结构完整（版本 3、冒险解锁第 1 关、默认音量与设置）', () => {
    const d = defaultSave();
    expect(d.version).toBe(SAVE_VERSION);
    expect(d.lang).toBe('zh');
    expect(d.adventure).toEqual({ unlocked: 1, cleared: [], decks: {} });
    expect(d.minigames).toEqual({});
    expect(d.vases).toEqual({});
    expect(d.izombies).toEqual({});
    expect(d.endless).toEqual({ bestWave: 0 });
    expect(d.audio.muted).toBe(false);
    expect(d.settings.autoCollect).toBe(true);
    expect(d.settings.speed).toBe(1);
    expect(d.totalWins).toBe(0);
    expect(d.totalKills).toBe(0);
  });

  it('保存后刷新可完整恢复（含已通关、卡组、无尽最高波次与续玩进度）', () => {
    const s = defaultSave();
    s.lang = 'en';
    s.audio = { muted: true, sfx: 0.2, music: 0.8 };
    s.settings = { autoCollect: false, quality: 'medium', speed: 2, shake: false };
    s.adventure.unlocked = 5;
    s.adventure.cleared = [1, 2, 3, 4];
    s.adventure.decks = { '1': ['sunflower', 'peashooter'], '4': ['sunflower', 'wallnut', 'potatomine'] };
    s.minigames.gardenRush = true;
    s.vases['vase-day'] = true;
    s.izombies['iz-day'] = true;
    s.endless = { bestWave: 12, run: { seed: 42, wave: 7, deck: ['sunflower', 'cattail'] } };
    s.totalWins = 3;
    s.totalKills = 99;
    expect(persistSave(s)).toBe(true);
    expect(store._map.has(SAVE_KEY)).toBe(true);

    const loaded = loadSave();
    expect(loaded.lang).toBe('en');
    expect(loaded.audio).toEqual({ muted: true, sfx: 0.2, music: 0.8 });
    expect(loaded.settings).toEqual({ autoCollect: false, quality: 'medium', speed: 2, shake: false });
    expect(loaded.adventure).toEqual({ unlocked: 5, cleared: [1, 2, 3, 4], decks: s.adventure.decks });
    expect(loaded.minigames.gardenRush).toBe(true);
    expect(loaded.vases['vase-day']).toBe(true);
    expect(loaded.izombies['iz-day']).toBe(true);
    expect(loaded.endless).toEqual({ bestWave: 12, run: { seed: 42, wave: 7, deck: ['sunflower', 'cattail'] } });
    expect(loaded.totalWins).toBe(3);
    expect(loaded.totalKills).toBe(99);
    expect(loaded.version).toBe(SAVE_VERSION);
  });

  it('空存储返回默认存档；损坏 JSON 或存储不可用时回退默认且不抛异常', () => {
    expect(loadSave()).toEqual(defaultSave());
    store.setItem(SAVE_KEY, '{broken json');
    expect(loadSave().version).toBe(SAVE_VERSION);
    expect(loadSave().adventure.unlocked).toBe(1);
    (globalThis as unknown as { localStorage: MockStorage }).localStorage = mockStorage({ failGet: true });
    const fallback = loadSave();
    expect(fallback.adventure.unlocked).toBe(1);
    expect(fallback.endless.bestWave).toBe(0);
  });

  it('存储配额不足时 persistSave 返回 false 而不抛出', () => {
    (globalThis as unknown as { localStorage: MockStorage }).localStorage = mockStorage({ failSet: true });
    const s = defaultSave();
    expect(persistSave(s)).toBe(false);
  });

  it('清档等价于写回默认存档：再次读取时进度全部归零', () => {
    const s = defaultSave();
    s.adventure.unlocked = 20;
    s.adventure.cleared = [1, 2, 3];
    s.endless = { bestWave: 30, run: { seed: 1, wave: 9, deck: [...ENDLESS.defaultDeck] } };
    s.minigames.gardenRush = true;
    s.totalWins = 8;
    expect(persistSave(s)).toBe(true);
    expect(loadSave().adventure.unlocked).toBe(20);

    expect(persistSave(defaultSave())).toBe(true);
    const fresh = loadSave();
    expect(fresh.adventure).toEqual({ unlocked: 1, cleared: [], decks: {} });
    expect(fresh.endless).toEqual({ bestWave: 0 });
    expect(fresh.minigames).toEqual({});
    expect(fresh.totalWins).toBe(0);
  });
});

describe('存档：版本迁移', () => {
  it('v1 扁平结构：unlocked/cleared/muted/lang/autoCollect 迁移到当前结构，900+ 映射到迷你游戏', () => {
    const v1 = { unlocked: 7, lang: 'en', muted: true, autoCollect: false, cleared: [1, 2, 3, 901] };
    const s = migrateSave(v1);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.lang).toBe('en');
    expect(s.audio.muted).toBe(true);
    expect(s.settings.autoCollect).toBe(false);
    expect(s.adventure.unlocked).toBe(7);
    expect(s.adventure.cleared).toEqual([1, 2, 3]);
    expect(s.minigames.gardenRush).toBe(true);
    expect(s.minigames.nightSiege).toBeUndefined();
  });

  it('v2 结构：保留音频/设置/进度/无尽最高波次，补齐 v3 字段', () => {
    const v2 = {
      version: 2,
      lang: 'zh',
      audio: { muted: false, sfx: 0.3, music: 0.9 },
      settings: { autoCollect: false, quality: 'low', speed: 2, shake: false },
      adventure: { unlocked: 10, cleared: [1, 2, 9] },
      minigames: { gardenRush: true, nightSiege: false },
      vases: { 'vase-day': true },
      izombies: {},
      endless: { bestWave: 9 },
      totalWins: 4,
    };
    const s = migrateSave(v2);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.audio).toEqual({ muted: false, sfx: 0.3, music: 0.9 });
    expect(s.settings).toEqual({ autoCollect: false, quality: 'low', speed: 2, shake: false });
    expect(s.adventure.unlocked).toBe(10);
    expect(s.adventure.cleared).toEqual([1, 2, 9]);
    expect(s.adventure.decks).toEqual({});
    expect(s.minigames).toEqual({ gardenRush: true });
    expect(s.vases).toEqual({ 'vase-day': true });
    expect(s.endless).toEqual({ bestWave: 9 });
    expect(s.totalWins).toBe(4);
    expect(s.endless.run).toBeUndefined();
  });

  it('异常值被钳制：解锁数 1..50、已通关去重排序、音量 0..1、画质与速度回退', () => {
    const s = migrateSave({
      unlocked: 999,
      cleared: [3, 1, 3, 0, 51, -2, '5', 2],
      audio: { muted: 1, sfx: 7, music: -3 },
      settings: { autoCollect: 0, quality: 'ultra', speed: 9, shake: 0 },
      totalWins: -5,
      totalKills: 'abc',
    });
    expect(s.adventure.unlocked).toBe(50);
    expect(s.adventure.cleared).toEqual([1, 2, 3, 5]);
    expect(s.audio.muted).toBe(true);
    expect(s.audio.sfx).toBe(1);
    expect(s.audio.music).toBe(0);
    expect(s.settings.autoCollect).toBe(true); // 仅显式 false 关闭
    expect(s.settings.quality).toBe('high');
    expect(s.settings.speed).toBe(1);
    expect(s.settings.shake).toBe(true);
    expect(s.totalWins).toBe(0);
    expect(s.totalKills).toBe(0);

    const s2 = migrateSave({ unlocked: 2, cleared: [1, 2, 3, 4, 5] });
    expect(s2.adventure.unlocked).toBe(6); // 解锁数至少覆盖已通关最大关 + 1
    const s3 = migrateSave({ unlocked: 1, cleared: Array.from({ length: 50 }, (_, i) => i + 1) });
    expect(s3.adventure.unlocked).toBe(50); // 不超过总关数
    expect(migrateSave({ unlocked: 0 }).adventure.unlocked).toBe(1);
  });

  it('非对象/空值回退默认存档', () => {
    for (const raw of [null, undefined, 'text', 42, true]) {
      const s = migrateSave(raw);
      expect(s.version).toBe(SAVE_VERSION);
      expect(s.adventure.unlocked).toBe(1);
      expect(s.endless.bestWave).toBe(0);
    }
  });

  it('无尽续玩进度校验：非法种子/波次丢弃，空卡组回退默认卡组', () => {
    expect(migrateSave({ endless: { bestWave: 5, run: { seed: 'abc', wave: 3, deck: [] } } }).endless.run).toBeUndefined();
    expect(migrateSave({ endless: { bestWave: 5, run: { seed: 1, wave: 0, deck: [] } } }).endless.run).toBeUndefined();
    expect(migrateSave({ endless: { bestWave: 5, run: 'bad' } }).endless.run).toBeUndefined();
    const ok = migrateSave({ endless: { bestWave: 5, run: { seed: 42, wave: 4.9, deck: [] } } });
    expect(ok.endless.run).toEqual({ seed: 42, wave: 4, deck: [...ENDLESS.defaultDeck] });
    const withDeck = migrateSave({ endless: { bestWave: 9, run: { seed: 7, wave: 3, deck: ['sunflower', 'cattail', 123] } } });
    expect(withDeck.endless.run).toEqual({ seed: 7, wave: 3, deck: ['sunflower', 'cattail'] });
    expect(migrateSave({ endless: { bestWave: -4 } }).endless.bestWave).toBe(0);
  });

  it('冒险卡组存档只接受 1..50 的关卡键，非数组值转空数组', () => {
    const s = migrateSave({ adventure: { unlocked: 3, cleared: [], decks: { '0': ['sunflower'], '1': ['sunflower', 'peashooter'], '51': ['x'], '2': 'oops', '3': ['a', 5, 'b'] } } });
    expect(s.adventure.decks).toEqual({ '1': ['sunflower', 'peashooter'], '2': [], '3': ['a', 'b'] });
  });
});

describe('存档：导出与导入', () => {
  it('导出为带 exportedAt/game 标记的 2 空格缩进 JSON', () => {
    const s = defaultSave();
    s.adventure.unlocked = 4;
    s.adventure.cleared = [1, 2, 3];
    const text = exportSave(s);
    expect(text).toContain('\n  "version": 3');
    const parsed = JSON.parse(text);
    expect(parsed.game).toBe('zwdzjs');
    expect(parsed.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parsed.adventure.unlocked).toBe(4);
    expect(parsed.adventure.cleared).toEqual([1, 2, 3]);
  });

  it('导出文本可被导入还原，导入结果与迁移后的存档一致', () => {
    const s = defaultSave();
    s.lang = 'en';
    s.audio.sfx = 0.4;
    s.settings.quality = 'low';
    s.adventure = { unlocked: 6, cleared: [1, 2, 3, 4, 5], decks: { '2': ['sunflower', 'wallnut'] } };
    s.endless = { bestWave: 17, run: { seed: 777, wave: 5, deck: ['sunflower', 'cattail'] } };
    const imported: SaveData = importSave(exportSave(s));
    expect(imported.version).toBe(SAVE_VERSION);
    expect(imported.lang).toBe('en');
    expect(imported.audio.sfx).toBe(0.4);
    expect(imported.settings.quality).toBe('low');
    expect(imported.adventure).toEqual(s.adventure);
    expect(imported.endless).toEqual(s.endless);
    expect((imported as unknown as Record<string, unknown>).exportedAt).toBeUndefined(); // 未知字段不会进入存档结构
  });

  it('导入非法文本抛出可读错误：非 JSON → INVALID_JSON，非对象 → INVALID_SAVE', () => {
    expect(() => importSave('not-json')).toThrowError('INVALID_JSON');
    expect(() => importSave('{bad')).toThrowError('INVALID_JSON');
    expect(() => importSave('')).toThrowError('INVALID_JSON');
    for (const bad of ['42', '"str"', 'null', 'true']) {
      expect(() => importSave(bad), bad).toThrowError('INVALID_SAVE');
    }
  });

  it('导入旧版（v1）导出文本也能迁移到当前版本', () => {
    const s = importSave(JSON.stringify({ unlocked: 9, cleared: [1, 2, 3, 4, 5, 6, 7, 8], lang: 'en' }));
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.adventure.unlocked).toBe(9);
    expect(s.adventure.cleared).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s.lang).toBe('en');
  });
});
