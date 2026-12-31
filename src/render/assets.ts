/**
 * 资源准备：本作不依赖任何外部图片，所有精灵都由代码绘制并缓存。
 * prepareAssets 分片异步预热全部精灵（让首屏进度条真实反映工作量），
 * 单个精灵失败不会阻塞启动，渲染层会自动使用占位图形。
 */
import { PLANTS } from '../data/plants';
import { ZOMBIES } from '../data/zombies';
import {
  ARMOR_SPRITE_H, ARMOR_SPRITE_W, ARMOR_TYPES, PLANT_SPRITE_H, PLANT_SPRITE_W, ZOMBIE_SPRITE_H, ZOMBIE_SPRITE_W,
  getSprite, paintArmor, paintPlant, paintZombieBody, spriteFailed, zombieVariant,
} from './sprites';

export interface AssetProgress {
  done: number;
  total: number;
  failed: number;
}

function safePaint(paint: (g: CanvasRenderingContext2D) => void) {
  return paint;
}

export function getPlantSprite(type: string): HTMLCanvasElement | null {
  const def = PLANTS.find((p) => p.id === type);
  const tint = def?.tint ?? '#5cae43';
  return getSprite(`plant:${type}`, PLANT_SPRITE_W, PLANT_SPRITE_H, safePaint((g) => paintPlant(g, type, tint)));
}

export function getZombieSprite(type: string): HTMLCanvasElement | null {
  const def = ZOMBIES.find((z) => z.id === type);
  const tint = def?.tint ?? '#7f9a76';
  const variant = zombieVariant(type);
  return getSprite(`zombie:${type}`, ZOMBIE_SPRITE_W, ZOMBIE_SPRITE_H, safePaint((g) => paintZombieBody(g, type, tint, variant)));
}

export function getArmorSprite(armorType: string): HTMLCanvasElement | null {
  if (!(ARMOR_TYPES as readonly string[]).includes(armorType)) return null;
  return getSprite(`armor:${armorType}`, ARMOR_SPRITE_W, ARMOR_SPRITE_H, safePaint((g) => paintArmor(g, armorType)));
}

export function spriteWarmSummary(): { failedKeys: number } {
  let n = 0;
  for (const p of PLANTS) if (spriteFailed(`plant:${p.id}`)) n++;
  for (const z of ZOMBIES) if (z.id !== 'zomboni' && spriteFailed(`zombie:${z.id}`)) n++;
  for (const a of ARMOR_TYPES) if (spriteFailed(`armor:${a}`)) n++;
  return { failedKeys: n };
}

/**
 * 分片预热全部精灵。每绘制若干张让出主线程，保证加载进度条可以刷新。
 * 任何一张精灵失败都只记录数量并继续；若整个预热过程抛出异常，调用方（加载界面）会展示重试按钮。
 */
export async function prepareAssets(onProgress?: (p: AssetProgress) => void): Promise<AssetProgress> {
  const tasks: (() => void)[] = [];
  for (const p of PLANTS) tasks.push(() => { getPlantSprite(p.id); });
  for (const z of ZOMBIES) {
    if (z.id === 'zomboni') continue;
    tasks.push(() => { getZombieSprite(z.id); });
  }
  for (const a of ARMOR_TYPES) tasks.push(() => { getArmorSprite(a); });
  tasks.push(() => { paintPlaceholderCheck(); });

  const total = tasks.length;
  let done = 0;
  const report = () => {
    const failed = spriteWarmSummary().failedKeys;
    onProgress?.({ done, total, failed });
  };
  report();
  const CHUNK = 6;
  for (let i = 0; i < tasks.length; i++) {
    tasks[i]();
    done++;
    if (done % CHUNK === 0 || done === total) {
      report();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return { done, total, failed: spriteWarmSummary().failedKeys };
}

/** 占位精灵自检：确认离屏画布可用（不可用时渲染层会改用纯色块） */
let placeholderOk = false;
function paintPlaceholderCheck(): void {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 8;
  placeholderOk = !!c.getContext('2d');
}

export function spritesAvailable(): boolean {
  return placeholderOk;
}
