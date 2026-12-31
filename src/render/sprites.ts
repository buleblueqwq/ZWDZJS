/**
 * 程序化精灵：所有植物、僵尸与投射物均由 Canvas 2D 代码绘制并缓存到离屏画布。
 * - 不依赖任何外部图片 / 原版素材，全部为原创几何绘制；
 * - 缓存键与类型 id 对应，渲染层按需取用；
 * - 单个精灵绘制失败时返回 null，由渲染层退回占位图形（见 renderer.ts）。
 */

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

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

/** 取得（或绘制）缓存精灵，sprite 以 2 倍分辨率绘制以保证高分屏清晰 */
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

function ell(g: G, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0, stroke?: string, lw = 2): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, TAU);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function circ(g: G, x: number, y: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = 2): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function rr(g: G, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = 2): void {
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
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = lw;
    g.stroke();
  }
}

function line(g: G, x1: number, y1: number, x2: number, y2: number, color: string, lw = 3): void {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.stroke();
}

function eyes(g: G, cx: number, cy: number, gap: number, r = 4, pupil = '#16241a'): void {
  for (const s of [-1, 1]) {
    circ(g, cx + s * gap, cy, r, '#fbfbf2', '#2b3a2b', 1);
    circ(g, cx + s * gap + 1, cy + 0.5, r * 0.48, pupil);
  }
}

function smile(g: G, cx: number, cy: number, w: number, color = '#3a2a1c', lw = 2): void {
  g.beginPath();
  g.arc(cx, cy - w * 0.35, w, 0.25 * Math.PI, 0.75 * Math.PI);
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.stroke();
}

function shade(g: G, cx: number, cy: number, rx: number, ry: number, a = 0.18): void {
  ell(g, cx, cy, rx, ry, `rgba(0,0,0,${a})`);
}

/** 叶片 */
function leaf(g: G, x: number, y: number, len: number, ang: number, color: string, dark: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -len * 0.42, len, 0);
  g.quadraticCurveTo(len * 0.5, len * 0.42, 0, 0);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.strokeStyle = dark;
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
}

/** 通用射手头部（朝右） */
function shooterHead(g: G, cx: number, cy: number, r: number, main: string, dark: string, barrels = 1, barrelLen = 18): void {
  circ(g, cx, cy, r, main, dark, 2.5);
  // 高光
  ell(g, cx - r * 0.3, cy - r * 0.35, r * 0.32, r * 0.22, 'rgba(255,255,255,0.35)');
  // 炮口
  for (let i = 0; i < barrels; i++) {
    const by = cy + (barrels === 1 ? r * 0.05 : (i - (barrels - 1) / 2) * r * 0.55);
    rr(g, cx + r * 0.55, by - 5, barrelLen, 10, 5, main, dark, 2);
    circ(g, cx + r * 0.55 + barrelLen, by, 4.6, '#2e4a25', dark, 1.5);
  }
  // 眼睛
  circ(g, cx + r * 0.18, cy - r * 0.25, r * 0.26, '#fbfbf2', dark, 1.5);
  circ(g, cx + r * 0.28, cy - r * 0.25, r * 0.13, '#16241a');
}

// ---------------------------------------------------------------------------
// 植物精灵
// ---------------------------------------------------------------------------

/** 在 88x96 的局部坐标里绘制植物，根部在 (44, 88) */
export function paintPlant(g: G, type: string, tint: string): void {
  const dark = 'rgba(20,40,20,0.55)';
  shade(g, 44, 87, 26, 7, 0.2);
  switch (type) {
    case 'peashooter':
    case 'snowpea':
    case 'repeater':
    case 'gatling': {
      const main = type === 'snowpea' ? '#63c6e8' : tint;
      const dk = type === 'snowpea' ? '#2a7ea3' : '#24551f';
      // 茎
      line(g, 42, 86, 40, 52, '#3f8a35', 7);
      leaf(g, 40, 78, 20, 0.35, '#58a845', '#2f6a28');
      leaf(g, 42, 74, 18, Math.PI - 0.4, '#4c9a3c', '#2f6a28');
      if (type === 'repeater') {
        rr(g, 14, 56, 16, 22, 8, main, dk, 2.5);
        circ(g, 22, 60, 3.2, '#2e4a25');
        shooterHead(g, 44, 42, 17, main, dk, 2, 20);
      } else if (type === 'gatling') {
        shooterHead(g, 42, 44, 18, main, dk, 3, 22);
        rr(g, 20, 26, 44, 14, 7, '#4a5a3a', '#243018', 2.5);
        rr(g, 30, 20, 24, 12, 6, '#5c6e48', '#243018', 2);
        for (let i = 0; i < 3; i++) circ(g, 30 + i * 10, 36, 3.5, '#ffd84a', '#8a6a1a', 1);
      } else {
        shooterHead(g, 44, 42, 17, main, dk, 1, 22);
        if (type === 'snowpea') {
          // 冰晶
          for (let i = 0; i < 3; i++) {
            const a = -0.9 - i * 0.5;
            line(g, 40 + Math.cos(a) * 12, 34 + Math.sin(a) * 12, 40 + Math.cos(a) * 22, 34 + Math.sin(a) * 22, '#c9f2ff', 2.5);
          }
        }
      }
      break;
    }
    case 'threepeater': {
      const dk = '#24551f';
      line(g, 44, 86, 44, 62, '#3f8a35', 6);
      leaf(g, 44, 80, 18, 0.3, '#58a845', '#2f6a28');
      line(g, 44, 66, 26, 40, '#3f8a35', 5);
      line(g, 44, 66, 62, 40, '#3f8a35', 5);
      line(g, 44, 62, 44, 34, '#3f8a35', 5);
      shooterHead(g, 24, 38, 11, tint, dk, 1, 12);
      shooterHead(g, 64, 38, 11, tint, dk, 1, 12);
      shooterHead(g, 44, 30, 12, tint, dk, 1, 14);
      break;
    }
    case 'sunflower':
    case 'twinsunflower': {
      const heads: [number, number, number][] = type === 'twinsunflower' ? [[28, 38, 17], [60, 30, 17]] : [[44, 36, 21]];
      line(g, 44, 86, 44, 52, '#3f8a35', 7);
      leaf(g, 44, 78, 20, 0.35, '#58a845', '#2f6a28');
      leaf(g, 44, 74, 18, Math.PI - 0.4, '#4c9a3c', '#2f6a28');
      for (const [hx, hy, hr] of heads) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          ell(g, hx + Math.cos(a) * hr * 0.92, hy + Math.sin(a) * hr * 0.92, hr * 0.42, hr * 0.24, i % 2 ? '#ffd84a' : '#f6c62f', a, '#b98a14', 1.5);
        }
        circ(g, hx, hy, hr * 0.66, '#f3b23a', '#8a5a12', 2);
        eyes(g, hx, hy - 2, hr * 0.24, 3, '#3a2a10');
        smile(g, hx, hy + 3, hr * 0.3, '#5a3a10', 2);
      }
      break;
    }
    case 'sunshroom': {
      rr(g, 35, 56, 18, 30, 7, '#f4e6c4', '#8a7a52', 2.5);
      g.beginPath();
      g.ellipse(44, 56, 28, 21, 0, Math.PI, TAU);
      g.closePath();
      g.fillStyle = '#f0d264';
      g.fill();
      g.strokeStyle = '#a8872a';
      g.lineWidth = 2.5;
      g.stroke();
      for (const [sx, sy, sr] of [[32, 48, 5], [50, 42, 6], [60, 52, 4]]) circ(g, sx, sy, sr, '#fff3c2');
      eyes(g, 44, 70, 6, 3.2, '#4a3a1c');
      break;
    }
    case 'wallnut':
    case 'tallnut': {
      const top = type === 'tallnut' ? 10 : 22;
      const grad = g.createLinearGradient(24, top, 66, 88);
      grad.addColorStop(0, '#d3a05e');
      grad.addColorStop(1, tint);
      ell(g, 44, (top + 88) / 2, 26, (88 - top) / 2, grad, 0, '#7a5226', 3);
      ell(g, 34, top + 18, 8, 12, 'rgba(255,255,255,0.18)');
      eyes(g, 44, 54, 9, 4.5, '#3a2a16');
      g.beginPath();
      g.arc(44, 62, 9, 0.15 * Math.PI, 0.85 * Math.PI);
      g.strokeStyle = '#5a3a1a';
      g.lineWidth = 2.5;
      g.stroke();
      // 底部裂纹
      g.beginPath();
      g.moveTo(56, 36); g.lineTo(62, 44); g.lineTo(56, 50);
      g.strokeStyle = 'rgba(90,58,26,0.5)';
      g.lineWidth = 2;
      g.stroke();
      break;
    }
    case 'potatomine': {
      ell(g, 44, 82, 30, 10, '#7a5a3a');
      ell(g, 44, 72, 25, 18, tint, 0, '#6a4526', 3);
      ell(g, 34, 66, 6, 4, 'rgba(255,255,255,0.25)');
      eyes(g, 44, 72, 8, 3.5, '#3a2412');
      // 引信
      line(g, 44, 56, 48, 44, '#5a5a5a', 3);
      circ(g, 48, 42, 4, '#d84a3a', '#7a1a12', 1.5);
      break;
    }
    case 'cherrybomb': {
      line(g, 34, 40, 44, 20, '#4c8a2f', 4);
      line(g, 56, 42, 46, 20, '#4c8a2f', 4);
      leaf(g, 46, 22, 16, -0.5, '#58a845', '#2f6a28');
      circ(g, 32, 62, 20, '#d83b3b', '#7a1c1c', 3);
      circ(g, 58, 66, 19, '#c92f2f', '#7a1c1c', 3);
      ell(g, 26, 55, 6, 4, 'rgba(255,255,255,0.35)');
      ell(g, 52, 59, 6, 4, 'rgba(255,255,255,0.3)');
      eyes(g, 32, 62, 7, 3.6, '#2a1010');
      eyes(g, 58, 66, 7, 3.6, '#2a1010');
      line(g, 24, 54, 34, 59, '#2a1010', 2.5);
      line(g, 64, 58, 54, 63, '#2a1010', 2.5);
      break;
    }
    case 'jalapeno': {
      g.beginPath();
      g.moveTo(46, 24);
      g.bezierCurveTo(70, 34, 66, 74, 40, 86);
      g.bezierCurveTo(26, 78, 22, 46, 40, 28);
      g.closePath();
      g.fillStyle = '#e3472e';
      g.fill();
      g.strokeStyle = '#8a1f12';
      g.lineWidth = 3;
      g.stroke();
      rr(g, 38, 12, 12, 16, 5, '#3f8a35', '#24551f', 2);
      ell(g, 40, 44, 6, 10, 'rgba(255,255,255,0.22)', -0.3);
      eyes(g, 46, 52, 7, 4, '#3a0a0a');
      line(g, 36, 44, 46, 51, '#3a0a0a', 2.5);
      line(g, 62, 46, 52, 53, '#3a0a0a', 2.5);
      g.beginPath();
      g.arc(48, 64, 8, 0.1 * Math.PI, 0.9 * Math.PI);
      g.strokeStyle = '#3a0a0a';
      g.lineWidth = 2.5;
      g.stroke();
      break;
    }
    case 'iceberg': {
      ell(g, 44, 68, 30, 22, '#8fe0c4', 0, '#3d9a7c', 3);
      ell(g, 34, 58, 14, 12, '#b7f0dc', -0.4, '#3d9a7c', 2);
      ell(g, 56, 60, 13, 11, '#a6ebd3', 0.4, '#3d9a7c', 2);
      eyes(g, 44, 68, 9, 4, '#1c4a3c');
      g.beginPath();
      g.arc(44, 74, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      g.strokeStyle = '#1c4a3c';
      g.lineWidth = 2;
      g.stroke();
      break;
    }
    case 'coffee': {
      ell(g, 44, 62, 20, 26, '#7b4a2b', 0.25, '#3d2210', 3);
      line(g, 32, 64, 56, 56, '#3d2210', 2.5);
      eyes(g, 40, 56, 6, 3.6, '#1a0e06');
      smile(g, 44, 66, 5, '#1a0e06', 2);
      break;
    }
    case 'gravebuster': {
      ell(g, 44, 64, 28, 24, '#7b8b6f', 0, '#3d4a35', 3);
      ell(g, 34, 52, 11, 10, '#93a586', -0.3, '#3d4a35', 2);
      ell(g, 56, 52, 11, 10, '#8b9d7e', 0.3, '#3d4a35', 2);
      // 大嘴
      ell(g, 46, 74, 14, 9, '#2e1c1c');
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(34 + i * 7, 68); g.lineTo(38 + i * 7, 75); g.lineTo(42 + i * 7, 68);
        g.closePath();
        g.fillStyle = '#f2f0dc';
        g.fill();
      }
      eyes(g, 44, 54, 9, 4, '#1c2418');
      break;
    }
    case 'plantern': {
      line(g, 44, 86, 44, 66, '#6a5a3a', 4);
      rr(g, 30, 34, 28, 34, 6, 'rgba(255,236,150,0.55)', '#8a6a2a', 3);
      rr(g, 26, 30, 36, 8, 4, '#8a6a2a', '#4a3a12', 2);
      rr(g, 26, 64, 36, 8, 4, '#8a6a2a', '#4a3a12', 2);
      circ(g, 44, 50, 9, '#ffe27a');
      circ(g, 41, 47, 3, '#fff8d0');
      break;
    }
    case 'cactus': {
      rr(g, 34, 30, 20, 58, 10, tint, '#24551f', 3);
      rr(g, 16, 48, 14, 10, 5, tint, '#24551f', 2.5);
      rr(g, 16, 34, 10, 22, 5, tint, '#24551f', 2.5);
      rr(g, 58, 56, 14, 10, 5, tint, '#24551f', 2.5);
      rr(g, 62, 42, 10, 22, 5, tint, '#24551f', 2.5);
      for (let i = 0; i < 6; i++) {
        line(g, 38, 38 + i * 8, 30, 35 + i * 8, '#e8f2c8', 2);
        line(g, 50, 38 + i * 8, 58, 35 + i * 8, '#e8f2c8', 2);
      }
      circ(g, 44, 24, 8, '#e86a8a', '#8a2a4a', 2);
      eyes(g, 44, 48, 6, 3.5, '#143a14');
      smile(g, 44, 56, 5, '#143a14', 2);
      break;
    }
    case 'chomper': {
      line(g, 42, 86, 38, 62, '#3f8a35', 7);
      leaf(g, 40, 80, 20, 0.35, '#58a845', '#2f6a28');
      leaf(g, 42, 78, 18, Math.PI - 0.4, '#4c9a3c', '#2f6a28');
      // 张开的大嘴（朝右上）
      ell(g, 46, 44, 24, 18, '#5a2a72', -0.25, '#2e123c', 3);
      ell(g, 50, 40, 19, 11, '#2e123c', -0.25);
      for (let i = 0; i < 5; i++) {
        const tx = 34 + i * 7;
        g.beginPath();
        g.moveTo(tx - 4, 34 - i * 1.6); g.lineTo(tx, 26 - i * 1.6); g.lineTo(tx + 4, 34 - i * 1.6);
        g.closePath();
        g.fillStyle = '#f2f0dc';
        g.fill();
      }
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(36 + i * 8, 52 - i * 2); g.lineTo(40 + i * 8, 58 - i * 2); g.lineTo(44 + i * 8, 52 - i * 2);
        g.closePath();
        g.fillStyle = '#f2f0dc';
        g.fill();
      }
      eyes(g, 42, 30, 10, 3.8, '#f8f0ff');
      break;
    }
    case 'squash': {
      const grad = g.createLinearGradient(26, 30, 62, 88);
      grad.addColorStop(0, '#b6dc72');
      grad.addColorStop(1, tint);
      g.beginPath();
      g.moveTo(44, 24);
      g.bezierCurveTo(70, 30, 70, 70, 62, 86);
      g.lineTo(26, 86);
      g.bezierCurveTo(18, 70, 18, 30, 44, 24);
      g.closePath();
      g.fillStyle = grad;
      g.fill();
      g.strokeStyle = '#4a6a22';
      g.lineWidth = 3;
      g.stroke();
      rr(g, 40, 14, 8, 14, 4, '#5a8a35', '#2e4a18', 2);
      eyes(g, 44, 52, 9, 4.5, '#1c2c10');
      line(g, 30, 44, 42, 51, '#1c2c10', 3);
      line(g, 58, 44, 46, 51, '#1c2c10', 3);
      g.beginPath();
      g.arc(44, 62, 8, 1.15 * Math.PI, 1.85 * Math.PI);
      g.strokeStyle = '#1c2c10';
      g.lineWidth = 2.5;
      g.stroke();
      break;
    }
    case 'spikeweed':
    case 'spikerock': {
      const base = type === 'spikerock' ? '#5f5478' : '#6f8f3a';
      const spike = type === 'spikerock' ? '#cfc6e8' : '#d8e8a0';
      rr(g, 8, 74, 72, 12, 6, base, 'rgba(20,30,10,0.6)', 2);
      const n = type === 'spikerock' ? 7 : 6;
      for (let i = 0; i < n; i++) {
        const sx = 14 + i * ((60) / (n - 1));
        g.beginPath();
        g.moveTo(sx - 6, 76); g.lineTo(sx, 56); g.lineTo(sx + 6, 76);
        g.closePath();
        g.fillStyle = spike;
        g.fill();
        g.strokeStyle = base;
        g.lineWidth = 1.5;
        g.stroke();
      }
      break;
    }
    case 'pumpkin': {
      // 空心南瓜壳：外圈橙色，中间镂空
      g.beginPath();
      g.ellipse(44, 58, 40, 34, 0, 0, TAU);
      g.ellipse(44, 58, 27, 23, 0, 0, TAU, true);
      g.fillStyle = '#dd812b';
      g.fill('evenodd');
      g.strokeStyle = '#8a4a10';
      g.lineWidth = 3;
      g.stroke();
      for (const a of [-0.6, 0, 0.6]) {
        g.beginPath();
        g.ellipse(44, 58, 34, 28, a, 0.55 * Math.PI, 1.45 * Math.PI);
        g.strokeStyle = 'rgba(138,74,16,0.5)';
        g.lineWidth = 2;
        g.stroke();
      }
      // 顶部瓜蒂
      rr(g, 40, 18, 8, 12, 3, '#5a7a2a', '#2e4a18', 2);
      break;
    }
    case 'magnet': {
      rr(g, 36, 54, 16, 32, 7, '#e8d8c8', '#6a5a4a', 2.5);
      g.beginPath();
      g.ellipse(44, 54, 27, 20, 0, Math.PI, TAU);
      g.closePath();
      g.fillStyle = '#d95d6e';
      g.fill();
      g.strokeStyle = '#7a2434';
      g.lineWidth = 2.5;
      g.stroke();
      // 磁铁
      g.beginPath();
      g.arc(44, 32, 12, Math.PI, 0);
      g.strokeStyle = '#c8ccd8';
      g.lineWidth = 8;
      g.stroke();
      rr(g, 24, 30, 9, 12, 3, '#e04a4a', '#7a1a1a', 1.5);
      rr(g, 55, 30, 9, 12, 3, '#4a6ae0', '#1a2a7a', 1.5);
      eyes(g, 44, 68, 6, 3.2, '#3a1a1a');
      break;
    }
    case 'cabbage':
    case 'kernel':
    case 'melon':
    case 'wintermelon': {
      const main = type === 'wintermelon' ? '#5b9bd5' : type === 'melon' ? '#3f9d4a' : type === 'kernel' ? '#f2cf4a' : '#7fbf4d';
      const dk = type === 'wintermelon' ? '#2a5a8a' : type === 'melon' ? '#1f5a28' : type === 'kernel' ? '#9a7a1a' : '#3a6a22';
      line(g, 44, 86, 44, 60, '#3f8a35', 6);
      leaf(g, 44, 80, 18, 0.35, '#58a845', '#2f6a28');
      // 投石臂
      line(g, 44, 58, 62, 34, '#4c8a2f', 5);
      circ(g, 64, 32, 9, main, dk, 2.5);
      // 主体
      circ(g, 40, 62, 22, main, dk, 3);
      if (type === 'melon' || type === 'wintermelon') {
        for (const off of [-10, 0, 10]) {
          g.beginPath();
          g.ellipse(40, 62, Math.abs(off) + 2, 21, 0, -1.2, 1.2);
          g.strokeStyle = 'rgba(10,40,20,0.35)';
          g.lineWidth = 2.5;
          g.stroke();
        }
      } else if (type === 'kernel') {
        for (let i = 0; i < 4; i++) line(g, 28, 52 + i * 6, 52, 52 + i * 6, 'rgba(154,122,26,0.45)', 2);
      } else {
        g.beginPath();
        g.arc(40, 62, 12, 0.3, 2.4);
        g.strokeStyle = 'rgba(58,106,34,0.5)';
        g.lineWidth = 2.5;
        g.stroke();
      }
      eyes(g, 40, 58, 8, 3.8, '#1c2c14');
      smile(g, 40, 66, 5, '#1c2c14', 2);
      break;
    }
    case 'corncannon': {
      // 炮身（横放玉米棒）
      rr(g, 10, 46, 60, 24, 12, '#f2cf4a', '#9a7a1a', 3);
      for (let i = 0; i < 5; i++) line(g, 18 + i * 10, 48, 18 + i * 10, 68, 'rgba(154,122,26,0.4)', 2);
      rr(g, 64, 50, 16, 16, 6, '#e8b93a', '#9a7a1a', 3);
      circ(g, 80, 58, 8, '#7a5a1a', '#4a3608', 2);
      leaf(g, 14, 50, 18, -0.6, '#58a845', '#2f6a28');
      leaf(g, 16, 66, 16, 2.2, '#4c9a3c', '#2f6a28');
      // 轮子
      circ(g, 28, 80, 10, '#6a5a4a', '#2e2418', 3);
      circ(g, 54, 80, 10, '#6a5a4a', '#2e2418', 3);
      circ(g, 28, 80, 3.5, '#c8b89a');
      circ(g, 54, 80, 3.5, '#c8b89a');
      eyes(g, 36, 54, 8, 3.5, '#3a2a08');
      break;
    }
    case 'lilypad': {
      g.beginPath();
      g.ellipse(44, 72, 38, 16, 0, 0.12, TAU - 0.12);
      g.lineTo(44, 72);
      g.closePath();
      g.fillStyle = '#4eac54';
      g.fill();
      g.strokeStyle = '#1f5a28';
      g.lineWidth = 2.5;
      g.stroke();
      g.beginPath();
      g.ellipse(44, 70, 26, 9, 0, 0, TAU);
      g.strokeStyle = 'rgba(255,255,255,0.25)';
      g.lineWidth = 2;
      g.stroke();
      circ(g, 62, 66, 5, '#ffd0e0', '#b05a7a', 1.5);
      break;
    }
    case 'flowerpot': {
      g.beginPath();
      g.moveTo(16, 52); g.lineTo(72, 52); g.lineTo(62, 86); g.lineTo(26, 86);
      g.closePath();
      g.fillStyle = '#c96b45';
      g.fill();
      g.strokeStyle = '#6a3218';
      g.lineWidth = 3;
      g.stroke();
      rr(g, 10, 44, 68, 14, 5, '#d87a50', '#6a3218', 3);
      ell(g, 44, 46, 26, 5, '#4a2e1a');
      break;
    }
    case 'blover': {
      line(g, 44, 88, 44, 58, '#2e7a3a', 5);
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i - 1) * (TAU / 3);
        const cx = 44 + Math.cos(a) * 18;
        const cy = 44 + Math.sin(a) * 18;
        circ(g, cx, cy, 15, '#44b56b', '#1f6a38', 2.5);
        circ(g, cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, 5, 'rgba(255,255,255,0.22)');
      }
      circ(g, 44, 46, 6, '#2e7a3a');
      eyes(g, 44, 54, 7, 3, '#0e2a12');
      break;
    }
    case 'gloom': {
      rr(g, 38, 60, 12, 26, 6, '#d8c8b8', '#6a5a4a', 2.5);
      ell(g, 44, 56, 32, 24, '#7d4aa8', 0, '#3a1c52', 3);
      // 喷口
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2;
        circ(g, 44 + Math.cos(a) * 30, 56 + Math.sin(a) * 22, 5.5, '#5a2a7a', '#2e123c', 2);
        circ(g, 44 + Math.cos(a) * 31, 56 + Math.sin(a) * 23, 2.2, '#b98ad8');
      }
      ell(g, 36, 44, 6, 4, 'rgba(255,255,255,0.25)');
      eyes(g, 44, 58, 8, 3.6, '#f0e0ff');
      break;
    }
    case 'cattail': {
      line(g, 44, 88, 44, 40, '#3f8a35', 6);
      leaf(g, 44, 84, 26, 2.5, '#58a845', '#2f6a28');
      // 尾巴
      g.save();
      g.translate(44, 34);
      g.rotate(-0.5);
      rr(g, -6, -26, 12, 34, 6, '#c9814a', '#6a3e18', 2.5);
      eyes(g, 0, -12, 3.5, 2.2, '#3a2410');
      g.restore();
      rr(g, 36, 52, 16, 12, 5, '#6a8a3a', '#2e4a18', 2);
      eyes(g, 44, 58, 5, 2.6, '#12200a');
      break;
    }
    default: {
      // 未知植物：占位（带首字母）
      circ(g, 44, 56, 26, tint || '#5cae43', '#234018', 3);
      g.fillStyle = '#ffffff';
      g.font = 'bold 22px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((type[0] || '?').toUpperCase(), 44, 58);
    }
  }
}

// ---------------------------------------------------------------------------
// 僵尸精灵
// ---------------------------------------------------------------------------

/** 0..1 的装甲等级用于绘制破损：renderer 会在装甲减少时使用不同帧 */
export function paintZombieBody(g: G, type: string, tint: string, variant = 'normal'): void {
  const W = ZOMBIE_SPRITE_W;
  const feet = 94;
  const skin = '#b7c9a4';
  const skinDk = '#6a7a58';
  const bodyMain = variant === 'jack' ? '#6a7ab0' : variant === 'pole' ? '#7a9a6a' : tint;
  shade(g, W / 2, feet, 24, 6, 0.25);

  if (type === 'zomboni') return; // 冰车单独绘制

  // 腿
  rr(g, 24, feet - 22, 9, 22, 3, '#3a4a3a', '#1a241a', 2);
  rr(g, 39, feet - 22, 9, 22, 3, '#33422f', '#1a241a', 2);
  rr(g, 22, feet - 6, 13, 7, 3, '#2a2a2a');
  rr(g, 37, feet - 6, 13, 7, 3, '#2a2a2a');
  // 躯干（衣服）
  rr(g, 20, 46, 32, 30, 8, bodyMain, '#26301f', 2.5);
  // 衣服破损下摆
  g.beginPath();
  g.moveTo(22, 74); g.lineTo(27, 80); g.lineTo(32, 74); g.lineTo(37, 80); g.lineTo(42, 74); g.lineTo(47, 80); g.lineTo(51, 74);
  g.closePath();
  g.fillStyle = bodyMain;
  g.fill();
  // 手臂（向左伸出）
  rr(g, 2, 50, 24, 9, 4, bodyMain, '#26301f', 2);
  rr(g, 6, 58, 20, 8, 4, bodyMain, '#26301f', 2);
  circ(g, 3, 54, 5, skin, skinDk, 1.5);
  circ(g, 7, 62, 5, skin, skinDk, 1.5);
  // 头
  circ(g, 34, 32, 16, skin, skinDk, 2.5);
  // 头发
  g.beginPath();
  g.moveTo(20, 26); g.quadraticCurveTo(28, 12, 42, 16); g.quadraticCurveTo(50, 18, 50, 26);
  g.quadraticCurveTo(40, 20, 30, 26); g.closePath();
  g.fillStyle = '#4a3a2a';
  g.fill();
  // 眼睛（凹陷、发黄）
  circ(g, 27, 32, 4.5, '#f2e6b8', '#3a3a22', 1.2);
  circ(g, 36, 33, 4, '#f2e6b8', '#3a3a22', 1.2);
  circ(g, 26, 32, 2, '#5a1a1a');
  circ(g, 35, 33, 1.8, '#5a1a1a');
  // 嘴
  rr(g, 26, 40, 14, 6, 2, '#3a1a1a');
  g.fillStyle = '#e8e0c0';
  g.fillRect(29, 40, 3, 3);
  g.fillRect(35, 40, 3, 3);

  // 特征配件
  if (variant === 'flag') {
    line(g, 10, 20, 10, 86, '#7a5a3a', 4);
    g.beginPath();
    g.moveTo(10, 22); g.lineTo(-18, 30); g.lineTo(10, 40);
    g.closePath();
    g.fillStyle = '#d84a4a';
    g.fill();
    g.strokeStyle = '#7a1a1a';
    g.lineWidth = 2;
    g.stroke();
  }
  if (variant === 'pole') {
    line(g, 2, 84, 62, 18, '#c8a25a', 5);
    rr(g, 46, 44, 14, 18, 4, '#d8d8e8', '#5a5a7a', 2);
  }
  if (variant === 'newspaper') {
    g.save();
    g.translate(2, 48);
    g.rotate(-0.2);
    rr(g, -6, 0, 26, 20, 2, '#efe9d8', '#5a5440', 2);
    for (let i = 0; i < 3; i++) line(g, -2, 5 + i * 5, 16, 5 + i * 5, '#8a8470', 1.5);
    g.restore();
  }
  if (variant === 'screen') {
    g.save();
    g.translate(0, 34);
    rr(g, -8, 0, 26, 48, 3, 'rgba(170,180,190,0.75)', '#4a5560', 3);
    for (let i = 0; i < 4; i++) line(g, -4 + i * 6, 3, -4 + i * 6, 45, '#5a6570', 1.5);
    for (let i = 0; i < 6; i++) line(g, -5, 6 + i * 7, 15, 6 + i * 7, '#5a6570', 1.5);
    g.restore();
  }
  if (variant === 'ducky') {
    // 鸭子救生圈
    g.beginPath();
    g.ellipse(34, 72, 32, 12, 0, 0, TAU);
    g.ellipse(34, 72, 16, 5, 0, 0, TAU, true);
    g.fillStyle = '#f2d84a';
    g.fill('evenodd');
    g.strokeStyle = '#9a7a1a';
    g.lineWidth = 2.5;
    g.stroke();
    circ(g, 62, 64, 9, '#f2d84a', '#9a7a1a', 2);
    circ(g, 65, 62, 1.8, '#2a2a2a');
    g.beginPath();
    g.moveTo(70, 64); g.lineTo(78, 66); g.lineTo(70, 69); g.closePath();
    g.fillStyle = '#e8822a';
    g.fill();
  }
  if (variant === 'snorkel') {
    // 潜水面镜 + 呼吸管
    rr(g, 20, 24, 30, 12, 5, 'rgba(120,200,230,0.65)', '#2a5a7a', 2.5);
    circ(g, 27, 31, 4, '#d8f2ff', '#2a5a7a', 1.2);
    circ(g, 38, 31, 4, '#d8f2ff', '#2a5a7a', 1.2);
    line(g, 52, 30, 56, 12, '#e8c84a', 4);
    circ(g, 56, 10, 3, '#e8c84a');
  }
  if (variant === 'dolphin') {
    // 脚蹼与冲浪板
    ell(g, 36, 88, 34, 7, '#8a9ab0', 0, '#3a4a5a', 2);
  }
  if (variant === 'jack') {
    // 跳跳杆
    line(g, 14, 90, 14, 40, '#b8b8c8', 4);
    rr(g, 8, 40, 12, 10, 4, '#8a8aa0', '#3a3a4a', 2);
    line(g, 14, 88, 14, 94, '#5a5a6a', 5);
  }
  if (variant === 'balloon') {
    // 气球
    line(g, 34, 16, 34, -6, '#e8e8e8', 1.5);
    ell(g, 34, -20, 20, 24, '#e04a5a', 0, '#7a1a2a', 2.5);
    ell(g, 28, -28, 6, 8, 'rgba(255,255,255,0.35)', -0.4);
  }
  if (variant === 'digger') {
    // 安全帽 + 镐
    g.beginPath();
    g.arc(34, 26, 18, Math.PI, 0);
    g.closePath();
    g.fillStyle = '#f2c22a';
    g.fill();
    g.strokeStyle = '#8a6a12';
    g.lineWidth = 2.5;
    g.stroke();
    rr(g, 12, 24, 46, 6, 3, '#f2c22a', '#8a6a12', 2);
    circ(g, 34, 18, 4, '#fff2a8');
    line(g, 54, 80, 66, 46, '#7a5a3a', 4);
    g.beginPath();
    g.arc(66, 44, 12, -2.4, -0.4);
    g.strokeStyle = '#9aa0a8';
    g.lineWidth = 5;
    g.stroke();
  }
  if (variant === 'ladder') {
    // 扛着梯子
    g.save();
    g.translate(8, 52);
    g.rotate(-0.55);
    line(g, 0, 0, 0, 54, '#b98a4a', 4);
    line(g, 14, 0, 14, 54, '#b98a4a', 4);
    for (let i = 0; i < 5; i++) line(g, 0, 6 + i * 11, 14, 6 + i * 11, '#a87a3a', 3);
    g.restore();
  }
  if (variant === 'gargantuar') {
    // 背上的小鬼 + 电线杆
    circ(g, 50, 50, 8, skin, skinDk, 2);
    line(g, 62, 88, 64, 26, '#8a6a4a', 8);
    rr(g, 54, 22, 22, 14, 5, '#8a6a4a', '#3a2a1a', 2.5);
    // 更宽的肩膀
    rr(g, 16, 42, 40, 12, 6, bodyMain, '#26301f', 2.5);
  }
  if (variant === 'catapult') {
    // 投篮车：车身 + 球筐
    rr(g, 4, 56, 64, 26, 8, '#6a8a5a', '#26301f', 3);
    circ(g, 18, 84, 9, '#3a3a3a', '#161616', 3);
    circ(g, 54, 84, 9, '#3a3a3a', '#161616', 3);
    line(g, 50, 56, 60, 26, '#8a8a9a', 5);
    ell(g, 62, 22, 14, 5, '#e8e0d0', 0, '#8a3a1a', 3);
    circ(g, 60, 34, 7, '#e07a2a', '#7a3a10', 2);
  }
  if (variant === 'bungee') {
    // 从上方垂下的绳子
    line(g, 34, 16, 34, -10, '#5a4a3a', 2.5);
    rr(g, 24, 46, 22, 28, 6, '#7a4a8a', '#2e1838', 2);
  }
}

/** 僵尸装甲（单独精灵，便于破损/掉落时直接不绘制） */
export function paintArmor(g: G, armorType: string): void {
  switch (armorType) {
    case 'cone':
      g.beginPath();
      g.moveTo(28, 44); g.lineTo(36, 4); g.lineTo(44, 44);
      g.closePath();
      g.fillStyle = '#e88a2a';
      g.fill();
      g.strokeStyle = '#8a4a10';
      g.lineWidth = 3;
      g.stroke();
      line(g, 31, 32, 41, 32, '#fff2d8', 4);
      line(g, 34, 20, 39, 20, '#fff2d8', 3);
      break;
    case 'bucket':
      g.beginPath();
      g.moveTo(10, 42); g.lineTo(16, 6); g.lineTo(42, 6); g.lineTo(48, 42);
      g.closePath();
      g.fillStyle = '#a8b0b8';
      g.fill();
      g.strokeStyle = '#4a525a';
      g.lineWidth = 3;
      g.stroke();
      ell(g, 29, 8, 15, 4, '#c8d0d8', 0, '#4a525a', 2.5);
      line(g, 18, 28, 40, 28, 'rgba(70,80,90,0.5)', 2.5);
      line(g, 20, 14, 18, 36, 'rgba(255,255,255,0.4)', 3);
      break;
    case 'football': {
      g.beginPath();
      g.arc(28, 32, 24, Math.PI * 0.95, Math.PI * 2.05);
      g.closePath();
      g.fillStyle = '#c83a3a';
      g.fill();
      g.strokeStyle = '#6a1616';
      g.lineWidth = 3;
      g.stroke();
      line(g, 28, 8, 28, 26, '#f2e6c8', 4);
      // 面罩
      line(g, 44, 30, 52, 34, '#d8d8d8', 3);
      line(g, 44, 38, 52, 40, '#d8d8d8', 3);
      line(g, 52, 28, 52, 44, '#d8d8d8', 3);
      break;
    }
    case 'newspaper':
      // 报纸是拿在手里的，由身体精灵绘制；这里画备用眼镜反光
      break;
    case 'screen': {
      rr(g, 6, 4, 44, 42, 4, 'rgba(160,170,180,0.55)', '#4a5560', 3);
      for (let i = 0; i < 6; i++) line(g, 10 + i * 7, 7, 10 + i * 7, 43, '#55606a', 1.6);
      for (let i = 0; i < 5; i++) line(g, 8, 10 + i * 8, 48, 10 + i * 8, '#55606a', 1.6);
      rr(g, 34, 24, 10, 6, 2, '#c8ccd0', '#4a5560', 1.5);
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

/** 需要预热的装甲精灵键 */
export const ARMOR_TYPES = ['cone', 'bucket', 'football', 'newspaper', 'screen'] as const;
