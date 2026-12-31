import { GameEngine, emptyLevel } from '../../src/engine/engine';
import type { GameEvent, LevelDef } from '../../src/engine/types';

export const STEP = 1 / 60;

/** 构造一个可自由定制的最小关卡用于机制测试 */
export function box(
  over: Partial<LevelDef> = {},
  deck: string[] = [],
  sun = 9999,
  opts: { autoCollect?: boolean; seed?: number } = {},
): GameEngine {
  // 默认放一条永不触发的空波次，避免“0 波关卡开局即胜利”干扰机制测试
  const waves = over.waves && over.waves.length > 0 ? over.waves : [{ delay: 1e9, spawns: [] }];
  const level = emptyLevel({
    id: 7001, name: 'Test', nameEn: 'Test', scene: 'day',
    startSun: sun, skySunInterval: 0, skySunFirst: 0, cards: [...deck], ...over, waves,
  });
  return new GameEngine({
    mode: 'adventure', level, deck, seed: opts.seed ?? 1, autoCollect: opts.autoCollect ?? false,
  });
}

/** 推进指定秒数（固定 1/60 步长） */
export function advance(e: GameEngine, seconds: number): void {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) e.step(STEP);
}

/** 把卡牌冷却清零，便于连续种植 */
export function give(e: GameEngine, ...types: string[]): void {
  for (const t of types) e.cooldowns[t] = 0;
}

export function hasEvent(events: GameEvent[], type: string): boolean {
  return events.some((ev) => ev.type === type);
}

export const cx = (e: GameEngine, col: number): number => e.cellX(col);
