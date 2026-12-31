import type { Lang, Quality } from '../engine/types';
import { ENDLESS } from '../data/endless';

export const SAVE_KEY = 'zwdzjs.save';
export const SAVE_VERSION = 3;

export interface EndlessRun {
  seed: number;
  wave: number;
  deck: string[];
}

export interface SaveData {
  version: number;
  lang: Lang;
  audio: { muted: boolean; sfx: number; music: number };
  settings: { autoCollect: boolean; quality: Quality; speed: 1 | 2; shake: boolean };
  /** 冒险：已解锁到第几关（1 起始）、已通关关卡、每关上次使用的卡组 */
  adventure: { unlocked: number; cleared: number[]; decks: Record<string, string[]> };
  minigames: Record<string, boolean>;
  vases: Record<string, boolean>;
  izombies: Record<string, boolean>;
  /** 无尽：历史最高波次 + 上次未完成的局（可继续） */
  endless: { bestWave: number; run?: EndlessRun };
  /** 无尽可能用于续玩的种子 */
  totalWins: number;
  totalKills: number;
  updatedAt: number;
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    lang: 'zh',
    audio: { muted: false, sfx: 0.7, music: 0.35 },
    settings: { autoCollect: true, quality: 'high', speed: 1, shake: true },
    adventure: { unlocked: 1, cleared: [], decks: {} },
    minigames: {},
    vases: {},
    izombies: {},
    endless: { bestWave: 0 },
    totalWins: 0,
    totalKills: 0,
    updatedAt: Date.now(),
  };
}

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 24) : [];
}

/**
 * 把任意版本/任意形态的旧存档迁移到当前版本。
 * v1: 无版本号，扁平结构 { unlocked, lang, muted, cleared }
 * v2: 增加 settings / minigames / vases / izombies / endless
 * v3: 增加 adventure.decks、endless.run、totalWins/totalKills、audio.sfx/music 分离
 */
export function migrateSave(raw: unknown): SaveData {
  const out = defaultSave();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, any>;
  const version = typeof r.version === 'number' ? r.version : 1;
  if (typeof r.lang === 'string' && (r.lang === 'zh' || r.lang === 'en')) out.lang = r.lang;

  // ---- v1 扁平字段 ----
  const legacyUnlocked = r.unlocked ?? r?.adventure?.unlocked;
  const legacyCleared = r.cleared ?? r?.adventure?.cleared;
  const legacyMuted = r.muted ?? r?.audio?.muted;
  if (typeof legacyUnlocked === 'number' && Number.isFinite(legacyUnlocked)) {
    out.adventure.unlocked = Math.max(1, Math.min(50, Math.floor(legacyUnlocked)));
  }

  // ---- v2+ 结构 ----
  if (r.audio && typeof r.audio === 'object') {
    out.audio.muted = !!r.audio.muted;
    out.audio.sfx = clamp01(r.audio.sfx, out.audio.sfx);
    out.audio.music = clamp01(r.audio.music, out.audio.music);
  }
  if (typeof legacyMuted === 'boolean') out.audio.muted = legacyMuted;

  if (r.settings && typeof r.settings === 'object') {
    out.settings.autoCollect = r.settings.autoCollect !== false;
    if (['high', 'medium', 'low'].includes(r.settings.quality)) out.settings.quality = r.settings.quality;
    out.settings.speed = r.settings.speed === 2 ? 2 : 1;
    out.settings.shake = r.settings.shake !== false;
  } else if (typeof r.autoCollect === 'boolean') {
    out.settings.autoCollect = r.autoCollect;
  }

  if (Array.isArray(legacyCleared)) {
    const cleared = legacyCleared.map((n: unknown) => Math.floor(Number(n))).filter((n: number) => n >= 1 && n <= 50);
    out.adventure.cleared = Array.from(new Set(cleared)).sort((a, b) => a - b);
  }
  const decks = r?.adventure?.decks;
  if (decks && typeof decks === 'object') {
    for (const [k, v] of Object.entries(decks)) {
      const id = Math.floor(Number(k));
      if (id >= 1 && id <= 50) out.adventure.decks[String(id)] = asStringArray(v);
    }
  }

  for (const key of ['minigames', 'vases', 'izombies'] as const) {
    const src = r[key];
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src)) if (v) out[key][k] = true;
    }
  }
  // v1 可能把迷你游戏/解谜直接记在 cleared 里（900+）
  if (Array.isArray(legacyCleared)) {
    for (const n of legacyCleared) {
      const id = Number(n);
      if (id === 901) out.minigames.gardenRush = true;
      if (id === 902) out.minigames.nightSiege = true;
      if (id === 903) out.minigames.roofBlitz = true;
      if (id === 904) out.minigames.poolParty = true;
    }
  }

  if (r.endless && typeof r.endless === 'object') {
    const bw = Math.floor(Number(r.endless.bestWave) || 0);
    out.endless.bestWave = Math.max(0, bw);
    const run = r.endless.run;
    if (run && typeof run === 'object' && Number.isFinite(Number(run.seed)) && Number(run.wave) >= 1) {
      out.endless.run = {
        seed: (Number(run.seed) >>> 0) || 1,
        wave: Math.max(1, Math.floor(Number(run.wave)) || 1),
        deck: asStringArray(run.deck).length ? asStringArray(run.deck) : [...ENDLESS.defaultDeck],
      };
    }
  } else if (typeof r.bestWave === 'number') {
    out.endless.bestWave = Math.max(0, Math.floor(r.bestWave));
  }

  out.totalWins = Math.max(0, Math.floor(Number(r.totalWins) || 0));
  out.totalKills = Math.max(0, Math.floor(Number(r.totalKills) || 0));
  out.version = SAVE_VERSION;
  out.updatedAt = Date.now();
  // 解锁数至少要覆盖已通关的关卡 + 1
  const maxCleared = out.adventure.cleared.length ? Math.max(...out.adventure.cleared) : 0;
  out.adventure.unlocked = Math.max(out.adventure.unlocked, Math.min(50, maxCleared + 1));
  void version;
  return out;
}

/** 从 localStorage 载入；损坏时回退到默认存档（不抛异常） */
export function loadSave(): SaveData {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return defaultSave();
    return migrateSave(JSON.parse(text));
  } catch {
    return defaultSave();
  }
}

export function persistSave(data: SaveData): boolean {
  data.updatedAt = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** 导出存档为可复制的文本 */
export function exportSave(data: SaveData): string {
  return JSON.stringify({ ...data, exportedAt: new Date().toISOString(), game: 'zwdzjs' }, null, 2);
}

/** 导入存档：校验基本形状，非法则抛出可读错误 */
export function importSave(text: string): SaveData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('INVALID_JSON');
  }
  if (!raw || typeof raw !== 'object') throw new Error('INVALID_SAVE');
  const migrated = migrateSave(raw);
  return migrated;
}
