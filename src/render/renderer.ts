/**
 * Canvas 2D 渲染器：只读取 GameEngine 状态，不修改任何逻辑数据。
 * - 逻辑分辨率固定 1280x720，按容器等比缩放并做 DPR 适配；
 * - 实体位置按 alpha 在 prev 与当前值之间插值（固定步长 + 渲染插值）；
 * - 场景背景按场景键缓存到离屏画布；浓雾、粒子、预览等作为叠加层绘制。
 */
import type { GameEngine } from '../engine/engine';
import { IZ_DEPLOY_MIN_COL } from '../engine/engine';
import {
  BOARD_X, BOARD_Y, BOARD_W, CELL_W, COLS, HOUSE_X, LOGICAL_H, LOGICAL_W,
  type GraveEntity, type LadderEntity, type LevelDef, type LobEntity, type MowerEntity, type PlantEntity,
  type ProjectileEntity, type Quality, type SceneType, type SunEntity, type VaseEntity, type ZombieEntity,
} from '../engine/types';
import { PLANT_BY_ID } from '../data/plants';
import { ZOMBIE_BY_ID } from '../data/zombies';
import { getLang } from '../ui/i18n';
import { getArmorSprite, getPlantSprite, getZombieSprite } from './assets';
import { buildBackgroundImage } from './background';
import { PAL } from './palette';
import { ARMOR_SPRITE_H, ARMOR_SPRITE_W, PLANT_SPRITE_H, PLANT_SPRITE_W, ZOMBIE_SPRITE_H, ZOMBIE_SPRITE_W } from './sprites';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  grav: number;
  kind: 'dot' | 'ring' | 'text' | 'spark';
  text?: string;
  rot?: number;
}

export interface FrameState {
  engine: GameEngine;
  alpha: number;
  uiTime: number;
  hover: { row: number; col: number } | null;
  /** 选中的植物（种植模式）或僵尸类型（我是僵尸模式） */
  selected: string | null;
  shovel: boolean;
  aimUid: number | null;
  particles: Particle[];
  shake: number;
  quality: Quality;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function rrPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

function ellPath(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot: number, fill: string): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private scale = 1;
  private offX = 0;
  private offY = 0;
  private dpr = 1;
  private bg: HTMLCanvasElement | null = null;
  private bgKey = '';
  private fogCanvas: HTMLCanvasElement | null = null;
  private fogCtx: CanvasRenderingContext2D | null = null;

  // 纯视觉状态（不参与逻辑）：受击白闪、死亡淡出、命中火花
  private zPrev = new Map<number, { x: number; y: number; type: string; hp: number; armor: number; cellH: number }>();
  private zFlash = new Map<number, number>();
  private zDying: { type: string; x: number; y: number; cellH: number; t0: number }[] = [];
  private zSparks: { x: number; y: number; t0: number; seed: number }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
  }

  /** 根据容器尺寸与画质调整画布 backing store；每帧渲染前也会调用（尺寸变化时才真正更新） */
  resize(quality: Quality): void {
    const cssW = this.canvas.clientWidth || 1280;
    const cssH = this.canvas.clientHeight || 720;
    const cap = quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, cap));
    const bw = Math.max(2, Math.round(cssW * dpr));
    const bh = Math.max(2, Math.round(cssH * dpr));
    if (this.canvas.width !== bw || this.canvas.height !== bh || this.dpr !== dpr) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.dpr = dpr;
    }
    const s = Math.min(bw / LOGICAL_W, bh / LOGICAL_H);
    this.scale = s;
    this.offX = (bw - LOGICAL_W * s) / 2;
    this.offY = (bh - LOGICAL_H * s) / 2;
  }

  /** 客户端坐标 → 逻辑坐标（1280x720） */
  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = (clientX - rect.left) * (this.canvas.width / Math.max(1, rect.width));
    const py = (clientY - rect.top) * (this.canvas.height / Math.max(1, rect.height));
    return { x: (px - this.offX) / this.scale, y: (py - this.offY) / this.scale };
  }

  render(f: FrameState): void {
    const g = this.ctx;
    if (!g) return;
    const { engine, uiTime } = f;
    this.resize(f.quality);
    const key = engine.level.scene;
    if (this.bgKey !== key || !this.bg) {
      this.bg = this.buildBackground(key, engine.level);
      this.bgKey = key;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0d1410';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    let shx = 0;
    let shy = 0;
    if (f.shake > 0) {
      const amp = Math.min(9, f.shake * 20);
      shx = Math.sin(uiTime * 77) * amp;
      shy = Math.cos(uiTime * 59) * amp * 0.6;
    }
    g.setTransform(this.scale, 0, 0, this.scale, this.offX + shx * this.scale, this.offY + shy * this.scale);
    if (this.bg) g.drawImage(this.bg, 0, 0, LOGICAL_W, LOGICAL_H);
    else {
      g.fillStyle = '#3f6a40';
      g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }

    this.drawGraves(g, engine.graves);
    this.drawLadders(g, engine.ladders);

    // 我是僵尸：部署区与脑子
    if (engine.mode === 'izombie') this.drawIzOverlayBase(g, engine, uiTime);

    // 割草机
    for (const m of engine.mowers) this.drawMower(g, m, engine, uiTime);

    // 植物：按层（底座 → 主植物 → 南瓜头）与行排序
    const plants = engine.plants.slice().sort((a, b) => {
      const la = a.layer === 'support' ? 0 : a.layer === 'main' ? 1 : 2;
      const lb = b.layer === 'support' ? 0 : b.layer === 'main' ? 1 : 2;
      return la - lb || a.row - b.row || a.col - b.col;
    });
    for (const p of plants) this.drawPlant(g, engine, p, uiTime);

    // 陶罐
    for (const v of engine.vases) this.drawVase(g, v, uiTime);

    // 僵尸：按行、x 排序；先处理受击/死亡等纯视觉反馈
    this.updateCombatFx(engine, uiTime);
    this.drawDyingZombies(g, uiTime);
    const zombies = engine.zombies.filter((z) => !z.dead).sort((a, b) => a.row - b.row || a.x - b.x);
    for (const z of zombies) this.drawZombie(g, engine, z, f.alpha, uiTime);
    this.drawHitSparks(g, uiTime);

    // 敌方投掷物 / 抛物线 / 弹道
    for (const e of engine.enemyShots) this.drawEnemyShot(g, e, f.alpha);
    for (const l of engine.lobs) this.drawLob(g, l, f.alpha);
    for (const pr of engine.projectiles) this.drawProjectile(g, pr, f.alpha);

    // 浓雾（在实体之上）
    if (engine.scene.fog) this.drawFog(g, engine, uiTime);

    // 阳光
    if (f.quality !== 'low') {
      for (const s of engine.suns) this.drawSun(g, s, f.alpha, uiTime);
    } else {
      for (const s of engine.suns) this.drawSunSimple(g, s, f.alpha);
    }

    // 粒子
    for (const p of f.particles) this.drawParticle(g, p);

    // 放置 / 工具 / 瞄准预览
    this.drawPreviews(g, engine, f);

    // 横幅
    this.drawBanner(g, engine, uiTime);
  }

  // -------------------------------------------------------------------------
  // 背景
  // -------------------------------------------------------------------------

  private buildBackground(scene: SceneType, level: LevelDef): HTMLCanvasElement {
    return buildBackgroundImage(scene, level);
  }

  // -------------------------------------------------------------------------
  // 场景物件
  // -------------------------------------------------------------------------

  private drawGraves(g: CanvasRenderingContext2D, graves: GraveEntity[]): void {
    for (const gr of graves) {
      if (gr.dead) continue;
      const x = gr.x;
      const y = gr.y + 30;
      const grow = clamp(gr.age * 4, 0, 1);
      g.save();
      g.translate(x, y);
      g.scale(1, grow);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath();
      g.ellipse(0, 0, 30, 8, 0, 0, Math.PI * 2);
      g.fill();
      const grad = g.createLinearGradient(-26, -70, 26, 0);
      grad.addColorStop(0, '#a8a8a8');
      grad.addColorStop(1, '#6f6f72');
      g.fillStyle = grad;
      rrPath(g, -26, -66, 52, 68, 22);
      g.fill();
      g.strokeStyle = '#3f3f44';
      g.lineWidth = 3;
      g.stroke();
      g.fillStyle = 'rgba(50,50,55,0.55)';
      g.fillRect(-18, -30, 36, 3);
      g.fillRect(-18, -22, 26, 3);
      g.font = 'bold 15px Georgia, serif';
      g.textAlign = 'center';
      g.fillStyle = '#4a4a50';
      g.fillText('RIP', 0, -40);
      g.restore();
    }
  }

  private drawLadders(g: CanvasRenderingContext2D, ladders: LadderEntity[]): void {
    for (const l of ladders) {
      if (l.dead) continue;
      g.save();
      g.translate(l.x, l.y + 6);
      g.strokeStyle = '#b98a4a';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(-18, 44);
      g.lineTo(-10, -40);
      g.moveTo(12, 44);
      g.lineTo(20, -40);
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = '#a87a3a';
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        g.beginPath();
        g.moveTo(-18 + t * 8, 38 - t * 74);
        g.lineTo(12 + t * 8, 38 - t * 74);
        g.stroke();
      }
      g.restore();
    }
  }

  private drawMower(g: CanvasRenderingContext2D, m: MowerEntity, engine: GameEngine, uiTime: number): void {
    if (!m.available && !m.active) return;
    const x = lerp(m.prevX, m.x, 1);
    const y = m.y + engine.cellH * 0.22;
    g.save();
    g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath();
    g.ellipse(0, 18, 30, 8, 0, 0, Math.PI * 2);
    g.fill();
    const vib = m.active ? Math.sin(uiTime * 60) * 1.2 : 0;
    // 把手
    g.strokeStyle = '#5a5a62';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-18, -6);
    g.lineTo(-34, -32);
    g.lineTo(-22, -36);
    g.stroke();
    // 车身
    const body = g.createLinearGradient(0, -16, 0, 14);
    body.addColorStop(0, '#E0563A');
    body.addColorStop(1, '#A8320F');
    g.fillStyle = body;
    rrPath(g, -24, -16 + vib, 44, 28, 9);
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = 2.5;
    g.stroke();
    // 引擎
    g.fillStyle = '#7a7f88';
    rrPath(g, -6, -24 + vib, 16, 12, 4);
    g.fill();
    g.fillStyle = '#c8ccd4';
    g.fillRect(8, -22 + vib, 6, 5);
    // 轮子
    g.fillStyle = '#232326';
    for (const wx of [-14, 12]) {
      g.beginPath();
      g.arc(wx, 12, 9, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#c8b88a';
      g.beginPath();
      g.arc(wx, 12, 3.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#232326';
    }
    // 前铲
    g.fillStyle = PAL.metal;
    g.beginPath();
    g.moveTo(18, -14 + vib);
    g.lineTo(32, -6 + vib);
    g.lineTo(30, 12 + vib);
    g.lineTo(18, 6 + vib);
    g.closePath();
    g.fill();
    g.restore();
  }

  private drawIzOverlayBase(g: CanvasRenderingContext2D, engine: GameEngine, uiTime: number): void {
    const x0 = BOARD_X + IZ_DEPLOY_MIN_COL * CELL_W;
    g.fillStyle = 'rgba(255,90,90,0.13)';
    g.fillRect(x0, BOARD_Y, LOGICAL_W - x0, engine.rows * engine.cellH);
    g.strokeStyle = 'rgba(255,120,120,0.6)';
    g.lineWidth = 3;
    g.setLineDash([12, 8]);
    g.beginPath();
    g.moveTo(x0, BOARD_Y);
    g.lineTo(x0, BOARD_Y + engine.rows * engine.cellH);
    g.stroke();
    g.setLineDash([]);
    for (let r = 0; r < engine.rows; r++) {
      if (!engine.brains[r]) continue;
      this.drawBrain(g, 100, engine.rowY(r) + 4, uiTime, r);
    }
  }

  private drawBrain(g: CanvasRenderingContext2D, x: number, y: number, t: number, seed: number): void {
    const bob = Math.sin(t * 3 + seed) * 2;
    g.save();
    g.translate(x, y + bob);
    // 底座阴影
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.beginPath();
    g.ellipse(0, 26, 26, 7, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f08aa8';
    g.strokeStyle = '#8a3a56';
    g.lineWidth = 3;
    // 两个半球
    for (const [ox, oy, r] of [[-9, -4, 17], [9, -4, 17]] as const) {
      g.beginPath();
      g.arc(ox, oy, r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 8, 14, 0, Math.PI);
    g.fill();
    g.stroke();
    // 纹路
    g.strokeStyle = 'rgba(150,50,90,0.55)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(-14, -8);
    g.quadraticCurveTo(-6, -20, 0, -6);
    g.quadraticCurveTo(8, -20, 14, -6);
    g.moveTo(-8, 8);
    g.quadraticCurveTo(0, 0, 8, 8);
    g.stroke();
    g.restore();
  }

  // -------------------------------------------------------------------------
  // 纯视觉战斗反馈：受击白闪、死亡淡出、命中火花
  // -------------------------------------------------------------------------

  private updateCombatFx(engine: GameEngine, t: number): void {
    const alive = new Set<number>();
    for (const z of engine.zombies) {
      if (z.dead) continue;
      alive.add(z.uid);
      const prev = this.zPrev.get(z.uid);
      if (prev) {
        if (z.hp + z.armor < prev.hp + prev.armor - 0.5) {
          this.zFlash.set(z.uid, t + 0.09);
          if (this.zSparks.length > 48) this.zSparks.shift();
          this.zSparks.push({ x: prev.x - 14, y: prev.y - prev.cellH * 0.3, t0: t, seed: (z.uid * 7 + Math.floor(t * 60) * 13) % 97 });
        }
        prev.x = z.x;
        prev.y = z.y;
        prev.hp = z.hp;
        prev.armor = z.armor;
        prev.cellH = engine.cellH;
      } else {
        this.zPrev.set(z.uid, { x: z.x, y: z.y, type: z.type, hp: z.hp, armor: z.armor, cellH: engine.cellH });
      }
    }
    for (const [uid, prev] of [...this.zPrev]) {
      if (alive.has(uid)) continue;
      this.zPrev.delete(uid);
      this.zFlash.delete(uid);
      if (prev.type === 'zomboni') continue;
      if (this.zDying.length > 48) this.zDying.shift();
      this.zDying.push({ type: prev.type, x: prev.x, y: prev.y, cellH: prev.cellH, t0: t });
    }
    if (this.zDying.length) this.zDying = this.zDying.filter((d) => t - d.t0 < 0.26);
    if (this.zSparks.length) this.zSparks = this.zSparks.filter((s) => t - s.t0 < 0.14);
  }

  /** 僵尸死亡：倒地 + 淡出（纯视觉鬼影，不改逻辑） */
  private drawDyingZombies(g: CanvasRenderingContext2D, t: number): void {
    for (const d of this.zDying) {
      const k = clamp((t - d.t0) / 0.26, 0, 1);
      const def = ZOMBIE_BY_ID[d.type];
      const sprite = getZombieSprite(d.type);
      if (!sprite) continue;
      const giant = !!def?.giant;
      const imp = !!def?.imp;
      let h = d.cellH * 0.96;
      if (giant) h = d.cellH * 1.72;
      if (imp) h = d.cellH * 0.64;
      if (d.type === 'catapult') h = d.cellH * 1.02;
      const w = h * (ZOMBIE_SPRITE_W / ZOMBIE_SPRITE_H);
      const bottom = d.y + d.cellH * 0.36;
      g.save();
      g.globalAlpha = (1 - k) * 0.85;
      g.translate(d.x, bottom + k * 8);
      g.rotate(-k * 0.95);
      g.drawImage(sprite, -w * (34 / ZOMBIE_SPRITE_W), -h, w, h);
      g.restore();
    }
  }

  /** 命中火花：3~5 个白绿小圆点向外扩散（120ms） */
  private drawHitSparks(g: CanvasRenderingContext2D, t: number): void {
    for (const s of this.zSparks) {
      const k = clamp((t - s.t0) / 0.14, 0, 1);
      if (t < s.t0) continue;
      g.save();
      g.globalAlpha = 1 - k;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + s.seed * 0.13;
        const dist = 5 + k * 17;
        g.fillStyle = i % 2 === 0 ? '#F2FBE0' : '#B6E06A';
        g.beginPath();
        g.arc(s.x + Math.cos(a) * dist, s.y + Math.sin(a) * dist - k * 5, 2.8 * (1 - k * 0.55), 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
  }

  // -------------------------------------------------------------------------
  // 植物
  // -------------------------------------------------------------------------

  private drawPlant(g: CanvasRenderingContext2D, engine: GameEngine, p: PlantEntity, uiTime: number): void {
    const cellH = engine.cellH;
    const def = PLANT_BY_ID[p.type];
    const sprite = getPlantSprite(p.type);
    const bottom = p.y + cellH * 0.335;
    let h = cellH * 0.88;
    let ratio = PLANT_SPRITE_W / PLANT_SPRITE_H;
    let yOff = 0;
    let xOff = 0;

    if (p.type === 'tallnut') { h *= 1.14; yOff -= 4; }
    if (p.type === 'corncannon') { h *= 1.02; ratio *= 1.3; }
    if (p.type === 'gloom') { h *= 1.05; }
    if (p.type === 'spikeweed' || p.type === 'spikerock') { h *= 0.6; yOff = 6; }
    if (p.type === 'lilypad' || p.type === 'flowerpot') { h *= 0.66; yOff = 8; }
    if (p.type === 'pumpkin') { h *= 1.16; ratio *= 1.2; yOff = 4; }
    if (def?.category === 'lobber') { h *= 0.98; }
    if (p.type === 'sunshroom' && p.grown) { h *= 1.12; }

    const w = h * ratio;
    const isFlat = p.type === 'lilypad' || p.type === 'flowerpot' || p.type === 'spikeweed' || p.type === 'spikerock' || p.type === 'pumpkin';
    const bob = isFlat ? 0 : Math.sin(uiTime * 2.1 + p.uid * 1.3) * 1.5;
    const sway = isFlat ? 0 : Math.sin(uiTime * 1.4 + p.uid * 0.7) * 0.025;
    let scaleX = 1;
    let scaleY = 1;
    if (p.type === 'potatomine' && !p.armed) { scaleY = 0.78; scaleX = 1.08; }
    if (def && def.interval && p.anim > 0) {
      // 开火后的短暂压缩回弹
      const k = Math.sin(clamp(p.anim / 0.25, 0, 1) * Math.PI) * 0.08;
      scaleX *= 1 - k;
      scaleY *= 1 + k;
    }
    if (p.chew && p.chew > 0) {
      const k = Math.sin(uiTime * 16) * 0.05;
      scaleY *= 1 + k;
    }
    // 种植弹跳：0.8 → 1.1 → 1.0（180ms）
    if (p.age >= 0 && p.age < 0.18) {
      const k = clamp(p.age / 0.18, 0, 1);
      const pop = k < 0.45 ? 0.8 + 0.3 * (k / 0.45) : 1.1 - 0.1 * ((k - 0.45) / 0.55);
      scaleX *= pop;
      scaleY *= pop;
    }

    // 脚底椭圆阴影（单独绘制、不随摇摆旋转，不烘焙进贴图）
    {
      const fade = p.fade !== undefined && p.fade > 0 ? clamp(1 - p.fade, 0.3, 1) : 1;
      g.save();
      g.globalAlpha = 0.95 * fade;
      g.fillStyle = PAL.shadow;
      g.beginPath();
      g.ellipse(p.x + xOff, bottom + yOff - 1, w * (isFlat ? 0.43 : 0.33), Math.max(5, cellH * 0.066), 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    g.save();
    g.translate(p.x + xOff, bottom + yOff + bob);
    g.rotate(sway);
    g.scale(scaleX, scaleY);
    if (p.sleeping) g.globalAlpha = 0.92;
    if (p.fade !== undefined && p.fade > 0) g.globalAlpha = clamp(1 - p.fade, 0.3, 1);
    if (sprite) {
      g.drawImage(sprite, -w / 2, -h, w, h);
    } else {
      // 占位图形：多边形 + 首字母
      g.fillStyle = def?.tint ?? '#5cae43';
      rrPath(g, -w * 0.3, -h * 0.85, w * 0.6, h * 0.8, 10);
      g.fill();
      g.strokeStyle = '#1f3a1f';
      g.lineWidth = 2.5;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = 'bold 22px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((p.type[0] || '?').toUpperCase(), 0, -h * 0.45);
    }
    g.restore();

    // 状态标记
    if (p.sleeping) {
      g.save();
      const a = 0.55 + Math.sin(uiTime * 3 + p.uid) * 0.25;
      g.globalAlpha = a;
      g.fillStyle = '#e8f0ff';
      g.strokeStyle = '#2a3a5a';
      g.lineWidth = 2.5;
      g.font = 'bold 18px system-ui, sans-serif';
      g.textAlign = 'center';
      const zy = bottom - h - 4 - ((uiTime * 14 + p.uid * 7) % 12);
      g.strokeText('z', p.x + 14, zy);
      g.fillText('z', p.x + 14, zy);
      g.strokeText('Z', p.x + 26, zy - 8);
      g.fillText('Z', p.x + 26, zy - 8);
      g.restore();
    }
    if (p.type === 'potatomine' && p.armed) {
      const blink = Math.sin(uiTime * 10 + p.uid) > 0;
      g.fillStyle = blink ? '#ffe25a' : '#d84a3a';
      g.beginPath();
      g.arc(p.x + 4, bottom - h + 4, 4, 0, Math.PI * 2);
      g.fill();
    }
    if (p.type === 'corncannon') {
      if (p.loaded) {
        const glow = 0.5 + Math.sin(uiTime * 5) * 0.3;
        g.save();
        g.globalAlpha = glow;
        g.strokeStyle = '#ffe25a';
        g.lineWidth = 3;
        g.beginPath();
        g.ellipse(p.x, bottom - h * 0.35, w * 0.5, h * 0.3, 0, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      } else {
        // 装填进度条
        const total = def?.reloadTime ?? 20;
        const prog = clamp(1 - p.timer / total, 0, 1);
        this.drawBar(g, p.x, bottom - h - 6, 46, 6, '#3a3a3a', prog, '#ffd84a');
      }
    }
    if (p.hp < p.maxHp && p.layer !== 'cover') {
      const ratioHp = clamp(p.hp / p.maxHp, 0, 1);
      this.drawBar(g, p.x, bottom - h - (p.type === 'corncannon' ? 16 : 4), 40, 5, 'rgba(20,20,20,0.7)', ratioHp, ratioHp > 0.5 ? '#7ee06a' : ratioHp > 0.25 ? '#ffd84a' : '#ff6a5a');
    }
  }

  private drawBar(g: CanvasRenderingContext2D, cx: number, y: number, w: number, h: number, bg: string, ratio: number, fg: string): void {
    g.fillStyle = bg;
    g.fillRect(cx - w / 2, y, w, h);
    g.fillStyle = fg;
    g.fillRect(cx - w / 2 + 1, y + 1, Math.max(0, (w - 2) * clamp(ratio, 0, 1)), h - 2);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 1;
    g.strokeRect(cx - w / 2 + 0.5, y + 0.5, w - 1, h - 1);
  }

  // -------------------------------------------------------------------------
  // 僵尸
  // -------------------------------------------------------------------------

  private drawZombie(g: CanvasRenderingContext2D, engine: GameEngine, z: ZombieEntity, alpha: number, uiTime: number): void {
    const cellH = engine.cellH;
    const px = lerp(z.prevX, z.x, alpha);
    const py = lerp(z.prevY, z.y, alpha);

    // 矿工地下潜行
    if (z.underground) {
      g.save();
      g.fillStyle = 'rgba(90,60,35,0.85)';
      g.beginPath();
      g.ellipse(px, py + cellH * 0.26, 26, 10, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(140,100,60,0.7)';
      for (let i = 0; i < 3; i++) {
        const t = (uiTime * 2 + i * 0.33 + z.uid * 0.1) % 1;
        g.beginPath();
        g.arc(px + 20 + t * 26, py + cellH * 0.2 - t * 16, 4 + t * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      return;
    }

    // 冰车
    if (z.type === 'zomboni' && z.vehicleHp > 0 && !z.vehicleBroken) {
      this.drawZomboni(g, px, py + cellH * 0.3);
      const maxV = ZOMBIE_BY_ID.zomboni.vehicleHealth ?? 900;
      this.drawBar(g, px, py + cellH * 0.3 - 88, 60, 6, 'rgba(20,20,20,0.7)', clamp(z.vehicleHp / maxV, 0, 1), '#7ed8ff');
      return;
    }

    // 潜水僵尸潜行中
    if (z.submergedNow) {
      g.save();
      g.strokeStyle = 'rgba(230,248,255,0.75)';
      g.lineWidth = 2.5;
      for (let i = 0; i < 2; i++) {
        g.beginPath();
        g.ellipse(px + (i ? 16 : 0), py + cellH * 0.2 + i * 10, 22 - i * 6, 6, 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.fillStyle = '#e8c84a';
      g.fillRect(px - 5, py - 16, 6, 32);
      g.restore();
      return;
    }

    const def = ZOMBIE_BY_ID[z.type];
    const giant = !!def?.giant;
    const imp = !!def?.imp;
    let h = cellH * 0.96;
    if (giant) h = cellH * 1.72;
    if (imp) h = cellH * 0.64;
    if (z.type === 'catapult') h = cellH * 1.02;
    const ratio = ZOMBIE_SPRITE_W / ZOMBIE_SPRITE_H;
    const w = h * ratio;

    let bottom = py + cellH * 0.36;
    if (z.landing && z.landing > 0) {
      // 飞贼下降：landing 为剩余下落时间，越高越靠上
      bottom -= clamp(z.landing, 0, 1.2) * cellH * 1.6;
    }
    if (z.flying && !z.balloonPopped) bottom -= cellH * 0.46;

    const eatingWobble = z.eating ? Math.sin(z.anim * 18) * 0.07 : 0;
    const sway = Math.sin(z.anim * 6 + z.uid) * 0.035 + eatingWobble + (z.stunTimer > 0 ? Math.sin(uiTime * 30) * 0.08 : 0);
    const pogoBob = z.type === 'jack' && !z.pogoBroken ? Math.abs(Math.sin(z.anim * 8)) * 16 : 0;
    const sprite = getZombieSprite(z.type);
    // 受击：横向抖动 ±2px + 白闪（纯视觉）
    const flash = (this.zFlash.get(z.uid) ?? 0) > uiTime;
    const jitter = flash ? Math.sin(uiTime * 150 + z.uid * 1.7) * 2 : 0;
    const cx = px + jitter;
    const by = bottom - pogoBob;

    // 脚底椭圆阴影（统一落地感）
    g.save();
    g.beginPath();
    g.ellipse(px, py + cellH * 0.36 + 2, w * (giant ? 0.42 : 0.34), Math.max(5.5, cellH * 0.065), 0, 0, Math.PI * 2);
    g.fillStyle = PAL.shadow;
    g.fill();
    g.restore();

    g.save();
    g.translate(cx, by);
    g.rotate(sway * 0.5);
    const dx = -w * (34 / ZOMBIE_SPRITE_W);
    const dy = -h;
    if (sprite) {
      g.drawImage(sprite, dx, dy, w, h);
    } else {
      g.fillStyle = def?.tint ?? '#7f9a76';
      rrPath(g, dx + w * 0.2, dy + h * 0.25, w * 0.6, h * 0.72, 12);
      g.fill();
      g.fillStyle = '#b7c9a4';
      g.beginPath();
      g.arc(dx + w * 0.48, dy + h * 0.2, w * 0.22, 0, Math.PI * 2);
      g.fill();
    }
    // 装甲
    if (z.armor > 0 && z.armorType && z.armorType !== 'newspaper') {
      const as = getArmorSprite(z.armorType);
      if (as) {
        const ax = dx + w * (6 / ZOMBIE_SPRITE_W);
        const ay = dy + h * (-2 / ZOMBIE_SPRITE_H);
        const aw = w * (ARMOR_SPRITE_W / ZOMBIE_SPRITE_W);
        const ah = h * (ARMOR_SPRITE_H / ZOMBIE_SPRITE_H);
        g.drawImage(as, ax, ay, aw, ah);
      }
    }
    // 受击白闪：叠加绘制一次精灵（lighter 提亮）
    if (flash && sprite) {
      g.save();
      g.globalAlpha = 0.6;
      g.globalCompositeOperation = 'lighter';
      g.drawImage(sprite, dx, dy, w, h);
      g.restore();
    }
    g.restore();

    // 减速 / 冻结覆盖层
    const bx = cx - w * 0.42;
    const bt = by - h;
    if (z.freezeTimer > 0) {
      g.save();
      g.globalAlpha = 0.42;
      g.fillStyle = '#B7E8F2';
      rrPath(g, bx, bt, w * 0.84, h * 0.98, 14);
      g.fill();
      g.globalAlpha = 0.9;
      g.strokeStyle = '#E8FAFF';
      g.lineWidth = 3;
      g.stroke();
      g.restore();
    } else if (z.slowTimer > 0) {
      g.save();
      g.globalAlpha = 0.22;
      g.fillStyle = '#9FD3E8';
      rrPath(g, bx, bt, w * 0.84, h * 0.98, 14);
      g.fill();
      g.restore();
    }
    if (z.stunTimer > 0) {
      // 黄油定身
      g.save();
      g.fillStyle = '#FFD54F';
      g.strokeStyle = PAL.ink;
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(cx, bt + 6, w * 0.3, 9, 0.2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();
    }

    // 血条
    const total = z.hp + z.armor;
    const maxTotal = z.maxHp + z.maxArmor;
    if (total < maxTotal - 0.5) {
      const bw = giant ? 70 : 44;
      const y = bt - (z.flying && !z.balloonPopped ? 30 : 8);
      const ratioHp = clamp(z.hp / Math.max(1, z.maxHp), 0, 1);
      const ratioArmor = z.maxArmor > 0 ? clamp(z.armor / z.maxArmor, 0, 1) : 0;
      g.fillStyle = 'rgba(20,20,20,0.7)';
      g.fillRect(cx - bw / 2, y, bw, 6);
      g.fillStyle = ratioHp > 0.5 ? '#7ee06a' : ratioHp > 0.25 ? '#ffd84a' : '#ff6a5a';
      g.fillRect(cx - bw / 2 + 1, y + 1, (bw - 2) * ratioHp, 4);
      if (ratioArmor > 0) {
        g.fillStyle = '#c8ccd4';
        g.fillRect(cx - bw / 2 + 1, y - 4, (bw - 2) * ratioArmor, 3);
      }
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 1;
      g.strokeRect(cx - bw / 2 + 0.5, y + 0.5, bw - 1, 5);
    }

    // 飞贼垂降绳
    if (z.type === 'bungee' && !z.bungeeFlee) {
      g.save();
      g.strokeStyle = 'rgba(60,45,30,0.8)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(cx, bt + 8);
      g.lineTo(cx, 0);
      g.stroke();
      g.restore();
    }
  }

  private drawZomboni(g: CanvasRenderingContext2D, x: number, y: number): void {
    g.save();
    g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath();
    g.ellipse(0, 44, 62, 12, 0, 0, Math.PI * 2);
    g.fill();
    // 车身
    const body = g.createLinearGradient(0, -52, 0, 30);
    body.addColorStop(0, '#9fe0f2');
    body.addColorStop(1, '#3f8ab0');
    g.fillStyle = body;
    rrPath(g, -58, -52, 112, 74, 16);
    g.fill();
    g.strokeStyle = '#1f4a62';
    g.lineWidth = 4;
    g.stroke();
    // 挡风玻璃
    g.fillStyle = 'rgba(220,245,255,0.7)';
    rrPath(g, -34, -44, 44, 26, 8);
    g.fill();
    // 僵尸驾驶员
    g.fillStyle = '#b7c9a4';
    g.beginPath();
    g.arc(-12, -32, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3a1a1a';
    g.fillRect(-18, -33, 4, 4);
    g.fillRect(-10, -33, 4, 4);
    // 排气管
    g.fillStyle = '#6a7680';
    rrPath(g, -20, -78, 12, 30, 4);
    g.fill();
    g.fillStyle = 'rgba(220,230,235,0.6)';
    g.beginPath();
    g.arc(-20, -84, 9, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(-30, -94, 7, 0, Math.PI * 2);
    g.fill();
    // 前部滚轮
    g.fillStyle = '#8ad0e8';
    g.beginPath();
    g.arc(54, 4, 24, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#1f4a62';
    g.lineWidth = 4;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      g.beginPath();
      g.moveTo(54 - Math.cos(a) * 20, 4 - Math.sin(a) * 20);
      g.lineTo(54 + Math.cos(a) * 20, 4 + Math.sin(a) * 20);
      g.stroke();
    }
    // 车轮
    g.fillStyle = '#23303a';
    for (const wx of [-42, -8]) {
      g.beginPath();
      g.arc(wx, 34, 14, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#9fd8ea';
      g.beginPath();
      g.arc(wx, 34, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#23303a';
    }
    // 冰面痕迹
    g.fillStyle = 'rgba(180,235,255,0.35)';
    rrPath(g, -100, 36, 150, 10, 5);
    g.fill();
    g.restore();
  }

  // -------------------------------------------------------------------------
  // 投射物 / 阳光 / 陶罐
  // -------------------------------------------------------------------------

  private drawProjectile(g: CanvasRenderingContext2D, pr: ProjectileEntity, alpha: number): void {
    const x = lerp(pr.prevX, pr.x, alpha);
    const y = lerp(pr.prevY, pr.y, alpha);
    const isHoming = pr.kind === 'homing';
    g.save();
    if (isHoming) {
      g.strokeStyle = 'rgba(201,129,74,0.45)';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(pr.prevX, pr.prevY + 18);
      g.lineTo(x, y + 18);
      g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      g.ellipse(x, y + 48, 7, 3, 0, 0, Math.PI * 2);
      g.fill();
      y !== y ? 0 : 0;
    }
    switch (pr.kind) {
      case 'snow':
        this.orb(g, x, y, 8, '#B7E8F2', '#4A92A0');
        this.orb(g, x - 2, y - 2, 3, 'rgba(255,255,255,0.8)');
        break;
      case 'spike':
        g.fillStyle = PAL.sun;
        g.strokeStyle = PAL.ink;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(x + 8, y);
        g.lineTo(x - 5, y - 6);
        g.lineTo(x - 2, y);
        g.lineTo(x - 5, y + 6);
        g.closePath();
        g.fill();
        g.stroke();
        break;
      case 'homing':
        this.orb(g, x, y, 8, '#C98F55', '#7E4E24');
        this.orb(g, x - 2, y - 2, 3, 'rgba(255,255,255,0.6)');
        break;
      case 'melon':
        this.orb(g, x, y, 12, '#4E9A42', '#2E5E22');
        g.strokeStyle = 'rgba(15,50,20,0.5)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI);
        g.stroke();
        break;
      case 'wintermelon':
        this.orb(g, x, y, 12, '#7FB6D9', '#3F6E92');
        g.strokeStyle = 'rgba(255,255,255,0.5)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, 7, 0, Math.PI);
        g.stroke();
        break;
      case 'kernel':
        this.orb(g, x, y, 6, PAL.sun, '#9A7A1A');
        break;
      case 'cabbage':
        this.orb(g, x, y, 10, '#8BC34A', '#4E7E2A');
        break;
      default:
        this.orb(g, x, y, 8, '#8BC34A', PAL.ink);
        this.orb(g, x - 2.5, y - 2.5, 3, 'rgba(255,255,255,0.55)');
    }
    g.restore();
  }

  private orb(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string): void {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = 2.4;
      g.stroke();
    }
  }

  private drawLob(g: CanvasRenderingContext2D, l: LobEntity, alpha: number): void {
    void alpha;
    const tt = clamp(l.t / Math.max(0.001, l.duration), 0, 1);
    const x = lerp(l.fromX, l.targetX, tt);
    const y = lerp(l.fromY, l.targetY, tt) - l.arcHeight * 4 * tt * (1 - tt);
    const kind = l.kind;
    const r = kind === 'melon' || kind === 'wintermelon' ? 14 : kind === 'cabbage' ? 11 : 8;
    // 落点阴影
    g.save();
    g.globalAlpha = 0.25;
    g.fillStyle = '#000';
    g.beginPath();
    g.ellipse(lerp(l.fromX, l.targetX, tt), l.targetY + 22, r * (0.6 + tt * 0.4), r * 0.36, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    const fill = kind === 'wintermelon' ? '#7FB6D9' : kind === 'melon' ? '#4E9A42' : kind === 'kernel' ? PAL.sun : '#8BC34A';
    const stroke = kind === 'wintermelon' ? '#3F6E92' : kind === 'melon' ? '#2E5E22' : kind === 'kernel' ? '#9A7A1A' : '#4E7E2A';
    g.save();
    g.translate(x, y);
    g.rotate(tt * 7);
    this.orb(g, 0, 0, r, fill, stroke);
    if (kind === 'melon' || kind === 'wintermelon') {
      g.strokeStyle = 'rgba(15,50,20,0.4)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(0, 0, r * 0.6, 0, Math.PI);
      g.stroke();
    }
    g.restore();
  }

  private drawEnemyShot(g: CanvasRenderingContext2D, e: { prevX: number; prevY: number; x: number; y: number; fromX: number; fromY: number; targetX: number; targetY: number; t: number; duration: number }, alpha: number): void {
    const tt = clamp(e.t / Math.max(0.001, e.duration), 0, 1);
    const x = lerp(e.fromX, e.targetX, tt);
    const y = lerp(e.fromY, e.targetY, tt) - 150 * Math.sin(Math.PI * tt);
    void alpha;
    g.save();
    g.globalAlpha = 0.25;
    g.fillStyle = '#000';
    g.beginPath();
    g.ellipse(x, e.targetY + 18, 9, 4, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.save();
    g.translate(x, y);
    g.rotate(tt * 9);
    this.orb(g, 0, 0, 10, '#e8853a', '#6a3410');
    g.strokeStyle = 'rgba(60,25,5,0.6)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(10, 0);
    g.moveTo(0, -10);
    g.lineTo(0, 10);
    g.stroke();
    g.restore();
  }

  private drawSun(g: CanvasRenderingContext2D, s: SunEntity, alpha: number, uiTime: number): void {
    const x = lerp(s.prevX, s.x, alpha);
    // 上下浮动 4px，周期 1s
    const y = lerp(s.prevY, s.y, alpha) + Math.sin((uiTime + s.uid * 0.37) * Math.PI * 2) * 4;
    const fade = s.life < 2.5 ? clamp(s.life / 2.5, 0, 1) : 1;
    const pulse = 1 + Math.sin(uiTime * 4 + s.uid) * 0.05;
    const r = 26 * pulse;
    g.save();
    g.globalAlpha = fade;
    // 光晕
    const glow = g.createRadialGradient(x, y, r * 0.4, x, y, r * 2.3);
    glow.addColorStop(0, 'rgba(255,213,79,0.55)');
    glow.addColorStop(1, 'rgba(255,213,79,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(x, y, r * 2.3, 0, Math.PI * 2);
    g.fill();
    // 旋转光芒
    g.save();
    g.translate(x, y);
    g.rotate(uiTime * 0.9 + s.uid);
    g.fillStyle = PAL.sun;
    g.strokeStyle = PAL.ink;
    g.lineWidth = 2;
    for (let i = 0; i < 10; i++) {
      g.rotate(Math.PI / 5);
      g.beginPath();
      g.moveTo(r * 0.86, -4.8);
      g.lineTo(r * 1.48, 0);
      g.lineTo(r * 0.86, 4.8);
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.restore();
    // 太阳本体
    const core = g.createRadialGradient(x - r * 0.3, y - r * 0.32, 2, x, y, r);
    core.addColorStop(0, '#FFF6C8');
    core.addColorStop(0.55, PAL.sun);
    core.addColorStop(1, PAL.sunDeep);
    g.fillStyle = core;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8A5A1A';
    g.lineWidth = 2.6;
    g.stroke();
    // 高光
    ellPath(g, x - r * 0.32, y - r * 0.36, r * 0.26, r * 0.16, -0.5, 'rgba(255,255,255,0.55)');
    g.restore();
  }

  private drawSunSimple(g: CanvasRenderingContext2D, s: SunEntity, alpha: number): void {
    const x = lerp(s.prevX, s.x, alpha);
    const y = lerp(s.prevY, s.y, alpha);
    g.save();
    g.globalAlpha = s.life < 2.5 ? clamp(s.life / 2.5, 0, 1) : 1;
    g.fillStyle = PAL.sun;
    g.beginPath();
    g.arc(x, y, 24, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = 2.4;
    g.stroke();
    g.fillStyle = '#FFF3C2';
    g.beginPath();
    g.arc(x - 6, y - 6, 9, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  private drawVase(g: CanvasRenderingContext2D, v: VaseEntity, uiTime: number): void {
    const x = v.x;
    const y = v.y + 26;
    if (v.broken) {
      if (v.breakTimer > 0) {
        const t = 1 - v.breakTimer / 0.28;
        g.save();
        g.globalAlpha = 1 - t;
        g.fillStyle = '#b0785a';
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI * 0.9 + i * 0.5;
          const d = 12 + t * 46;
          g.beginPath();
          g.arc(x + Math.cos(a) * d, y - 10 + Math.sin(a) * d + t * t * 30, 7 - t * 3, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
      return;
    }
    const bob = Math.sin(uiTime * 2 + v.uid) * 1.2;
    g.save();
    g.translate(x, y + bob);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.ellipse(0, 14, 28, 8, 0, 0, Math.PI * 2);
    g.fill();
    const grad = g.createLinearGradient(-24, -50, 24, 10);
    grad.addColorStop(0, '#D2A679');
    grad.addColorStop(1, '#8B5A2B');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-14, -52);
    g.lineTo(14, -52);
    g.quadraticCurveTo(30, -30, 16, -4);
    g.lineTo(12, 12);
    g.lineTo(-12, 12);
    g.lineTo(-16, -4);
    g.quadraticCurveTo(-30, -30, -14, -52);
    g.closePath();
    g.fill();
    g.strokeStyle = PAL.ink;
    g.lineWidth = 2.8;
    g.stroke();
    // 罐口
    g.fillStyle = '#d8a37e';
    rrPath(g, -18, -58, 36, 10, 4);
    g.fill();
    g.stroke();
    // 花纹
    g.strokeStyle = 'rgba(74,42,26,0.55)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(-20, -26);
    g.quadraticCurveTo(0, -34, 20, -26);
    g.moveTo(-18, -16);
    g.quadraticCurveTo(0, -24, 18, -16);
    g.stroke();
    g.restore();
  }

  // -------------------------------------------------------------------------
  // 浓雾
  // -------------------------------------------------------------------------

  private drawFog(g: CanvasRenderingContext2D, engine: GameEngine, uiTime: number): void {
    if (!this.fogCanvas) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = LOGICAL_W / 2;
      this.fogCanvas.height = LOGICAL_H / 2;
      this.fogCtx = this.fogCanvas.getContext('2d');
    }
    const fg = this.fogCtx;
    if (!fg) return;
    // 半分辨率雾层，再放大绘制（省性能）
    fg.setTransform(1, 0, 0, 1, 0, 0);
    fg.globalCompositeOperation = 'source-over';
    fg.clearRect(0, 0, LOGICAL_W / 2, LOGICAL_H / 2);
    fg.fillStyle = 'rgba(18,36,42,0.86)';
    fg.fillRect(0, 0, LOGICAL_W / 2, LOGICAL_H / 2);
    // 雾团纹理
    for (let i = 0; i < 8; i++) {
      const fx = ((i * 190 + uiTime * (10 + i * 3)) % 1500) - 100;
      const fy = 60 + ((i * 97) % 290);
      const rad = 80 + (i % 3) * 30;
      const grd = fg.createRadialGradient(fx / 2, fy / 2, 4, fx / 2, fy / 2, rad / 2);
      grd.addColorStop(0, 'rgba(70,100,110,0.35)');
      grd.addColorStop(1, 'rgba(70,100,110,0)');
      fg.fillStyle = grd;
      fg.fillRect(fx / 2 - rad / 2, fy / 2 - rad / 2, rad, rad);
    }
    // 挖出可见区域
    fg.globalCompositeOperation = 'destination-out';
    // 左侧房屋一侧始终较清晰
    const edge = fg.createLinearGradient(0, 0, 420 / 2, 0);
    edge.addColorStop(0, 'rgba(0,0,0,0.95)');
    edge.addColorStop(0.55, 'rgba(0,0,0,0.5)');
    edge.addColorStop(1, 'rgba(0,0,0,0)');
    fg.fillStyle = edge;
    fg.fillRect(0, 0, 420 / 2, LOGICAL_H / 2);
    // 灯笼草照亮
    for (const p of engine.plants) {
      if (p.type !== 'plantern') continue;
      const r = (PLANT_BY_ID.plantern.revealRadius ?? 178) / 2;
      const hole = fg.createRadialGradient(p.x / 2, p.y / 2, r * 0.25, p.x / 2, p.y / 2, r);
      hole.addColorStop(0, 'rgba(0,0,0,1)');
      hole.addColorStop(0.75, 'rgba(0,0,0,0.75)');
      hole.addColorStop(1, 'rgba(0,0,0,0)');
      fg.fillStyle = hole;
      fg.beginPath();
      fg.arc(p.x / 2, p.y / 2, r, 0, Math.PI * 2);
      fg.fill();
    }
    // 三叶草驱雾
    if (engine.fogClearTimer > 0) {
      const k = clamp(engine.fogClearTimer / 2, 0, 1);
      fg.fillStyle = `rgba(0,0,0,${0.7 * k})`;
      fg.fillRect(0, 0, LOGICAL_W / 2, LOGICAL_H / 2);
    }
    fg.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.92;
    g.drawImage(this.fogCanvas, 0, 0, LOGICAL_W, LOGICAL_H);
    g.globalAlpha = 1;
  }

  // -------------------------------------------------------------------------
  // 粒子 / 预览 / 横幅
  // -------------------------------------------------------------------------

  private drawParticle(g: CanvasRenderingContext2D, p: Particle): void {
    const k = clamp(p.life / p.max, 0, 1);
    g.save();
    g.globalAlpha = k;
    if (p.kind === 'text') {
      g.font = `bold ${p.size}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(20,30,20,0.8)';
      g.strokeText(p.text ?? '', p.x, p.y);
      g.fillStyle = p.color;
      g.fillText(p.text ?? '', p.x, p.y);
    } else if (p.kind === 'ring') {
      const rr = p.size * (1.2 - k);
      g.strokeStyle = p.color;
      g.lineWidth = 4 * k + 1;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(2, rr), 0, Math.PI * 2);
      g.stroke();
    } else if (p.kind === 'spark') {
      g.fillStyle = p.color;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot ?? Math.atan2(p.vy, p.vx));
      g.fillRect(-p.size, -p.size * 0.35, p.size * 2, p.size * 0.7);
      g.restore();
    } else {
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(0.5, p.size * (0.4 + k * 0.6)), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  private drawPreviews(g: CanvasRenderingContext2D, engine: GameEngine, f: FrameState): void {
    const cellH = engine.cellH;
    if (engine.mode === 'izombie' && f.selected && f.hover) {
      const { row, col } = f.hover;
      if (engine.inBounds(row, col)) {
        const okCol = col >= IZ_DEPLOY_MIN_COL;
        this.cellBox(g, engine, row, col, okCol ? 'rgba(120,255,140,0.22)' : 'rgba(255,80,80,0.25)', okCol ? '#9dffa0' : '#ff8a8a');
        this.ghostZombie(g, engine, f.selected, row, col);
      }
      return;
    }
    if (f.shovel && f.hover) {
      const { row, col } = f.hover;
      if (engine.inBounds(row, col)) {
        this.cellBox(g, engine, row, col, 'rgba(255,220,90,0.2)', '#ffe27a');
        const cx = engine.cellX(col);
        const cy = engine.rowY(row);
        g.save();
        g.translate(cx, cy);
        g.rotate(-0.5);
        g.strokeStyle = '#ffe27a';
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(0, -26);
        g.lineTo(0, 10);
        g.stroke();
        g.fillStyle = '#ffe27a';
        g.beginPath();
        g.moveTo(-9, 8);
        g.lineTo(9, 8);
        g.lineTo(6, 28);
        g.lineTo(-6, 28);
        g.closePath();
        g.fill();
        g.restore();
      }
      return;
    }
    if (f.selected && f.hover && f.selected !== 'corncannon' && PLANT_BY_ID[f.selected]) {
      const { row, col } = f.hover;
      if (engine.inBounds(row, col)) {
        const chk = engine.checkPlacement(f.selected, row, col);
        const def = PLANT_BY_ID[f.selected];
        const costOk = engine.sun + 1e-6 >= def.cost;
        const cdOk = engine.isCardReady(f.selected);
        const ok = chk.ok && costOk && cdOk;
        this.cellBox(g, engine, row, col, ok ? 'rgba(120,255,140,0.24)' : 'rgba(255,80,80,0.26)', ok ? '#9dffa0' : '#ff8a8a');
        const sprite = getPlantSprite(f.selected);
        const bottom = engine.rowY(row) + cellH * 0.335;
        const h = cellH * 0.84;
        const w = h * (PLANT_SPRITE_W / PLANT_SPRITE_H);
        g.save();
        g.globalAlpha = 0.62;
        if (sprite) g.drawImage(sprite, engine.cellX(col) - w / 2, bottom - h, w, h);
        g.restore();
      }
    }
    if (f.aimUid != null) {
      const p = engine.plantByUid(f.aimUid);
      if (!p) return;
      const def = PLANT_BY_ID[p.type];
      const minR = def.minRange ?? 210;
      // 最小射程圆弧
      g.save();
      g.strokeStyle = 'rgba(255,226,90,0.45)';
      g.lineWidth = 2.5;
      g.setLineDash([8, 8]);
      g.beginPath();
      g.arc(p.x, p.y, minR, -Math.PI * 0.5, Math.PI * 0.5);
      g.stroke();
      g.setLineDash([]);
      g.restore();
      if (f.hover && engine.inBounds(f.hover.row, f.hover.col)) {
        const cx = engine.cellX(f.hover.col);
        const cy = engine.rowY(f.hover.row);
        const chk = engine.canFireCorn(p.uid, f.hover.row, f.hover.col);
        const color = chk.ok ? '#ffe27a' : '#ff8a8a';
        g.save();
        g.strokeStyle = color;
        g.lineWidth = 3;
        g.setLineDash([10, 8]);
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(cx, cy);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = chk.ok ? 'rgba(255,226,90,0.18)' : 'rgba(255,100,100,0.2)';
        g.beginPath();
        g.arc(cx, cy, CELL_W + 16, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        // 准星
        g.beginPath();
        g.arc(cx, cy, 22, 0, Math.PI * 2);
        g.moveTo(cx - 30, cy);
        g.lineTo(cx - 12, cy);
        g.moveTo(cx + 12, cy);
        g.lineTo(cx + 30, cy);
        g.moveTo(cx, cy - 30);
        g.lineTo(cx, cy - 12);
        g.moveTo(cx, cy + 12);
        g.lineTo(cx, cy + 30);
        g.stroke();
        g.restore();
      }
    }
  }

  private cellBox(g: CanvasRenderingContext2D, engine: GameEngine, row: number, col: number, fill: string, stroke: string): void {
    const x = BOARD_X + col * CELL_W + 3;
    const y = BOARD_Y + row * engine.cellH + 3;
    g.save();
    g.fillStyle = fill;
    rrPath(g, x, y, CELL_W - 6, engine.cellH - 6, 8);
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = 3;
    g.stroke();
    g.restore();
  }

  private ghostZombie(g: CanvasRenderingContext2D, engine: GameEngine, type: string, row: number, col: number): void {
    const sprite = getZombieSprite(type);
    const cellH = engine.cellH;
    const h = type === 'gargantuar' ? cellH * 1.7 : type === 'imp' ? cellH * 0.64 : cellH * 0.94;
    const w = h * (ZOMBIE_SPRITE_W / ZOMBIE_SPRITE_H);
    const cx = engine.cellX(col) + 22;
    const by = engine.rowY(row) + cellH * 0.36;
    g.save();
    g.globalAlpha = 0.66;
    if (sprite) g.drawImage(sprite, cx - w * (34 / ZOMBIE_SPRITE_W), by - h, w, h);
    g.restore();
  }

  private drawBanner(g: CanvasRenderingContext2D, engine: GameEngine, uiTime: number): void {
    const b = engine.banner;
    if (!b || b.timer <= 0) return;
    const elapsed = b.duration - b.timer;
    const alpha = clamp(Math.min(elapsed / 0.25, b.timer / 0.45), 0, 1);
    const en = getLang() === 'en';
    const main = en ? b.en : b.zh;
    const sub = en ? b.zh : b.en;
    const cx = BOARD_X + BOARD_W / 2;
    const cy = 214;
    const scale = 1 + (1 - clamp(elapsed / 0.3, 0, 1)) * 0.25;
    // 一大波：红字；危险：橙红；信息：墨绿
    const mainColor = b.kind === 'huge' ? '#C62828' : b.kind === 'danger' ? '#D84315' : b.kind === 'info' ? PAL.ink : '#7B4A2B';

    g.save();
    g.globalAlpha = alpha;
    g.translate(cx, cy);
    g.scale(scale, scale);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const mainFont = 'bold 44px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
    const subFont = 'bold 19px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.font = mainFont;
    const mw = g.measureText(main).width;
    g.font = subFont;
    const sw = g.measureText(sub).width;
    const pw = Math.max(300, Math.max(mw, sw) + 96);
    const ph = 92;
    // 木板投影
    g.save();
    g.globalAlpha = alpha * 0.35;
    rrPath(g, -pw / 2 + 4, -ph / 2 + 6, pw, ph, 14);
    g.fillStyle = '#000';
    g.fill();
    g.restore();
    // 木板
    const wood = g.createLinearGradient(0, -ph / 2, 0, ph / 2);
    wood.addColorStop(0, PAL.woodLight);
    wood.addColorStop(0.5, '#C39564');
    wood.addColorStop(1, PAL.woodMid);
    rrPath(g, -pw / 2, -ph / 2, pw, ph, 14);
    g.fillStyle = wood;
    g.fill();
    g.strokeStyle = PAL.woodDeep;
    g.lineWidth = 6;
    g.stroke();
    // 内侧亮边（左上）与暗边（右下）
    rrPath(g, -pw / 2 + 6, -ph / 2 + 6, pw - 12, ph - 12, 9);
    g.strokeStyle = 'rgba(255,240,210,0.35)';
    g.lineWidth = 2.5;
    g.stroke();
    // 木纹
    g.strokeStyle = 'rgba(94,58,26,0.22)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const ly = -ph / 2 + 16 + i * 18;
      g.beginPath();
      g.moveTo(-pw / 2 + 22, ly);
      g.quadraticCurveTo(0, ly + (i % 2 ? 4 : -4), pw / 2 - 22, ly);
      g.stroke();
    }
    // 两端钉子
    for (const nx of [-pw / 2 + 18, pw / 2 - 18]) {
      for (const ny of [-ph / 2 + 16, ph / 2 - 16]) {
        g.beginPath();
        g.arc(nx, ny, 3.6, 0, Math.PI * 2);
        g.fillStyle = '#5E3A1A';
        g.fill();
        g.beginPath();
        g.arc(nx - 1, ny - 1, 1.4, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,240,210,0.6)';
        g.fill();
      }
    }
    // 主标题（浅色描边 + 深红字）
    g.font = mainFont;
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.strokeStyle = '#FFF3D6';
    g.strokeText(main, 0, -12);
    g.fillStyle = mainColor;
    g.fillText(main, 0, -12);
    // 副标题
    g.font = subFont;
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(255,243,214,0.85)';
    g.strokeText(sub, 0, 28);
    g.fillStyle = PAL.ink;
    g.fillText(sub, 0, 28);
    g.restore();
    void uiTime;
  }
}

function rowsOf(scene: SceneType): number {
  return scene === 'pool' ? 6 : 5;
}
