/**
 * 程序化精灵：所有植物、僵尸与护甲均由 Canvas 2D 代码绘制并缓存到离屏画布。
 * 美术规范：
 *  - 只从 palette.ts 取色（低饱和暖色），描边统一 #2E3B1F（约 2.4~3 像素），不用纯黑；
 *  - 每个角色最多 3 个主色 + 描边色；左上加高光、右下压暗，光源统一左上 45°；
 *  - 头大身小、底部中心为锚点；脚底椭圆阴影由渲染器单独绘制，不烘焙进贴图；
 *  - 单个精灵绘制失败时返回 null，由渲染层退回占位图形。
 */
import { PAL, darken, lighten } from './palette';

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK: string = PAL.ink;

export const PLANT_SPRITE_W = 88;
export const PLANT_SPRITE_H = 96;
export const ZOMBIE_SPRITE_W = 72;
export const ZOMBIE_SPRITE_H = 100;
export const ARMOR_SPRITE_W = 56;
export const ARMOR_SPRITE_H = 48;

const cache = new Map<string, HTMLCanvasElement>();
const failed = new Set<string>();

export function spriteFailed(key: string): boolean {
  return failed.has(key);
}

/** 取得（或绘制）缓存精灵：以 2 倍分辨率绘制，保证高分屏清晰 */
export function getSprite(key: string, w: number, h: number, paint: (g: G) => void): HTMLCanvasElement | null {
  const hit = cache.get(key);
  if (hit) return hit;
  if (failed.has(key)) return null;
  try {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * 2);
    c.height = Math.ceil(h * 2);
    const g = c.getContext('2d');
    if (!g) {
      failed.add(key);
      return null;
    }
    g.scale(2, 2);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    paint(g);
    cache.set(key, c);
    return c;
  } catch {
    failed.add(key);
    return null;
  }
}

// ---------------------------------------------------------------------------
// 基础绘制辅助
// ---------------------------------------------------------------------------

interface StrokeOpts {
  rot?: number;
  stroke?: string | null;
  lw?: number;
}

function ell(g: G, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, o: StrokeOpts | string | null = {}, lwArg?: number): void {
  let rot = 0;
  let stroke: string | null = INK;
  let lw = 2.2;
  if (o === null || typeof o === 'string') {
    stroke = o;
    if (lwArg !== undefined) lw = lwArg;
  } else {
    rot = o.rot ?? 0;
    if (o.stroke !== undefined) stroke = o.stroke;
    if (o.lw !== undefined) lw = o.lw;
  }
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
  g.fillStyle = fill;
  g.fill();
  if (stroke !== null) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function circ(g: G, x: number, y: number, r: number, fill: string | CanvasGradient, stroke: string | null = INK, lw = 2.2): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = fill;
  g.fill();
  if (stroke !== null) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function rr(g: G, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke: string | null = INK, lw = 2.4): void {
  const rad = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke !== null) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function poly(g: G, pts: number[][], fill: string | CanvasGradient, stroke: string | null = INK, lw = 2.2): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke !== null) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function line(g: G, x1: number, y1: number, x2: number, y2: number, color: string, lw = 2.2, outline = true): void {
  g.save();
  g.lineCap = 'round';
  if (outline) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.strokeStyle = INK;
    g.lineWidth = lw + 3.6;
    g.stroke();
  }
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.stroke();
  g.restore();
}

/** 球形径向渐变：左上亮、右下暗 */
function ballGrad(g: G, cx: number, cy: number, r: number, base: string, dark: string, light?: string): CanvasGradient {
  const gr = g.createRadialGradient(cx - r * 0.38, cy - r * 0.42, r * 0.12, cx, cy, r * 1.08);
  gr.addColorStop(0, light ?? lighten(base, 0.32));
  gr.addColorStop(0.55, base);
  gr.addColorStop(1, dark);
  return gr;
}

/** 左上方高光块 */
function gloss(g: G, x: number, y: number, rx: number, ry: number, rot = -0.5, alpha = 0.42): void {
  ell(g, x, y, rx, ry, `rgba(255,255,255,${alpha})`, { rot, stroke: null });
}

/** 带描边的茎（折线） */
function stem(g: G, pts: number[][], w: number, color = '#5B8A2E'): void {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const trace = () => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  };
  trace();
  g.strokeStyle = INK;
  g.lineWidth = w + 4.2;
  g.stroke();
  trace();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
  trace();
  g.strokeStyle = 'rgba(255,255,255,0.20)';
  g.lineWidth = Math.max(1.2, w * 0.26);
  g.stroke();
  g.restore();
}

/** 叶片：从左端 (x,y) 沿 ang 方向伸出 */
function leaf(g: G, x: number, y: number, len: number, ang: number, color: string, dark?: string): void {
  const dk = dark ?? darken(color, 0.24);
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.46, len, 0);
  g.quadraticCurveTo(len * 0.5, len * 0.46, 0, 0);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 2.2;
  g.stroke();
  // 叶脉
  g.beginPath();
  g.moveTo(2, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.06, len - 3, 0);
  g.strokeStyle = dk;
  g.lineWidth = 1.6;
  g.stroke();
  // 上缘高光
  g.beginPath();
  g.moveTo(len * 0.26, -len * 0.13);
  g.quadraticCurveTo(len * 0.52, -len * 0.3, len * 0.74, -len * 0.1);
  g.strokeStyle = 'rgba(255,255,255,0.34)';
  g.lineWidth = 1.8;
  g.stroke();
  g.restore();
}

/** 底部两片对称叶 */
function baseLeaves(g: G, color: string, y = 87, len = 22): void {
  leaf(g, 44, y, len, Math.PI - 0.28, color);
  leaf(g, 44, y, len, 0.28, color);
}

/** 卡通大眼：白眼球 + 瞳孔 + 高光 */
function eye(g: G, cx: number, cy: number, r: number, dx = 0.28, dy = 0): void {
  ell(g, cx, cy, r, r * 1.1, '#FBF6E0', { stroke: INK, lw: Math.max(1.4, r * 0.4) });
  circ(g, cx + dx * r, cy + dy * r, r * 0.52, '#1F2A15', null);
  circ(g, cx + dx * r - r * 0.2, cy + dy * r - r * 0.22, Math.max(0.6, r * 0.2), '#FFFFFF', null);
}

function faceEyes(g: G, cx: number, cy: number, gap: number, r: number, dx = 0.28): void {
  eye(g, cx - gap, cy, r, dx);
  eye(g, cx + gap, cy, r, dx);
}

function smile(g: G, cx: number, cy: number, w: number, color = INK, lw = 2.2): void {
  g.beginPath();
  g.arc(cx, cy - w * 0.4, w, 0.22 * Math.PI, 0.78 * Math.PI);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.stroke();
}

function frown(g: G, cx: number, cy: number, w: number, color = INK, lw = 2.2): void {
  g.beginPath();
  g.arc(cx, cy + w * 0.7, w, 1.22 * Math.PI, 1.78 * Math.PI);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.stroke();
}

// ---------------------------------------------------------------------------
// 植物精灵（88×96，锚点底部中心 (44, 92)）
// ---------------------------------------------------------------------------

/** 通用射手头部（朝右），返回枪口中心 */
function shooter(g: G, cx: number, cy: number, r: number, base: string, dark: string, barrelLen = 18, barrelW = 13): { mx: number; my: number } {
  // 炮管
  const bx = cx + r * 0.62;
  rr(g, bx, cy - barrelW / 2, barrelLen, barrelW, barrelW / 2, ballGrad(g, bx + barrelLen / 2, cy, barrelLen / 2, base, dark), INK, 2.4);
  const mx = bx + barrelLen - 1;
  ell(g, mx, cy, barrelW * 0.34, barrelW * 0.46, '#243318', { stroke: INK, lw: 2 });
  // 头
  circ(g, cx, cy, r, ballGrad(g, cx, cy, r, base, dark), INK, 2.6);
  // 左上方高光
  gloss(g, cx - r * 0.36, cy - r * 0.42, r * 0.3, r * 0.16, -0.55, 0.5);
  // 眼睛
  eye(g, cx + r * 0.16, cy - r * 0.22, r * 0.26, 0.32, 0.02);
  return { mx, my: cy };
}

export function paintPlant(g: G, type: string, tint: string): void {
  const GREEN = '#7DBB45';
  const GREEN_D = '#4E8A2E';
  switch (type) {
    case 'peashooter':
    case 'snowpea':
    case 'repeater':
    case 'gatling': {
      const main = type === 'snowpea' ? '#7FC8CE' : type === 'repeater' ? '#6FA83A' : type === 'gatling' ? '#5E9636' : GREEN;
      const dark = type === 'snowpea' ? '#4A92A0' : GREEN_D;
      stem(g, [[44, 88], [42, 60], [42, 48]], 8, '#5B8A2E');
      baseLeaves(g, GREEN, 87, 22);
      if (type === 'repeater') {
        // 双层炮口
        rr(g, 50, 24, 22, 13, 6.5, ballGrad(g, 61, 30, 8, main, dark), INK, 2.4);
        ell(g, 71, 30.5, 4, 5, '#243318', { stroke: INK, lw: 2 });
        rr(g, 52, 40, 22, 13, 6.5, ballGrad(g, 63, 46, 8, main, dark), INK, 2.4);
        ell(g, 73, 46.5, 4, 5, '#243318', { stroke: INK, lw: 2 });
        circ(g, 42, 40, 20, ballGrad(g, 42, 40, 20, main, dark), INK, 2.6);
        gloss(g, 34, 31, 7, 4, -0.55, 0.5);
        eye(g, 44, 36, 5.4, 0.3, 0.02);
        // 后脑小叶
        leaf(g, 26, 46, 12, Math.PI - 0.5, GREEN);
      } else if (type === 'gatling') {
        for (const by of [24, 33, 42, 51]) {
          rr(g, 52, by, 26, 10, 5, ballGrad(g, 64, by + 5, 6, main, dark), INK, 2.4);
          ell(g, 77, by + 5, 3.4, 4.4, '#243318', { stroke: INK, lw: 1.8 });
        }
        circ(g, 41, 39, 21, ballGrad(g, 41, 39, 21, main, dark), INK, 2.6);
        // 头盔
        g.beginPath();
        g.arc(41, 36, 19, Math.PI * 1.02, Math.PI * 1.98);
        g.closePath();
        g.fillStyle = ballGrad(g, 38, 22, 20, '#6E8A4A', '#3E5426');
        g.fill();
        g.strokeStyle = INK;
        g.lineWidth = 2.6;
        g.stroke();
        rr(g, 21, 33, 40, 5.5, 2.5, '#4E6A32', INK, 2.2);
        gloss(g, 33, 25, 7, 3.4, -0.35, 0.45);
        eye(g, 43, 42, 5, 0.3);
      } else {
        shooter(g, 42, 40, 21, main, dark, 23, 14);
        if (type === 'snowpea') {
          // 冰晶
          for (const [ix, iy, ir] of [[25, 22, 4.5], [33, 15, 3.4], [18, 31, 3]] as const) {
            poly(g, [[ix, iy - ir], [ix + ir * 0.7, iy], [ix, iy + ir], [ix - ir * 0.7, iy]], '#E8FAFF', INK, 1.8);
          }
          gloss(g, 60, 24, 6, 3, -0.9, 0.5);
        }
      }
      break;
    }
    case 'threepeater': {
      stem(g, [[44, 88], [44, 66]], 7);
      baseLeaves(g, GREEN, 87, 22);
      stem(g, [[44, 68], [25, 46]], 6);
      stem(g, [[44, 68], [63, 46]], 6);
      stem(g, [[44, 66], [44, 36]], 6);
      shooter(g, 23, 40, 13, GREEN, GREEN_D, 11, 9);
      shooter(g, 63, 40, 13, GREEN, GREEN_D, 11, 9);
      shooter(g, 44, 28, 14, GREEN, GREEN_D, 12, 10);
      break;
    }
    case 'sunflower':
    case 'twinsunflower': {
      stem(g, [[44, 88], [44, 58]], 8, '#5B8A2E');
      baseLeaves(g, GREEN, 87, 23);
      const heads: [number, number, number][] = type === 'twinsunflower' ? [[27, 44, 20], [61, 32, 20]] : [[44, 40, 24]];
      if (type === 'twinsunflower') {
        stem(g, [[42, 70], [30, 54]], 6);
        stem(g, [[46, 68], [59, 44]], 6);
      }
      for (const [hx, hy, hr] of heads) {
        // 花瓣 12 片
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          const px = hx + Math.cos(a) * hr * 0.98;
          const py = hy + Math.sin(a) * hr * 0.98;
          const col = i % 2 === 0 ? '#FFB300' : '#FFC233';
          ell(g, px, py, hr * 0.44, hr * 0.27, col, { rot: a, stroke: INK, lw: 2 });
        }
        // 花盘
        circ(g, hx, hy, hr * 0.68, ballGrad(g, hx, hy, hr * 0.68, '#FFD54F', '#D99A2B', '#FFE99A'), INK, 2.4);
        // 笑脸
        const er = hr * 0.14;
        eye(g, hx - hr * 0.25, hy - hr * 0.08, er, 0.1, 0.1);
        eye(g, hx + hr * 0.25, hy - hr * 0.08, er, 0.1, 0.1);
        smile(g, hx, hy + hr * 0.22, hr * 0.26, '#5E3A1A', 2.2);
        gloss(g, hx - hr * 0.32, hy - hr * 0.4, hr * 0.2, hr * 0.1, -0.5, 0.45);
      }
      break;
    }
    case 'sunshroom': {
      rr(g, 35, 60, 18, 28, 7, ballGrad(g, 44, 74, 16, '#F7E8C4', '#D8C090'), INK, 2.4);
      // 伞盖
      g.beginPath();
      g.ellipse(44, 60, 29, 23, 0, Math.PI, TAU);
      g.closePath();
      g.fillStyle = ballGrad(g, 38, 48, 28, '#FFD54F', '#D99A2B', '#FFE99A');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.stroke();
      for (const [sx, sy, sr] of [[30, 52, 5.5], [46, 43, 6.5], [60, 54, 4.6]] as const) circ(g, sx, sy, sr, '#FFF3C2', INK, 1.6);
      gloss(g, 32, 46, 8, 3.4, -0.5, 0.45);
      // 小脸
      eye(g, 38, 74, 3.6, 0.2);
      eye(g, 50, 74, 3.6, 0.2);
      smile(g, 44, 78, 4, INK, 2);
      break;
    }
    case 'wallnut':
    case 'tallnut': {
      const tall = type === 'tallnut';
      const cx = 44;
      const cy = tall ? 50 : 56;
      const rx = tall ? 24 : 27;
      const ry = tall ? 42 : 33;
      ell(g, cx, cy, rx, ry, ballGrad(g, cx, cy, Math.max(rx, ry), tall ? '#C9A066' : '#D9B27A', tall ? '#87643A' : '#9A7444', '#E8C795'), INK, 3);
      // 顶部小坑
      ell(g, cx, cy - ry + 7, 6, 3.4, 'rgba(90,60,30,0.28)', { stroke: null });
      // 左上方高光
      gloss(g, cx - rx * 0.44, cy - ry * 0.46, rx * 0.2, ry * 0.22, -0.5, 0.36);
      // 眼睛：一大一小
      const ey = cy - ry * 0.08;
      eye(g, cx - rx * 0.3, ey, tall ? 4.2 : 5, 0.25);
      eye(g, cx + rx * 0.3, ey + 1, tall ? 3.6 : 4.2, 0.25);
      // 眉毛（高坚果更凶）
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      if (tall) {
        g.beginPath(); g.moveTo(cx - rx * 0.56, ey - 9); g.lineTo(cx - rx * 0.1, ey - 5); g.stroke();
        g.beginPath(); g.moveTo(cx + rx * 0.56, ey - 9); g.lineTo(cx + rx * 0.1, ey - 5); g.stroke();
        frown(g, cx, ey + 14, 8, INK, 2.4);
      } else {
        smile(g, cx, ey + 12, 8, '#4E2D18', 2.4);
      }
      // 裂纹
      g.strokeStyle = 'rgba(78,45,24,0.6)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx + rx * 0.52, cy - 6);
      g.lineTo(cx + rx * 0.34, cy + 2);
      g.lineTo(cx + rx * 0.46, cy + 10);
      g.stroke();
      break;
    }
    case 'potatomine': {
      // 土堆
      ell(g, 44, 85, 30, 8, ballGrad(g, 44, 83, 26, '#A9854E', '#7C5E38'), INK, 2.4);
      // 土豆
      ell(g, 44, 70, 24, 18, ballGrad(g, 44, 68, 22, '#C8A96E', '#8E6A3E', '#E0C48F'), INK, 2.8);
      // 引信与红灯
      line(g, 46, 54, 50, 44, '#4A4A3A', 3);
      circ(g, 50, 41, 5, ballGrad(g, 50, 41, 5, '#F0643A', '#A8320F'), INK, 2.2);
      gloss(g, 48.6, 39.6, 1.8, 1.2, -0.5, 0.7);
      gloss(g, 33, 62, 6, 3.4, -0.5, 0.35);
      eye(g, 39, 71, 4, 0.2, 0.1);
      eye(g, 51, 71, 4, 0.2, 0.1);
      // 小虎牙
      g.beginPath();
      g.arc(45, 78, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      g.strokeStyle = INK;
      g.lineWidth = 2.2;
      g.stroke();
      break;
    }
    case 'cherrybomb': {
      stem(g, [[33, 48], [44, 24]], 4, '#5B8A2E');
      stem(g, [[57, 54], [46, 24]], 4, '#5B8A2E');
      leaf(g, 45, 24, 16, -0.6, GREEN);
      // 两颗樱桃
      circ(g, 32, 62, 21, ballGrad(g, 32, 62, 21, '#E8562E', '#A8320F', '#F58A5E'), INK, 2.8);
      circ(g, 59, 67, 19, ballGrad(g, 59, 67, 19, '#E04A26', '#9E2C0E', '#F07A52'), INK, 2.8);
      gloss(g, 23, 52, 6, 3.6, -0.5, 0.55);
      gloss(g, 51, 58, 5.4, 3.2, -0.5, 0.5);
      // 愤怒表情
      eye(g, 26, 60, 4.4, 0.2, 0.1);
      eye(g, 38, 61, 4.4, 0.2, 0.1);
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(19, 53); g.lineTo(30, 57); g.stroke();
      g.beginPath(); g.moveTo(45, 57); g.lineTo(34, 53); g.stroke();
      frown(g, 32, 70, 7, INK, 2.4);
      eye(g, 53, 66, 4, 0.2, 0.1);
      eye(g, 64, 67, 4, 0.2, 0.1);
      g.beginPath(); g.moveTo(48, 60); g.lineTo(58, 63); g.stroke();
      g.beginPath(); g.moveTo(70, 63); g.lineTo(60, 60); g.stroke();
      frown(g, 59, 75, 6, INK, 2.2);
      break;
    }
    case 'jalapeno': {
      g.beginPath();
      g.moveTo(47, 22);
      g.bezierCurveTo(72, 36, 68, 74, 43, 89);
      g.bezierCurveTo(26, 80, 20, 48, 39, 27);
      g.closePath();
      g.fillStyle = ballGrad(g, 42, 56, 34, '#E8562E', '#A8320F', '#F58A5E');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.8;
      g.stroke();
      gloss(g, 34, 48, 5, 14, -0.3, 0.35);
      // 蒂
      rr(g, 40, 13, 11, 15, 5, ballGrad(g, 45, 20, 8, '#7DBB45', '#4E8A2E'), INK, 2.2);
      // 愤怒表情
      eye(g, 39, 58, 4.6, 0.2, 0.1);
      eye(g, 52, 57, 4.6, 0.2, 0.1);
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(31, 51); g.lineTo(43, 55); g.stroke();
      g.beginPath(); g.moveTo(60, 50); g.lineTo(48, 54); g.stroke();
      ell(g, 46, 70, 8, 6, '#5A1810', { stroke: INK, lw: 2.2 });
      ell(g, 46, 72.5, 4.5, 2.4, '#E8705A', { stroke: null });
      break;
    }
    case 'iceberg': {
      ell(g, 44, 68, 31, 23, ballGrad(g, 44, 66, 28, '#B7EBDD', '#6FBFAE', '#DFF9F1'), INK, 2.8);
      ell(g, 30, 56, 14, 12, ballGrad(g, 30, 56, 13, '#CFF4E8', '#8FD3C2'), { rot: -0.4, stroke: INK, lw: 2.4 });
      ell(g, 58, 58, 13, 11, ballGrad(g, 58, 58, 12, '#B7EBDD', '#7CC9B8'), { rot: 0.4, stroke: INK, lw: 2.4 });
      gloss(g, 32, 60, 6, 3.4, -0.5, 0.5);
      // 小冰晶
      poly(g, [[68, 36], [73, 44], [68, 52], [63, 44]], '#E8FAFF', INK, 1.8);
      eye(g, 38, 69, 4.2, 0.2);
      eye(g, 50, 69, 4.2, 0.2);
      smile(g, 44, 74, 5, INK, 2.2);
      break;
    }
    case 'coffee': {
      // 咖啡豆 + 小翅膀（提神）
      ell(g, 44, 60, 18, 25, ballGrad(g, 44, 58, 24, '#A9713E', '#5E3A1A', '#C79055'), { rot: 0.32, stroke: INK, lw: 2.8 });
      g.save();
      g.translate(44, 60);
      g.rotate(0.32);
      g.beginPath();
      g.moveTo(0, -22);
      g.bezierCurveTo(7, -8, -7, 8, 0, 22);
      g.strokeStyle = 'rgba(46,26,10,0.65)';
      g.lineWidth = 2.6;
      g.stroke();
      g.restore();
      leaf(g, 24, 58, 14, Math.PI - 0.7, '#EFE6D2', '#B7A98A');
      leaf(g, 64, 58, 14, 0.7, '#EFE6D2', '#B7A98A');
      gloss(g, 36, 46, 4.4, 8, 0.32, 0.3);
      eye(g, 39, 58, 3.8, 0.2);
      eye(g, 50, 61, 3.8, 0.2);
      smile(g, 44, 68, 4, '#F5E6C8', 2);
      break;
    }
    case 'gravebuster': {
      circ(g, 44, 62, 28, ballGrad(g, 44, 60, 27, '#93B56A', '#55793A', '#B9D68E'), INK, 2.8);
      // 顶部小叶
      leaf(g, 44, 36, 14, -0.9, GREEN);
      // 大嘴
      ell(g, 45, 72, 17, 12, '#33231A', { stroke: INK, lw: 2.4 });
      for (let i = 0; i < 4; i++) {
        poly(g, [[32 + i * 8, 62], [36 + i * 8, 70], [40 + i * 8, 62]], '#FBF3DA', INK, 1.5);
        poly(g, [[34 + i * 7, 82], [38 + i * 7, 75], [42 + i * 7, 82]], '#FBF3DA', INK, 1.5);
      }
      gloss(g, 32, 48, 6, 4, -0.5, 0.4);
      eye(g, 36, 52, 4.6, 0.2);
      eye(g, 52, 52, 4.6, 0.2);
      break;
    }
    case 'plantern': {
      stem(g, [[44, 90], [44, 76]], 6);
      leaf(g, 44, 84, 15, Math.PI - 0.4, GREEN);
      leaf(g, 44, 84, 15, 0.4, GREEN);
      // 灯笼玻璃
      rr(g, 30, 38, 28, 34, 7, ballGrad(g, 44, 55, 22, '#FFE27A', '#E0A030', '#FFF8D0'), INK, 2.6);
      gloss(g, 37, 47, 4.4, 7, -0.2, 0.5);
      // 顶盖与底座
      rr(g, 32, 30, 24, 9, 3.5, ballGrad(g, 44, 34, 12, '#C99A66', '#8B5A2B'), INK, 2.4);
      rr(g, 30, 70, 28, 9, 3.5, ballGrad(g, 44, 74, 12, '#C99A66', '#8B5A2B'), INK, 2.4);
      // 提手
      g.beginPath();
      g.arc(44, 29, 7, Math.PI * 1.1, Math.PI * 1.9);
      g.strokeStyle = INK;
      g.lineWidth = 2.8;
      g.stroke();
      // 小脸
      eye(g, 38, 56, 3.4, 0.15);
      eye(g, 50, 56, 3.4, 0.15);
      smile(g, 44, 61, 4, '#7A4A1A', 2);
      break;
    }
    case 'cactus': {
      rr(g, 33, 28, 22, 60, 11, ballGrad(g, 42, 56, 30, '#8BC34A', '#4E8A2E', '#B7DE7A'), INK, 2.8);
      // 左右手臂
      rr(g, 15, 48, 12, 22, 6, ballGrad(g, 21, 58, 12, '#7DBB45', '#4E8A2E'), INK, 2.4);
      rr(g, 12, 44, 12, 11, 5.5, ballGrad(g, 18, 49, 9, '#7DBB45', '#4E8A2E'), INK, 2.4);
      rr(g, 61, 52, 12, 22, 6, ballGrad(g, 67, 62, 12, '#7DBB45', '#4E8A2E'), INK, 2.4);
      rr(g, 64, 46, 12, 11, 5.5, ballGrad(g, 70, 51, 9, '#7DBB45', '#4E8A2E'), INK, 2.4);
      // 刺
      g.strokeStyle = '#E8EFC8';
      g.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const y = 36 + i * 8;
        g.beginPath(); g.moveTo(35, y); g.lineTo(29, y - 2); g.stroke();
        g.beginPath(); g.moveTo(53, y); g.lineTo(59, y - 2); g.stroke();
      }
      // 头顶花
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU - 0.3;
        ell(g, 44 + Math.cos(a) * 5.5, 24 + Math.sin(a) * 5.5, 5, 3.4, '#E58BA5', { rot: a, stroke: INK, lw: 1.6 });
      }
      circ(g, 44, 24, 3.4, '#FFD54F', INK, 1.6);
      gloss(g, 38, 40, 3.4, 9, 0, 0.32);
      eye(g, 39, 54, 4.2, 0.2);
      eye(g, 49, 54, 4.2, 0.2);
      smile(g, 44, 60, 4.4, INK, 2.2);
      break;
    }
    case 'spikeweed':
    case 'spikerock': {
      const rock = type === 'spikerock';
      const body = rock ? '#8A7FA6' : '#6E9A4A';
      const bodyD = rock ? '#5E5480' : '#4A7030';
      const spike = rock ? '#E2DAF2' : '#EAF2C4';
      // 底座
      g.beginPath();
      g.moveTo(8, 86);
      g.quadraticCurveTo(8, 74, 22, 75);
      g.lineTo(66, 75);
      g.quadraticCurveTo(80, 74, 80, 86);
      g.closePath();
      g.fillStyle = ballGrad(g, 44, 80, 36, body, bodyD);
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.4;
      g.stroke();
      // 刺
      const n = rock ? 7 : 6;
      for (let i = 0; i < n; i++) {
        const sx = 15 + i * (58 / (n - 1));
        poly(g, [[sx - 6.5, 82], [sx, 58 + (i % 2) * 3], [sx + 6.5, 82]], spike, INK, 2);
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(sx - 2.4, 80);
        g.lineTo(sx - 0.4, 65 + (i % 2) * 3);
        g.stroke();
      }
      gloss(g, 24, 80, 8, 2.4, 0, 0.3);
      // 小眼睛
      eye(g, 39, 84, 2.6, 0.15);
      eye(g, 49, 84, 2.6, 0.15);
      break;
    }
    case 'pumpkin': {
      // 空心南瓜壳（中间镂空，露出内部植物）
      g.beginPath();
      g.ellipse(44, 61, 40, 33, 0, 0, TAU);
      g.ellipse(44, 61, 27, 22, 0, 0, TAU, true);
      g.fillStyle = ballGrad(g, 44, 58, 48, '#E58E3A', '#B5611C', '#F5B25E');
      g.fill('evenodd');
      g.strokeStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      // 瓜棱
      for (const a of [-0.62, 0, 0.62]) {
        g.beginPath();
        g.ellipse(44, 61, 35, 29, a, 0.55 * Math.PI, 1.45 * Math.PI);
        g.strokeStyle = 'rgba(120,60,14,0.45)';
        g.lineWidth = 2.2;
        g.stroke();
      }
      // 外沿高光
      g.beginPath();
      g.ellipse(44, 61, 35, 28, 0, 1.05 * Math.PI, 1.45 * Math.PI);
      g.strokeStyle = 'rgba(255,240,210,0.4)';
      g.lineWidth = 4;
      g.stroke();
      // 顶部瓜蒂
      rr(g, 40, 21, 9, 13, 4, ballGrad(g, 44, 27, 8, '#7DBB45', '#3E6A26'), INK, 2.2);
      break;
    }
    case 'magnet': {
      // 菌柄
      rr(g, 36, 58, 16, 30, 7, ballGrad(g, 44, 72, 14, '#F5E6C8', '#C9A97A'), INK, 2.4);
      // 菌盖
      g.beginPath();
      g.ellipse(44, 56, 27, 20, 0, Math.PI, TAU);
      g.closePath();
      g.fillStyle = ballGrad(g, 40, 44, 26, '#D96A72', '#A83A48', '#F09AA0');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.stroke();
      gloss(g, 32, 46, 7, 3.6, -0.4, 0.42);
      // 磁铁（U 形）
      g.save();
      g.lineCap = 'butt';
      g.beginPath();
      g.arc(44, 32, 12, Math.PI, 0);
      g.strokeStyle = INK;
      g.lineWidth = 13;
      g.stroke();
      g.beginPath();
      g.arc(44, 32, 12, Math.PI, 0);
      g.strokeStyle = '#C9CED8';
      g.lineWidth = 8;
      g.stroke();
      g.restore();
      // 红蓝磁极
      rr(g, 23, 30, 9, 13, 2.5, '#D84315', INK, 2);
      rr(g, 56, 30, 9, 13, 2.5, '#9FB7C9', INK, 2);
      gloss(g, 28, 38, 2, 4, 0, 0.45);
      // 脸
      eye(g, 39, 68, 3.6, 0.2);
      eye(g, 49, 68, 3.6, 0.2);
      smile(g, 44, 73, 4, INK, 2);
      break;
    }
    case 'cabbage':
    case 'kernel':
    case 'melon':
    case 'wintermelon': {
      const main = type === 'wintermelon' ? '#7FB6D9' : type === 'melon' ? '#4E9A42' : type === 'kernel' ? '#FFD54F' : '#8BC34A';
      const dark = type === 'wintermelon' ? '#3F7CA6' : type === 'melon' ? '#2E6A2A' : type === 'kernel' ? '#C8951E' : '#4E8A2E';
      stem(g, [[43, 88], [43, 68]], 7);
      leaf(g, 43, 86, 20, Math.PI - 0.32, GREEN);
      leaf(g, 43, 86, 20, 0.32, GREEN);
      // 投石臂
      stem(g, [[48, 62], [64, 38]], 5, '#6E9A3E');
      // 叶兜
      ell(g, 67, 32, 11, 6.4, ballGrad(g, 67, 32, 10, '#8BC34A', '#4E8A2E'), { rot: -0.5, stroke: INK, lw: 2.2 });
      // 弹丸
      circ(g, 66, 24, 7.4, ballGrad(g, 66, 24, 7, main, dark), INK, 2.2);
      // 身体
      circ(g, 40, 64, 22, ballGrad(g, 40, 64, 22, main, dark), INK, 2.8);
      if (type === 'melon' || type === 'wintermelon') {
        g.strokeStyle = type === 'melon' ? 'rgba(20,60,25,0.45)' : 'rgba(255,255,255,0.45)';
        g.lineWidth = 2.4;
        for (const off of [-9, 0, 9]) {
          g.beginPath();
          g.ellipse(40 + off * 0.6, 64, Math.abs(off) * 0.5 + 3, 20, 0, -1.2, 1.2);
          g.stroke();
        }
      } else if (type === 'kernel') {
        g.strokeStyle = 'rgba(160,120,20,0.45)';
        g.lineWidth = 1.8;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.moveTo(25, 56 + i * 6);
          g.lineTo(55, 56 + i * 6);
          g.stroke();
        }
      } else {
        g.beginPath();
        g.arc(40, 64, 12, 0.3, 2.4);
        g.strokeStyle = 'rgba(60,110,40,0.5)';
        g.lineWidth = 2.4;
        g.stroke();
      }
      gloss(g, 30, 53, 5, 3.4, -0.5, 0.42);
      eye(g, 33, 60, 4.2, 0.25);
      eye(g, 45, 60, 4.2, 0.25);
      smile(g, 40, 67, 5, INK, 2.2);
      break;
    }
    case 'corncannon': {
      // 玉米叶
      leaf(g, 14, 66, 22, Math.PI - 0.55, GREEN);
      leaf(g, 14, 70, 20, Math.PI + 0.35, GREEN);
      // 炮身
      rr(g, 8, 48, 60, 24, 12, ballGrad(g, 38, 60, 34, '#FFD54F', '#C8951E', '#FFE99A'), INK, 2.8);
      g.strokeStyle = 'rgba(150,105,20,0.5)';
      g.lineWidth = 1.8;
      for (let i = 0; i < 5; i++) {
        const x = 20 + i * 9;
        g.beginPath(); g.moveTo(x, 50); g.lineTo(x, 70); g.stroke();
      }
      g.beginPath(); g.moveTo(12, 60); g.lineTo(64, 60); g.stroke();
      // 炮口
      rr(g, 62, 50, 16, 20, 7, ballGrad(g, 70, 60, 12, '#E8B93A', '#A87A1A'), INK, 2.6);
      circ(g, 76, 60, 7, '#34260E', INK, 2.2);
      gloss(g, 24, 54, 9, 3, -0.1, 0.4);
      // 轮子
      for (const wx of [26, 54]) {
        circ(g, wx, 82, 10, ballGrad(g, wx, 82, 10, '#A9713E', '#5E3A1A'), INK, 2.6);
        circ(g, wx, 82, 3.6, '#F5E6C8', INK, 1.8);
      }
      // 脸
      eye(g, 30, 60, 3.8, 0.2);
      eye(g, 41, 60, 3.8, 0.2);
      smile(g, 35, 66, 4, '#5E3A1A', 2);
      break;
    }
    case 'lilypad': {
      // 带缺口的睡莲叶
      g.beginPath();
      g.moveTo(44, 74);
      g.lineTo(74, 84);
      g.ellipse(44, 74, 39, 15, 0, 0.2, TAU - 0.16);
      g.closePath();
      g.fillStyle = ballGrad(g, 40, 70, 40, '#8BC34A', '#4E8A2E', '#B7DE7A');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.6;
      g.stroke();
      // 叶脉
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.lineWidth = 1.8;
      for (const a of [0.5, 1.1, 1.9, 2.6, 3.5, 4.3, 5.2]) {
        g.beginPath();
        g.moveTo(44, 74);
        g.lineTo(44 + Math.cos(a) * 32, 74 + Math.sin(a) * 12);
        g.stroke();
      }
      // 水面小花
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        ell(g, 68 + Math.cos(a) * 5, 64 + Math.sin(a) * 3.4, 4, 2.6, '#F7B7C8', { rot: a, stroke: INK, lw: 1.4 });
      }
      circ(g, 68, 64, 2.6, '#FFD54F', INK, 1.4);
      break;
    }
    case 'flowerpot': {
      poly(g, [[15, 52], [73, 52], [62, 89], [26, 89]], ballGrad(g, 40, 66, 32, '#D9815A', '#9A4A2C', '#F0A57E'), INK, 2.8);
      rr(g, 9, 42, 70, 14, 5, ballGrad(g, 44, 46, 34, '#E58A5E', '#A85632', '#F5B08A'), INK, 2.8);
      ell(g, 44, 46, 26, 5, '#5E3E24', { stroke: INK, lw: 2 });
      // 高光
      rr(g, 14, 44, 22, 4, 2, 'rgba(255,255,255,0.35)', null);
      gloss(g, 30, 60, 4, 10, 0.12, 0.28);
      // 简单花纹
      g.strokeStyle = 'rgba(90,40,20,0.4)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(24, 70); g.quadraticCurveTo(44, 78, 64, 70);
      g.stroke();
      break;
    }
    case 'blover': {
      stem(g, [[44, 90], [44, 64]], 6, '#4E8A2E');
      leaf(g, 44, 86, 16, Math.PI - 0.35, '#6FA83A');
      leaf(g, 44, 86, 16, 0.35, '#6FA83A');
      // 三叶草
      const leaves: [number, number, number][] = [[44, 28, 17], [26, 48, 17], [62, 48, 17]];
      for (const [lx, ly, lr] of leaves) {
        circ(g, lx, ly, lr, ballGrad(g, lx, ly, lr, '#8BC34A', '#4E8A2E', '#B7DE7A'), INK, 2.6);
        g.beginPath();
        g.moveTo(lx, ly);
        g.lineTo(lx + (lx < 44 ? -lr * 0.5 : lx > 44 ? lr * 0.5 : 0), ly + (ly < 40 ? -lr * 0.5 : 0) + (ly >= 40 ? lr * 0.5 : 0) * (lx === 44 ? 0 : 1));
        g.strokeStyle = 'rgba(255,255,255,0.35)';
        g.lineWidth = 1.8;
        g.stroke();
        gloss(g, lx - lr * 0.32, ly - lr * 0.36, lr * 0.3, lr * 0.18, -0.5, 0.45);
      }
      // 脸
      eye(g, 40, 58, 3.6, 0.2);
      eye(g, 50, 58, 3.6, 0.2);
      smile(g, 45, 63, 4, INK, 2);
      break;
    }
    case 'gloom': {
      stem(g, [[44, 90], [44, 76]], 8, '#5B8A2E');
      baseLeaves(g, GREEN, 88, 18);
      // 喷口环
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2;
        const nx = 44 + Math.cos(a) * 29;
        const ny = 58 + Math.sin(a) * 22;
        circ(g, nx, ny, 7, ballGrad(g, nx, ny, 7, '#8A62AC', '#4E3270'), INK, 2.2);
        circ(g, nx, ny, 3, '#2E1F3E', null);
      }
      circ(g, 44, 58, 28, ballGrad(g, 44, 56, 28, '#9A6EBE', '#5E3E80', '#C4A0E0'), INK, 2.8);
      gloss(g, 33, 44, 7, 4, -0.5, 0.4);
      // 半睁眼
      for (const ex of [37, 51]) {
        ell(g, ex, 59, 4.2, 4.6, '#FBF6E0', { stroke: INK, lw: 1.8 });
        circ(g, ex, 60, 2.2, '#1F2A15', null);
        g.beginPath();
        g.moveTo(ex - 5, 57);
        g.lineTo(ex + 5, 57);
        g.strokeStyle = '#5E3E80';
        g.lineWidth = 2.6;
        g.stroke();
      }
      break;
    }
    case 'cattail': {
      stem(g, [[44, 90], [44, 48]], 7, '#4E8A2E');
      leaf(g, 44, 88, 26, Math.PI - 0.28, '#6FA83A');
      leaf(g, 44, 88, 26, 0.28, '#6FA83A');
      // 蒲棒尾巴
      rr(g, 37, 8, 14, 34, 7, ballGrad(g, 44, 24, 17, '#C98F55', '#7E4E24', '#E3B27E'), INK, 2.6);
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.lineWidth = 1.8;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(40, 15 + i * 7);
        g.lineTo(48, 13 + i * 7);
        g.stroke();
      }
      // 猫脸
      const head = ballGrad(g, 44, 62, 14, '#8BC34A', '#4E8A2E', '#B7DE7A');
      // 耳朵
      poly(g, [[31, 56], [30, 44], [40, 51]], head, INK, 2.2);
      poly(g, [[57, 56], [58, 44], [48, 51]], head, INK, 2.2);
      poly(g, [[33, 53], [32.5, 48], [37, 51]], '#E58BA5', null);
      poly(g, [[55, 53], [55.5, 48], [51, 51]], '#E58BA5', null);
      circ(g, 44, 63, 14, head, INK, 2.6);
      gloss(g, 37, 55, 4, 2.4, -0.5, 0.42);
      eye(g, 39, 61, 3.6, 0.15);
      eye(g, 49, 61, 3.6, 0.15);
      poly(g, [[42, 66], [46, 66], [44, 68.5]], '#E58BA5', INK, 1.4);
      g.strokeStyle = INK;
      g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(44, 68.5); g.quadraticCurveTo(40, 72, 37, 70); g.stroke();
      g.beginPath(); g.moveTo(44, 68.5); g.quadraticCurveTo(48, 72, 51, 70); g.stroke();
      break;
    }
    case 'squash': {
      // 梨形瓜身（上窄下宽）
      g.beginPath();
      g.moveTo(44, 26);
      g.bezierCurveTo(60, 26, 68, 42, 68, 54);
      g.bezierCurveTo(80, 62, 76, 92, 44, 92);
      g.bezierCurveTo(12, 92, 8, 62, 20, 54);
      g.bezierCurveTo(20, 42, 28, 26, 44, 26);
      g.closePath();
      g.fillStyle = ballGrad(g, 44, 58, 42, '#A4BE5C', '#688A36', '#C8DE90');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.8;
      g.stroke();
      // 瓜棱
      g.strokeStyle = 'rgba(74,104,40,0.42)';
      g.lineWidth = 1.8;
      for (const rx of [30, 44, 58]) {
        g.beginPath();
        g.moveTo(rx, 66);
        g.quadraticCurveTo(rx + (rx - 44) * 0.25, 80, rx, 90);
        g.stroke();
      }
      // 瓜蒂
      rr(g, 39, 14, 10, 16, 5, ballGrad(g, 44, 22, 8, '#8FA84E', '#5E7A2C'), INK, 2.2);
      gloss(g, 31, 44, 6, 11, -0.32, 0.32);
      // 怒眉 + 小眼 + 撇嘴
      g.strokeStyle = INK;
      g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(26, 50); g.lineTo(40, 56); g.stroke();
      g.beginPath(); g.moveTo(62, 50); g.lineTo(48, 56); g.stroke();
      eye(g, 35, 61, 4.2, 0.2, 0.05);
      eye(g, 53, 61, 4.2, 0.2, 0.05);
      frown(g, 44, 74, 7, INK, 2.6);
      break;
    }
    case 'chomper': {
      const PUR = '#7E5A9E';
      const PUR_D = '#553A70';
      baseLeaves(g, '#5E9636', 88, 24);
      stem(g, [[44, 88], [40, 72], [42, 60]], 7, '#5E9636');
      // 头部后侧
      circ(g, 38, 46, 25, ballGrad(g, 34, 40, 27, PUR, PUR_D, '#A382C2'), INK, 2.8);
      // 头顶小刺
      poly(g, [[52, 24], [58, 12], [62, 28]], PUR, INK, 2);
      poly(g, [[32, 23], [32, 10], [42, 22]], PUR, INK, 2);
      // 张开的大嘴
      ell(g, 60, 54, 21, 15, '#3A2230', { rot: 0.26, stroke: INK, lw: 2.6 });
      // 上排牙
      for (let i = 0; i < 3; i++) {
        const tx = 46 + i * 9;
        const ty = 44 + i * 2.6;
        poly(g, [[tx, ty], [tx + 6, ty + 1.6], [tx + 2.4, ty + 7]], '#FBF3DA', INK, 1.4);
      }
      // 下排牙
      for (let i = 0; i < 3; i++) {
        const tx = 44 + i * 9;
        const ty = 66 + i * 2.6 - 3.6;
        poly(g, [[tx, ty], [tx + 6, ty - 1], [tx + 2.6, ty + 6]], '#FBF3DA', INK, 1.4);
      }
      // 唇线高光
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(60, 54, 20, 14, 0.26, Math.PI * 1.05, Math.PI * 1.55);
      g.stroke();
      gloss(g, 26, 38, 5, 8, -0.5, 0.36);
      // 眼
      eye(g, 30, 44, 5, 0.3, 0.05);
      g.strokeStyle = INK;
      g.lineWidth = 2.8;
      g.beginPath(); g.moveTo(22, 36); g.lineTo(34, 40); g.stroke();
      break;
    }
    default: {
      // 未知植物占位：色块 + 首字母
      circ(g, 44, 58, 26, ballGrad(g, 44, 58, 26, tint || GREEN, GREEN_D), INK, 2.8);
      g.fillStyle = '#FFFFFF';
      g.font = 'bold 22px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((type[0] || '?').toUpperCase(), 44, 60);
    }
  }
}

// ---------------------------------------------------------------------------
// 僵尸精灵（72×100，锚点脚底中心 (34, 96)）
// ---------------------------------------------------------------------------

const SKIN = '#9CB88A';
const SKIN_D = '#7E9C6E';

/** 僵尸头：大头、凹陷黄眼、露牙，朝左 */
function zombieHead(g: G, hx: number, hy: number, r: number): void {
  circ(g, hx, hy, r, ballGrad(g, hx, hy, r, SKIN, SKIN_D, '#B9D0A6'), INK, 2.8);
  // 头发
  g.beginPath();
  g.moveTo(hx - r * 0.86, hy - r * 0.34);
  g.quadraticCurveTo(hx - r * 0.6, hy - r * 1.12, hx + 0.1 * r, hy - r * 0.92);
  g.quadraticCurveTo(hx + r * 0.72, hy - r * 0.9, hx + r * 0.92, hy - r * 0.28);
  g.quadraticCurveTo(hx + r * 0.42, hy - r * 0.62, hx - r * 0.1, hy - r * 0.46);
  g.quadraticCurveTo(hx - r * 0.5, hy - r * 0.36, hx - r * 0.86, hy - r * 0.34);
  g.closePath();
  g.fillStyle = '#4A3A2A';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.stroke();
  // 高光
  gloss(g, hx - r * 0.4, hy - r * 0.46, r * 0.3, r * 0.17, -0.5, 0.4);
  // 眼睛（左低右高，空洞发黄）
  const ex1 = hx - r * 0.38, ey1 = hy - r * 0.08;
  const ex2 = hx + r * 0.2, ey2 = hy - r * 0.04;
  ell(g, ex1, ey1, r * 0.3, r * 0.34, '#F5EDC8', { stroke: INK, lw: 1.9 });
  ell(g, ex2, ey2, r * 0.27, r * 0.31, '#F5EDC8', { stroke: INK, lw: 1.9 });
  circ(g, ex1 - r * 0.06, ey1 + r * 0.04, r * 0.13, '#7A2A1E', null);
  circ(g, ex2 - r * 0.06, ey2 + r * 0.04, r * 0.12, '#7A2A1E', null);
  // 眉毛
  g.strokeStyle = INK;
  g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(ex1 - r * 0.34, ey1 - r * 0.46); g.lineTo(ex1 + r * 0.26, ey1 - r * 0.34); g.stroke();
  g.beginPath(); g.moveTo(ex2 - r * 0.28, ey2 - r * 0.38); g.lineTo(ex2 + r * 0.3, ey2 - r * 0.5); g.stroke();
  // 嘴
  const my = hy + r * 0.52;
  rr(g, hx - r * 0.48, my - r * 0.12, r * 0.92, r * 0.38, r * 0.14, '#3A1A1A', INK, 2);
  rr(g, hx - r * 0.28, my - r * 0.1, r * 0.18, r * 0.22, 1, '#EFE6C8', INK, 1.2);
  rr(g, hx + r * 0.06, my - r * 0.1, r * 0.18, r * 0.22, 1, '#EFE6C8', INK, 1.2);
}

export function paintZombieBody(g: G, type: string, tint: string, variant = 'normal'): void {
  void tint;
  if (type === 'zomboni') return; // 冰车由渲染器单独绘制
  const W = ZOMBIE_SPRITE_W;

  const isPole = variant === 'pole';
  const isJack = variant === 'jack';
  const suit = isPole ? '#D2553A' : isJack ? '#5E7FA8' : PAL.zombieSuit;
  const suitD = darken(suit, 0.32);
  const pants = '#50525A';
  const pantsD = '#3A3C44';
  const feetY = 96;

  // 腿
  rr(g, 25, 68, 10, 22, 4, ballGrad(g, 30, 78, 12, pants, pantsD), INK, 2.2);
  rr(g, 37, 68, 10, 22, 4, ballGrad(g, 42, 78, 12, pants, pantsD), INK, 2.2);
  // 鞋
  rr(g, 20, feetY - 8, 16, 8, 3.5, '#3E3A32', INK, 2.2);
  rr(g, 36, feetY - 8, 16, 8, 3.5, '#38352E', INK, 2.2);

  // 躯干（破西装）
  rr(g, 19, 44, 33, 31, 10, ballGrad(g, 34, 58, 22, suit, suitD, lighten(suit, 0.2)), INK, 2.6);
  // 破下摆
  poly(g, [[22, 73], [27, 81], [32, 73], [37, 81], [42, 73], [47, 80], [51, 73]], suit, INK, 1.8);
  // 衬衫与领带
  poly(g, [[28.5, 44], [39, 44], [34, 56]], '#EFE6D2', INK, 1.6);
  poly(g, [[33, 46], [36.2, 49.5], [34.2, 60], [32, 50]], '#B23A2E', INK, 1.2);
  // 衣服高光
  gloss(g, 25, 52, 2.4, 8, 0.1, 0.22);

  // 手臂（向左前伸）
  rr(g, 3, 50, 24, 9.5, 4.5, ballGrad(g, 15, 54, 13, suit, suitD), INK, 2.4);
  rr(g, 0, 58, 21, 8.5, 4.2, ballGrad(g, 10, 62, 12, suit, suitD), INK, 2.4);
  // 手
  circ(g, 2.5, 54.5, 5, ballGrad(g, 2.5, 54.5, 5, SKIN, SKIN_D), INK, 2);
  circ(g, 3.5, 62.5, 4.6, ballGrad(g, 3.5, 62.5, 4.6, SKIN, SKIN_D), INK, 2);

  // 头
  zombieHead(g, 35, 29, 18);

  // ---- 变体配件 ----
  if (variant === 'flag') {
    line(g, 10, 92, 10, 16, '#A9713E', 4);
    poly(g, [[10, 18], [40, 25], [10, 35]], '#C8402A', INK, 2.2);
    gloss(g, 20, 24, 4, 1.8, 0.2, 0.3);
  } else if (variant === 'pole') {
    // 红色运动服 + 白色头带 + 长杆（约 60° 斜放）
    rr(g, 18, 19, 34, 6, 3, '#F5F5F5', INK, 1.8);
    line(g, 4, 90, 62, 18, '#D2A679', 4.6);
    rr(g, 56, 14, 10, 8, 3, '#F5F5F5', INK, 1.8);
  } else if (variant === 'newspaper') {
    g.save();
    g.translate(-1, 48);
    g.rotate(-0.14);
    rr(g, 0, 0, 27, 22, 2.5, '#F5F5F5', INK, 2.2);
    g.fillStyle = 'rgba(60,60,60,0.65)';
    g.fillRect(3, 3, 20, 4);
    g.fillStyle = 'rgba(90,90,90,0.5)';
    for (let i = 0; i < 3; i++) g.fillRect(3, 10 + i * 3.6, 20 - (i === 2 ? 8 : 0), 1.8);
    g.restore();
  } else if (variant === 'screen') {
    // 纱门
    g.save();
    g.translate(-5, 30);
    g.rotate(-0.06);
    rr(g, 0, 0, 23, 56, 3, 'rgba(200,208,214,0.92)', INK, 2.6);
    g.strokeStyle = 'rgba(90,100,108,0.8)';
    g.lineWidth = 1.3;
    for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(i * 3.6, 4); g.lineTo(i * 3.6, 52); g.stroke(); }
    for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(3, i * 3.8); g.lineTo(20, i * 3.8); g.stroke(); }
    rr(g, 16, 26, 4, 10, 2, '#78909C', INK, 1.6);
    g.restore();
  } else if (variant === 'ducky') {
    // 鸭子救生圈
    g.beginPath();
    g.ellipse(34, 74, 34, 13, 0, 0, TAU);
    g.ellipse(34, 74, 15, 4.6, 0, 0, TAU, true);
    g.fillStyle = ballGrad(g, 34, 74, 34, '#FFD54F', '#D99A2B');
    g.fill('evenodd');
    g.strokeStyle = INK;
    g.lineWidth = 2.6;
    g.stroke();
    // 鸭头
    circ(g, 62, 64, 9, ballGrad(g, 62, 64, 9, '#FFD54F', '#D99A2B'), INK, 2.2);
    circ(g, 64.5, 62, 1.9, '#1F2A15', null);
    poly(g, [[69, 63.4], [79, 65.6], [69, 68.6]], '#E67E22', INK, 1.8);
    gloss(g, 28, 69, 12, 2.6, 0, 0.35);
  } else if (variant === 'snorkel') {
    rr(g, 19, 21, 33, 14, 6, 'rgba(150,210,230,0.85)', INK, 2.4);
    circ(g, 27, 28, 4.4, '#E0F4FF', INK, 1.8);
    circ(g, 38, 28, 4.4, '#E0F4FF', INK, 1.8);
    // 呼吸管
    g.beginPath();
    g.moveTo(51, 30);
    g.quadraticCurveTo(58, 26, 58, 8);
    g.strokeStyle = INK;
    g.lineWidth = 8;
    g.stroke();
    g.strokeStyle = '#FFD54F';
    g.lineWidth = 4.4;
    g.stroke();
  } else if (variant === 'dolphin') {
    // 冲浪板 + 脚蹼
    ell(g, 36, 92, 35, 5.5, ballGrad(g, 36, 90, 34, '#D2A679', '#8B5A2B'), { stroke: INK, lw: 2.2 });
  } else if (variant === 'jack') {
    // 跳跳杆
    line(g, 14, 94, 14, 40, '#9FB7C9', 4.4);
    rr(g, 5, 34, 18, 8, 3.5, '#6E757A', INK, 2.2);
    g.beginPath();
    g.moveTo(14, 84);
    g.lineTo(18, 90);
    g.lineTo(14, 95);
    g.strokeStyle = INK;
    g.lineWidth = 3.4;
    g.stroke();
  } else if (variant === 'balloon') {
    // 气球（放在画布右上角内，避免被裁切）
    circ(g, 54, 9, 13, ballGrad(g, 54, 8, 13, '#E8562E', '#A8320F', '#F58A5E'), INK, 2.4);
    poly(g, [[51, 21], [57, 21], [54, 25]], '#C8402A', INK, 1.6);
    g.beginPath();
    g.moveTo(54, 25);
    g.quadraticCurveTo(48, 32, 42, 24);
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.stroke();
    gloss(g, 49, 5, 3.4, 2, -0.5, 0.55);
  } else if (variant === 'digger') {
    // 黄色安全帽
    g.beginPath();
    g.arc(35, 25, 19, Math.PI, TAU);
    g.closePath();
    g.fillStyle = ballGrad(g, 32, 16, 20, '#FFD54F', '#D99A2B');
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 2.6;
    g.stroke();
    rr(g, 14, 22, 45, 6.5, 3, '#FFC53D', INK, 2.2);
    rr(g, 29, 17, 6, 8, 2, '#FFF3C2', INK, 1.6);
    // 镐
    line(g, 56, 86, 66, 46, '#A9713E', 3.6);
    g.beginPath();
    g.arc(66, 44, 12, -2.4, -0.4);
    g.strokeStyle = INK;
    g.lineWidth = 8;
    g.stroke();
    g.strokeStyle = '#B0BEC5';
    g.lineWidth = 4.4;
    g.stroke();
  } else if (variant === 'ladder') {
    g.save();
    g.translate(6, 50);
    g.rotate(-0.62);
    line(g, 0, 0, 0, 56, '#D2A679', 3.8);
    line(g, 14, 0, 14, 56, '#D2A679', 3.8);
    for (let i = 0; i < 5; i++) line(g, 0, 7 + i * 11, 14, 7 + i * 11, '#B98A5A', 2.8);
    g.restore();
  } else if (variant === 'gargantuar') {
    // 加宽肩部
    rr(g, 9, 41, 24, 13, 6, ballGrad(g, 20, 47, 14, suit, suitD), INK, 2.6);
    rr(g, 38, 41, 24, 13, 6, ballGrad(g, 50, 47, 14, suit, suitD), INK, 2.6);
    // 电线杆
    line(g, 60, 94, 64, 14, '#A9713E', 7);
    rr(g, 48, 6, 22, 16, 5, ballGrad(g, 58, 14, 14, '#C99A66', '#7B4A2B'), INK, 2.4);
    line(g, 46, 18, 54, 22, '#B0BEC5', 3);
    // 背上的小鬼
    circ(g, 52, 48, 8, ballGrad(g, 52, 48, 8, SKIN, SKIN_D), INK, 2.2);
    circ(g, 49.5, 47, 1.6, '#1F2A15', null);
    circ(g, 54.5, 47, 1.6, '#1F2A15', null);
  } else if (variant === 'catapult') {
    rr(g, 4, 54, 64, 28, 8, ballGrad(g, 36, 68, 34, '#B98A5A', '#6E4522'), INK, 2.8);
    for (const wx of [18, 54]) {
      circ(g, wx, 84, 9.5, ballGrad(g, wx, 84, 9.5, '#6E757A', '#3A3C44'), INK, 2.4);
      circ(g, wx, 84, 3.4, '#D2A679', INK, 1.6);
    }
    line(g, 50, 54, 60, 26, '#B0BEC5', 4.6);
    ell(g, 62, 22, 13, 5.5, ballGrad(g, 62, 22, 12, '#F5E6C8', '#C9B48A'), { rot: -0.12, stroke: INK, lw: 2.2 });
    circ(g, 60, 33, 7, ballGrad(g, 60, 33, 7, '#E67E22', '#B85A12'), INK, 2.2);
    gloss(g, 14, 60, 8, 3, 0, 0.22);
  } else if (variant === 'bungee') {
    // 绳带
    line(g, 34, 12, 34, 0, '#7B4A2B', 3.2);
    rr(g, 23, 46, 26, 26, 6, ballGrad(g, 36, 58, 16, '#8A62AC', '#4E3270'), INK, 2.4);
    line(g, 23, 52, 12, 46, '#D2A679', 3);
    line(g, 49, 52, 60, 46, '#D2A679', 3);
  }
  void W;
}

/** 僵尸护甲（独立精灵，护甲减少时按剩余比例决定是否绘制） */
export function paintArmor(g: G, armorType: string): void {
  switch (armorType) {
    case 'cone': {
      // 橙色路障 + 白色反光条
      poly(g, [[27, 43], [33.5, 3], [41, 3], [47.5, 43]], ballGrad(g, 36, 24, 24, '#F08A32', '#B85A12', '#FFB266'), INK, 2.6);
      rr(g, 15, 39, 34, 7, 3, ballGrad(g, 32, 42, 18, '#E67E22', '#B85A12'), INK, 2.4);
      poly(g, [[22, 30], [44, 30], [46, 24], [21.5, 24]], '#F5F5F5', INK, 1.6);
      poly(g, [[25, 19], [42, 19], [43.4, 14], [25, 14]], '#F5F5F5', INK, 1.6);
      gloss(g, 31, 12, 2.4, 8, 0.08, 0.45);
      break;
    }
    case 'bucket': {
      // 灰色铁桶 + 凹痕 + 提手
      poly(g, [[9, 43], [15, 7], [41, 7], [47, 43]], ballGrad(g, 28, 24, 27, '#C2C8CC', '#6E757A', '#E6EBEE'), INK, 2.6);
      ell(g, 28, 8, 13, 4, '#D8DEE2', { stroke: INK, lw: 2.2 });
      ell(g, 28, 8, 7.5, 2, '#8B9298', { stroke: INK, lw: 1.4 });
      // 桶口箍
      rr(g, 10, 38, 36, 6, 2.5, '#A7AEB3', INK, 2);
      // 凹痕与反光
      g.strokeStyle = 'rgba(60,68,74,0.5)';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(34, 22); g.lineTo(40, 27); g.lineTo(35, 32); g.stroke();
      gloss(g, 19, 22, 2.6, 11, 0.06, 0.6);
      // 提手
      g.beginPath();
      g.arc(28, 8, 16, Math.PI * 0.08, Math.PI * 0.92);
      g.strokeStyle = INK;
      g.lineWidth = 3.4;
      g.stroke();
      break;
    }
    case 'football': {
      // 红色头盔 + 面罩
      g.beginPath();
      g.arc(28, 34, 24, Math.PI * 0.98, Math.PI * 2.04);
      g.closePath();
      g.fillStyle = ballGrad(g, 24, 18, 26, '#E0563A', '#9E2C1A', '#F58A6E');
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2.8;
      g.stroke();
      // 中线
      g.beginPath();
      g.arc(28, 34, 24, Math.PI * 1.36, Math.PI * 1.64);
      g.strokeStyle = '#F5E6C8';
      g.lineWidth = 4.4;
      g.stroke();
      gloss(g, 18, 18, 5, 3, -0.6, 0.45);
      // 面罩
      g.save();
      g.lineCap = 'round';
      for (const [x1, y1, x2, y2] of [[40, 28, 52, 26], [40, 34, 53, 34], [40, 40, 52, 42]] as const) {
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
        g.strokeStyle = INK; g.lineWidth = 6.4; g.stroke();
        g.strokeStyle = '#C9CED2'; g.lineWidth = 3; g.stroke();
      }
      g.beginPath(); g.moveTo(51, 24); g.lineTo(52, 44);
      g.strokeStyle = INK; g.lineWidth = 6.4; g.stroke();
      g.strokeStyle = '#C9CED2'; g.lineWidth = 3; g.stroke();
      g.restore();
      break;
    }
    case 'newspaper':
      break;
    case 'screen': {
      // 纱门
      rr(g, 6, 3, 44, 44, 4, 'rgba(200,208,214,0.92)', INK, 2.8);
      g.strokeStyle = 'rgba(90,100,108,0.85)';
      g.lineWidth = 1.4;
      for (let i = 1; i < 9; i++) { g.beginPath(); g.moveTo(6 + i * 4.6, 5); g.lineTo(6 + i * 4.6, 45); g.stroke(); }
      for (let i = 1; i < 9; i++) { g.beginPath(); g.moveTo(7, 3 + i * 4.6); g.lineTo(49, 3 + i * 4.6); g.stroke(); }
      rr(g, 36, 20, 7, 11, 2.5, '#78909C', INK, 1.8);
      gloss(g, 12, 10, 2.4, 9, 0.04, 0.4);
      break;
    }
  }
}

/** 绘制缓存键：僵尸类型 + 变体 */
export function zombieVariant(type: string): string {
  switch (type) {
    case 'flag': return 'flag';
    case 'pole': return 'pole';
    case 'newspaper': return 'newspaper';
    case 'screen': return 'screen';
    case 'ducky': return 'ducky';
    case 'snorkel': return 'snorkel';
    case 'dolphin': return 'dolphin';
    case 'jack': return 'jack';
    case 'balloon': return 'balloon';
    case 'digger': return 'digger';
    case 'ladder': return 'ladder';
    case 'gargantuar': return 'gargantuar';
    case 'catapult': return 'catapult';
    case 'bungee': return 'bungee';
    default: return 'normal';
  }
}

/** 需要预热的护甲精灵键 */
export const ARMOR_TYPES = ['cone', 'bucket', 'football', 'newspaper', 'screen'] as const;
