/**
 * 背景绘制（离屏缓存）：
 * 分层顺序：天空/远景树篱 → 左侧房屋 → 草坪条纹 → 右侧出怪口树篱 → 暗角 → 夜晚色调 → 底部前景。
 * 草坪为 5 行（泳池 6 行）横向明暗条纹，不画网格线，仅在棋盘区内用极低透明度竖条暗示列边界。
 * 所有坐标沿用逻辑网格（BOARD_X=150, CELL_W=94, 9 列）。
 */
import {
  BOARD_X, BOARD_W, BOARD_Y, CELL_W, COLS, LOGICAL_H, LOGICAL_W,
  type LevelDef, type SceneType,
} from '../engine/types';
import { SCENE_PALETTES, type ScenePalette } from './palette';

const TAU = Math.PI * 2;

export function sceneRows(scene: SceneType): number {
  return scene === 'pool' ? 6 : 5;
}

/** 确定性伪随机（背景细节每次构建都一致） */
function rnd(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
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

function circle(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = fill;
  g.fill();
}

/** 草叶簇：三片向上的短叶 */
function tuft(g: CanvasRenderingContext2D, x: number, y: number, h: number, color: string, dark: string): void {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = dark;
  g.lineWidth = 3.2;
  for (const [dx, lean] of [[-5, -4], [0, 0], [5, 4]] as const) {
    g.beginPath();
    g.moveTo(x + dx, y);
    g.quadraticCurveTo(x + dx + lean * 0.4, y - h * 0.6, x + dx + lean, y - h);
    g.stroke();
  }
  g.strokeStyle = color;
  g.lineWidth = 1.8;
  for (const [dx, lean] of [[-5, -4], [0, 0], [5, 4]] as const) {
    g.beginPath();
    g.moveTo(x + dx, y);
    g.quadraticCurveTo(x + dx + lean * 0.4, y - h * 0.6, x + dx + lean, y - h);
    g.stroke();
  }
  g.restore();
}

// ---------------------------------------------------------------------------
// 天空与远景
// ---------------------------------------------------------------------------

function paintSky(g: CanvasRenderingContext2D, pal: ScenePalette): void {
  const horizon = BOARD_Y + 30;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(1, pal.skyBottom);
  g.fillStyle = sky;
  g.fillRect(0, 0, LOGICAL_W, horizon + 4);

  if (pal.night) {
    // 星空
    for (let i = 0; i < 46; i++) {
      const sx = rnd(i * 3.1) * LOGICAL_W;
      const sy = 4 + rnd(i * 7.7) * 100;
      const r = 0.8 + rnd(i * 1.9) * 1.3;
      g.globalAlpha = 0.25 + rnd(i * 2.3) * 0.5;
      g.fillStyle = '#f2eeda';
      g.beginPath();
      g.arc(sx, sy, r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
    // 月亮（带暗面与柔光）
    const mg = g.createRadialGradient(1124, 62, 6, 1124, 62, 74);
    mg.addColorStop(0, 'rgba(255,246,214,0.45)');
    mg.addColorStop(1, 'rgba(255,246,214,0)');
    g.fillStyle = mg;
    g.beginPath();
    g.arc(1124, 62, 74, 0, TAU);
    g.fill();
    circle(g, 1124, 62, 30, '#f4ecc8');
    g.fillStyle = pal.skyTop;
    g.beginPath();
    g.arc(1112, 54, 27, 0, TAU);
    g.fill();
  } else {
    // 太阳光晕
    const sx = 1120;
    const sy = 56;
    const sg = g.createRadialGradient(sx, sy, 8, sx, sy, 96);
    sg.addColorStop(0, 'rgba(255,244,196,0.95)');
    sg.addColorStop(0.32, 'rgba(255,222,128,0.55)');
    sg.addColorStop(1, 'rgba(255,222,128,0)');
    g.fillStyle = sg;
    g.fillRect(sx - 100, 0, 200, 160);
    circle(g, sx, sy, 24, '#FFE08A');
    circle(g, sx - 6, sy - 6, 9, 'rgba(255,248,214,0.75)');
  }

  // 云朵（低饱和、扁圆形）
  const cloudA = pal.night ? 'rgba(210,220,236,0.10)' : 'rgba(255,255,255,0.42)';
  for (let i = 0; i < 5; i++) {
    const cx = 180 + i * 236 + rnd(i * 4.2) * 60;
    const cy = 100 + rnd(i * 9.1) * 14;
    g.fillStyle = cloudA;
    g.beginPath();
    g.ellipse(cx, cy, 54, 12, 0, 0, TAU);
    g.ellipse(cx + 30, cy - 7, 34, 11, 0, 0, TAU);
    g.ellipse(cx - 34, cy - 4, 26, 9, 0, 0, TAU);
    g.fill();
  }

  // 远景树篱剪影
  g.fillStyle = pal.hedgeDark;
  g.beginPath();
  g.moveTo(0, horizon + 4);
  g.lineTo(0, 116);
  for (let x = 0; x <= LOGICAL_W; x += 26) {
    const y = 112 + Math.sin(x * 0.031 + 0.6) * 3 + Math.sin(x * 0.013) * 2 + rnd(x) * 2;
    g.lineTo(x, y);
  }
  g.lineTo(LOGICAL_W, horizon + 4);
  g.closePath();
  g.fill();
  // 剪影顶部受光边
  g.strokeStyle = pal.hedge;
  g.globalAlpha = 0.55;
  g.lineWidth = 2.5;
  g.beginPath();
  for (let x = 0; x <= LOGICAL_W; x += 26) {
    const y = 113 + Math.sin(x * 0.031 + 0.6) * 3 + Math.sin(x * 0.013) * 2 + rnd(x) * 2;
    if (x === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.globalAlpha = 1;
  // 地平线以上的草坪底色（防止条纹间露缝）
  g.fillStyle = pal.lawnEdge;
  g.fillRect(0, BOARD_Y - 2, LOGICAL_W, LOGICAL_H - BOARD_Y + 2);
}

// ---------------------------------------------------------------------------
// 左侧房屋（只露边缘）
// ---------------------------------------------------------------------------

function paintHouse(g: CanvasRenderingContext2D, pal: ScenePalette): void {
  const edge = BOARD_X; // 150
  const ink = 'rgba(46,59,31,0.85)';

  // 墙体
  const wall = g.createLinearGradient(0, 0, edge, 0);
  wall.addColorStop(0, pal.house);
  wall.addColorStop(0.7, pal.house);
  wall.addColorStop(1, pal.houseShade);
  g.fillStyle = wall;
  g.fillRect(0, 96, edge, LOGICAL_H - 96);

  // 墙面抹灰纹理（横向极淡的抹痕与斑点）
  g.strokeStyle = 'rgba(90,70,45,0.10)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 14; i++) {
    const y = 116 + i * 43 + rnd(i) * 10;
    g.beginPath();
    g.moveTo(0, y);
    g.quadraticCurveTo(edge * 0.5, y + (rnd(i * 2.3) - 0.5) * 5, edge - 12, y + (rnd(i * 5.1) - 0.5) * 4);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    const x = rnd(i * 3.3) * (edge - 20);
    const y = 110 + rnd(i * 8.9) * 560;
    g.fillStyle = i % 2 ? 'rgba(255,246,220,0.16)' : 'rgba(90,64,36,0.10)';
    g.beginPath();
    g.ellipse(x, y, 4 + rnd(i) * 8, 2 + rnd(i * 1.7) * 3, 0, 0, TAU);
    g.fill();
  }

  // 墙脚踢脚线
  g.fillStyle = 'rgba(70,45,25,0.30)';
  g.fillRect(0, LOGICAL_H - 34, edge - 10, 34);

  // 右侧木梁（屋檐立柱）
  g.fillStyle = pal.houseTrim;
  g.fillRect(edge - 11, 96, 11, LOGICAL_H - 96);
  g.fillStyle = 'rgba(255,240,210,0.20)';
  g.fillRect(edge - 11, 96, 2.5, LOGICAL_H - 96);
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(edge - 3, 96, 3, LOGICAL_H - 96);

  // 窗户（木框 + 玻璃 + 十字窗棂 + 窗台）
  const wx = 32, wy = 176, ww = 82, wh = 94;
  g.fillStyle = 'rgba(0,0,0,0.18)';
  rrPath(g, wx - 2, wy + 4, ww + 12, wh + 10, 5);
  g.fill();
  g.fillStyle = pal.houseTrim;
  rrPath(g, wx - 7, wy - 7, ww + 14, wh + 14, 7);
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 3;
  g.stroke();
  // 玻璃
  const glass = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
  if (pal.night) {
    glass.addColorStop(0, pal.windowLit);
    glass.addColorStop(1, pal.windowShade);
  } else {
    glass.addColorStop(0, pal.window);
    glass.addColorStop(1, pal.windowShade);
  }
  g.fillStyle = glass;
  rrPath(g, wx, wy, ww, wh, 3);
  g.fill();
  // 玻璃斜向高光
  g.save();
  rrPath(g, wx, wy, ww, wh, 3);
  g.clip();
  g.fillStyle = pal.night ? 'rgba(255,250,220,0.25)' : 'rgba(255,255,255,0.30)';
  g.beginPath();
  g.moveTo(wx - 12, wy + wh);
  g.lineTo(wx + 26, wy - 12);
  g.lineTo(wx + 48, wy - 12);
  g.lineTo(wx + 10, wy + wh);
  g.closePath();
  g.fill();
  g.fillStyle = pal.night ? 'rgba(255,250,220,0.16)' : 'rgba(255,255,255,0.18)';
  g.beginPath();
  g.moveTo(wx + 30, wy + wh);
  g.lineTo(wx + 62, wy - 12);
  g.lineTo(wx + 70, wy - 12);
  g.lineTo(wx + 38, wy + wh);
  g.closePath();
  g.fill();
  g.restore();
  // 玻璃内阴影（左上受光、右下压暗）
  g.fillStyle = 'rgba(30,40,50,0.16)';
  g.beginPath();
  g.moveTo(wx + ww, wy);
  g.lineTo(wx + ww, wy + wh);
  g.lineTo(wx, wy + wh);
  g.lineTo(wx + ww * 0.35, wy + wh - 8);
  g.lineTo(wx + ww - 8, wy + 8);
  g.closePath();
  g.fill();
  // 窗棂
  g.fillStyle = pal.houseTrim;
  g.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  g.fillRect(wx, wy + wh / 2 - 3, ww, 6);
  g.strokeStyle = 'rgba(46,35,20,0.45)';
  g.lineWidth = 1.5;
  g.strokeRect(wx + ww / 2 - 3, wy, 6, wh);
  g.strokeRect(wx, wy + wh / 2 - 3, ww, 6);
  // 窗台
  g.fillStyle = pal.houseTrim;
  rrPath(g, wx - 14, wy + wh + 4, ww + 28, 11, 3);
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 2.5;
  g.stroke();
  g.fillStyle = 'rgba(255,240,210,0.28)';
  g.fillRect(wx - 10, wy + wh + 5, ww + 18, 2.5);

  // 门（木门 + 门板 + 把手 + 门垫）
  const dx = 36, dy = 472, dw = 82, dh = 222;
  g.fillStyle = 'rgba(0,0,0,0.20)';
  rrPath(g, dx + 6, dy + 6, dw, dh, 12);
  g.fill();
  g.fillStyle = pal.houseTrim;
  rrPath(g, dx - 7, dy - 7, dw + 14, dh + 14, 14);
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 3;
  g.stroke();
  const door = g.createLinearGradient(dx, dy, dx + dw, dy + dh);
  door.addColorStop(0, pal.houseTrim);
  door.addColorStop(1, '#5E3A1A');
  g.fillStyle = door;
  rrPath(g, dx, dy, dw, dh, 9);
  g.fill();
  g.strokeStyle = 'rgba(30,18,8,0.7)';
  g.lineWidth = 2.5;
  g.stroke();
  // 门板凹槽
  for (const [py, ph] of [[dy + 16, 74], [dy + 106, 96]] as const) {
    g.fillStyle = 'rgba(30,18,8,0.28)';
    rrPath(g, dx + 12, py, dw - 24, ph, 5);
    g.fill();
    g.strokeStyle = 'rgba(255,235,200,0.16)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(dx + 14, py + ph - 2);
    g.lineTo(dx + 14, py + 2);
    g.lineTo(dx + dw - 14, py + 2);
    g.stroke();
  }
  // 门把手
  circle(g, dx + dw - 17, dy + 118, 6, '#2E3B1F');
  circle(g, dx + dw - 17, dy + 118, 4.5, '#D2A679');
  circle(g, dx + dw - 18.5, dy + 116.5, 1.8, '#FFF1D4');
  // 门垫
  g.fillStyle = 'rgba(70,45,25,0.5)';
  rrPath(g, dx - 4, dy + dh + 6, dw + 8, 15, 5);
  g.fill();

  // 屋檐（木瓦屋顶，向右略微挑出）
  g.save();
  g.beginPath();
  g.moveTo(0, 38);
  g.lineTo(edge + 20, 54);
  g.lineTo(edge + 8, 98);
  g.lineTo(0, 98);
  g.closePath();
  g.fillStyle = pal.roof;
  g.fill();
  g.save();
  g.clip();
  // 瓦片横纹与错缝
  g.strokeStyle = pal.roofDark;
  g.lineWidth = 2;
  for (let y = 50; y < 100; y += 12) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(edge + 24, y + 2);
    g.stroke();
  }
  g.lineWidth = 1.5;
  for (let j = 0; j < 4; j++) {
    const y = 50 + j * 12;
    for (let x = (j % 2) * 16; x < edge + 20; x += 32) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 5, y + 12);
      g.stroke();
    }
  }
  // 顶部受光
  const rl = g.createLinearGradient(0, 38, 0, 62);
  rl.addColorStop(0, 'rgba(255,236,200,0.34)');
  rl.addColorStop(1, 'rgba(255,236,200,0)');
  g.fillStyle = rl;
  g.fillRect(0, 36, edge + 24, 28);
  // 右端压暗
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.beginPath();
  g.moveTo(edge - 10, 40);
  g.lineTo(edge + 22, 52);
  g.lineTo(edge + 10, 100);
  g.lineTo(edge - 10, 100);
  g.closePath();
  g.fill();
  g.restore();
  g.strokeStyle = ink;
  g.lineWidth = 3;
  g.stroke();
  g.restore();
  // 屋檐下阴影
  g.fillStyle = 'rgba(20,14,8,0.28)';
  g.fillRect(0, 98, edge - 10, 7);
  g.fillStyle = 'rgba(20,14,8,0.16)';
  g.fillRect(0, 105, edge - 10, 8);

  // 墙基与草坪相接的竖向小阴影
  const baseShadow = g.createLinearGradient(edge - 11, 0, edge + 2, 0);
  baseShadow.addColorStop(0, 'rgba(0,0,0,0)');
  baseShadow.addColorStop(1, 'rgba(0,0,0,0.32)');
  g.fillStyle = baseShadow;
  g.fillRect(edge - 11, 98, 13, LOGICAL_H - 98);
}

/** 房屋投在草坪上的梯形阴影 */
function paintHouseShadow(g: CanvasRenderingContext2D, boardBottom: number): void {
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.beginPath();
  g.moveTo(BOARD_X, BOARD_Y);
  g.lineTo(BOARD_X + 58, BOARD_Y + 12);
  g.lineTo(BOARD_X + 58, boardBottom - 10);
  g.lineTo(BOARD_X, boardBottom);
  g.closePath();
  g.fill();
  const fade = g.createLinearGradient(BOARD_X + 30, 0, BOARD_X + 76, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0.10)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade;
  g.fillRect(BOARD_X + 30, BOARD_Y, 46, boardBottom - BOARD_Y);
}

// ---------------------------------------------------------------------------
// 右侧出怪口树篱
// ---------------------------------------------------------------------------

function paintHedge(g: CanvasRenderingContext2D, pal: ScenePalette, boardBottom: number): void {
  const x0 = 1136;
  const yTop = 66;
  const yBot = boardBottom + 12;
  // 主体
  g.fillStyle = pal.hedgeDark;
  g.fillRect(x0, yTop, LOGICAL_W - x0 + 4, yBot - yTop);

  // 顶部与左侧鼓起的叶团
  for (let i = 0; i < 8; i++) {
    const cx = x0 + 8 + i * 21;
    const cy = yTop + 4 + rnd(i * 3.1) * 8;
    circle(g, cx, cy, 22 + rnd(i * 1.7) * 6, i % 2 ? pal.hedge : pal.hedgeDark);
  }
  for (let j = 0; j < 26; j++) {
    const cy = yTop + 18 + j * 23;
    const cx = x0 + 12 + Math.sin(j * 1.9) * 8;
    const r = 19 + rnd(j * 2.3) * 8;
    circle(g, cx, cy, r, j % 2 ? pal.hedge : pal.hedgeDark);
    if (j % 3 === 0) {
      g.fillStyle = pal.hedgeLight;
      g.globalAlpha = 0.5;
      g.beginPath();
      g.arc(cx - r * 0.15, cy - r * 0.1, r * 0.62, Math.PI * 1.02, Math.PI * 1.62);
      g.lineWidth = 3;
      g.strokeStyle = pal.hedgeLight;
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  // 树篱内部深色出怪口
  const cx = 1212, cy = 372, rx = 50, ry = 214;
  g.fillStyle = 'rgba(0,0,0,0.40)';
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(0,0,0,0.38)';
  g.beginPath();
  g.ellipse(cx + 4, cy + 4, rx - 14, ry - 22, 0, 0, TAU);
  g.fill();
  // 洞口边缘叶团
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * TAU;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    circle(g, px, py, 12 + rnd(k * 2.9) * 6, k % 2 ? pal.hedge : pal.hedgeDark);
    if (k % 4 === 0) circle(g, px - 3, py - 4, 5, pal.hedgeLight);
  }
  // 底部草丛
  for (let i = 0; i < 9; i++) {
    tuft(g, 1148 + i * 15, yBot + 2, 14 + rnd(i * 2.1) * 5, pal.hedgeLight, pal.hedgeDark);
  }
  // 右侧树篱整体压暗
  const shade = g.createLinearGradient(x0, 0, LOGICAL_W, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = shade;
  g.fillRect(x0, yTop, LOGICAL_W - x0, yBot - yTop);
}

// ---------------------------------------------------------------------------
// 草坪条纹 / 水面 / 屋顶瓦片
// ---------------------------------------------------------------------------

function paintLawn(g: CanvasRenderingContext2D, pal: ScenePalette, rows: number, cellH: number, boardBottom: number): void {
  for (let r = 0; r < rows; r++) {
    const y0 = BOARD_Y + r * cellH;
    const isWater = !!pal.water && r >= 2 && r <= 3;
    if (isWater && pal.water) {
      const wg = g.createLinearGradient(0, y0, 0, y0 + cellH);
      const base = r % 2 === 0 ? pal.water[1] : pal.water[0];
      wg.addColorStop(0, base);
      wg.addColorStop(1, pal.water[0]);
      g.fillStyle = wg;
      g.fillRect(BOARD_X - 10, y0, LOGICAL_W - BOARD_X + 10, cellH);
      // 水波纹与高光
      g.strokeStyle = pal.waterLight ?? 'rgba(255,255,255,0.3)';
      g.globalAlpha = 0.35;
      g.lineWidth = 2;
      for (let k = 0; k < 2; k++) {
        const wy = y0 + 20 + k * 38;
        g.beginPath();
        for (let x = BOARD_X + 6; x <= LOGICAL_W; x += 22) {
          const yy = wy + Math.sin(x * 0.05 + r * 1.7 + k * 2) * 3.2;
          if (x === BOARD_X + 6) g.moveTo(x, yy);
          else g.lineTo(x, yy);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
      // 水面上沿亮带
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(BOARD_X - 10, y0, LOGICAL_W - BOARD_X + 10, 5);
      continue;
    }
    if (pal.roofTiles) {
      // 屋顶瓦片行
      g.fillStyle = r % 2 === 0 ? pal.lawnA : pal.lawnB;
      g.fillRect(BOARD_X - 10, y0, LOGICAL_W - BOARD_X + 10, cellH);
      continue;
    }
    const baseA = r % 2 === 0 ? pal.lawnA : pal.lawnB;
    const rowGrad = g.createLinearGradient(0, y0, 0, y0 + cellH);
    rowGrad.addColorStop(0, shadeHex(baseA, 0.06));
    rowGrad.addColorStop(0.5, baseA);
    rowGrad.addColorStop(1, shadeHex(baseA, -0.05));
    g.fillStyle = rowGrad;
    g.fillRect(BOARD_X - 10, y0, LOGICAL_W - BOARD_X + 10, cellH);
    // 草叶小簇（低对比，避免杂色）
    for (let i = 0; i < 34; i++) {
      const gx = BOARD_X + 6 + rnd(r * 97 + i * 3.7) * (LOGICAL_W - BOARD_X - 12);
      const gy = y0 + 12 + rnd(r * 53 + i * 7.1) * (cellH - 24);
      const light = i % 2 === 0;
      g.strokeStyle = light ? 'rgba(255,255,255,0.085)' : 'rgba(30,60,20,0.10)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(gx - 2.5, gy);
      g.lineTo(gx - 4, gy - 5);
      g.moveTo(gx, gy);
      g.lineTo(gx, gy - 6.5);
      g.moveTo(gx + 2.5, gy);
      g.lineTo(gx + 4, gy - 5);
      g.stroke();
    }
  }

  // 顶部草坪边缘：一条窄草边
  g.fillStyle = pal.lawnEdge;
  g.fillRect(BOARD_X - 10, BOARD_Y - 5, LOGICAL_W - BOARD_X + 10, 6);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(BOARD_X - 10, BOARD_Y, LOGICAL_W - BOARD_X + 10, 2);

  // 棋盘区内极淡的列提示（不画网格线）
  for (let c = 1; c < COLS; c++) {
    const x = BOARD_X + c * CELL_W;
    g.fillStyle = 'rgba(255,255,255,0.045)';
    g.fillRect(x, BOARD_Y, 1.5, boardBottom - BOARD_Y);
    g.fillStyle = 'rgba(0,0,0,0.035)';
    g.fillRect(x + 1.5, BOARD_Y, 1, boardBottom - BOARD_Y);
  }
  // 棋盘底部与右侧与延伸草坪的过渡：极淡的边
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(BOARD_X, boardBottom - 2, COLS * CELL_W, 2);
}

function shadeHex(hex: string, t: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const k = t > 0 ? 255 : 0;
  const a = Math.abs(t);
  r = Math.round(r + (k - r) * a);
  g = Math.round(g + (k - g) * a);
  b = Math.round(b + (k - b) * a);
  return `rgb(${r},${g},${b})`;
}

function paintPoolCoping(g: CanvasRenderingContext2D, pal: ScenePalette, cellH: number): void {
  const y0 = BOARD_Y + 2 * cellH;
  const y1 = BOARD_Y + 4 * cellH;
  const edge = pal.waterEdge ?? '#D9CFB4';
  const xL = BOARD_X - 9;
  const xR = LOGICAL_W;
  // 上下池沿石条
  for (const [y, h] of [[y0 - 10, 11], [y1, 11]] as const) {
    g.fillStyle = edge;
    g.fillRect(xL, y, xR - xL, h);
    g.fillStyle = 'rgba(255,255,255,0.30)';
    g.fillRect(xL, y, xR - xL, 2);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(xL, y + h - 2, xR - xL, 2);
    g.strokeStyle = 'rgba(90,75,50,0.25)';
    g.lineWidth = 1.5;
    for (let x = xL + 40; x < xR; x += 58) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y + h);
      g.stroke();
    }
  }
  // 左侧池沿
  g.fillStyle = edge;
  g.fillRect(xL, y0 - 10, 11, y1 - y0 + 21);
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(xL, y0 - 10, 2.5, y1 - y0 + 21);
  g.strokeStyle = 'rgba(46,59,31,0.55)';
  g.lineWidth = 2;
  g.strokeRect(xL + 1, y0 - 9, 9, y1 - y0 + 19);

  // 水面内侧阴影
  const topSh = g.createLinearGradient(0, y0, 0, y0 + 14);
  topSh.addColorStop(0, 'rgba(0,0,0,0.16)');
  topSh.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = topSh;
  g.fillRect(xL + 11, y0, xR - xL - 11, 14);
  const botSh = g.createLinearGradient(0, y1 - 14, 0, y1);
  botSh.addColorStop(0, 'rgba(0,0,0,0)');
  botSh.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = botSh;
  g.fillRect(xL + 11, y1 - 14, xR - xL - 11, 14);
}

function paintRoofTiles(g: CanvasRenderingContext2D, pal: ScenePalette, rows: number, cellH: number): void {
  const xL = BOARD_X - 10;
  const xR = LOGICAL_W;
  // 屋脊
  g.fillStyle = pal.roofDark;
  g.fillRect(0, BOARD_Y - 16, LOGICAL_W, 18);
  g.fillStyle = pal.roof;
  g.fillRect(0, BOARD_Y - 16, LOGICAL_W, 5);
  g.fillStyle = 'rgba(255,230,190,0.22)';
  g.fillRect(0, BOARD_Y - 16, LOGICAL_W, 2);
  // 瓦片：每行两排错缝，底部半圆弧
  const tw = CELL_W * 0.5;
  for (let r = 0; r < rows; r++) {
    const y0 = BOARD_Y + r * cellH;
    g.fillStyle = r % 2 === 0 ? pal.lawnA : pal.lawnB;
    g.fillRect(xL, y0, xR - xL, cellH);
    g.save();
    g.beginPath();
    g.rect(xL, y0, xR - xL, cellH);
    g.clip();
    for (let k = 0; k < 2; k++) {
      const yy = y0 + k * (cellH / 2);
      const th = cellH / 2;
      for (let x = xL - tw + ((r + k) % 2) * (tw / 2); x < xR + tw; x += tw) {
        // 瓦片底色明暗交替
        const idx = Math.round((x - xL) / tw);
        g.fillStyle = idx % 2 === 0 ? 'rgba(255,235,200,0.07)' : 'rgba(0,0,0,0.07)';
        g.fillRect(x, yy, tw, th);
        // 竖向瓦缝
        g.strokeStyle = 'rgba(46,25,14,0.30)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x, yy);
        g.lineTo(x, yy + th - 3);
        g.stroke();
        // 底部半圆弧
        g.beginPath();
        g.arc(x + tw / 2, yy + th - 3, tw / 2 - 1, Math.PI * 0.08, Math.PI * 0.92);
        g.strokeStyle = 'rgba(46,25,14,0.34)';
        g.lineWidth = 2.2;
        g.stroke();
        // 弧内高光
        g.beginPath();
        g.arc(x + tw / 2, yy + th - 4.5, tw / 2 - 5, Math.PI * 0.2, Math.PI * 0.8);
        g.strokeStyle = 'rgba(255,220,180,0.16)';
        g.lineWidth = 2;
        g.stroke();
      }
      // 每排上沿亮线
      g.fillStyle = 'rgba(255,225,185,0.10)';
      g.fillRect(xL, yy, xR - xL, 2);
    }
    g.restore();
  }
  // 顶部屋脊下的投影
  const ridgeSh = g.createLinearGradient(0, BOARD_Y + 2, 0, BOARD_Y + 26);
  ridgeSh.addColorStop(0, 'rgba(0,0,0,0.25)');
  ridgeSh.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ridgeSh;
  g.fillRect(xL, BOARD_Y + 2, xR - xL, 26);
}

// ---------------------------------------------------------------------------
// 暗角与前景
// ---------------------------------------------------------------------------

function paintVignette(g: CanvasRenderingContext2D, pal: ScenePalette): void {
  const a1 = Math.min(0.9, pal.vignette * 0.5);
  const a2 = Math.min(1, pal.vignette + 0.04);
  g.save();
  g.translate(LOGICAL_W / 2, LOGICAL_H / 2 - 4);
  g.scale(1, 0.66);
  const vg = g.createRadialGradient(0, 0, 300, 0, 0, 770);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.52, 'rgba(0,0,0,0)');
  vg.addColorStop(0.78, `rgba(0,0,0,${a1.toFixed(3)})`);
  vg.addColorStop(1, `rgba(0,0,0,${a2.toFixed(3)})`);
  g.fillStyle = vg;
  g.fillRect(-1200, -1200, 2400, 2400);
  g.restore();
}

function paintForeground(g: CanvasRenderingContext2D, pal: ScenePalette): void {
  const top = 660;
  // 草地与前景的软阴影过渡
  const sh = g.createLinearGradient(0, top - 18, 0, top + 6);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = sh;
  g.fillRect(0, top - 18, LOGICAL_W, 24);

  // 泥土带
  const dg = g.createLinearGradient(0, top, 0, LOGICAL_H);
  dg.addColorStop(0, pal.dirt);
  dg.addColorStop(0.55, pal.dirtDark);
  dg.addColorStop(1, shadeHex(pal.dirtDark, -0.18));
  g.fillStyle = dg;
  g.fillRect(0, top + 10, LOGICAL_W, LOGICAL_H - top - 10);

  // 泥土颗粒与碎石
  for (let i = 0; i < 70; i++) {
    const x = rnd(i * 3.9) * LOGICAL_W;
    const y = top + 22 + rnd(i * 6.3) * (LOGICAL_H - top - 26);
    g.fillStyle = i % 3 === 0 ? 'rgba(255,238,206,0.22)' : i % 3 === 1 ? 'rgba(60,40,20,0.18)' : 'rgba(255,238,206,0.10)';
    g.beginPath();
    g.ellipse(x, y, 1.6 + rnd(i * 1.3) * 2.6, 1 + rnd(i * 2.7) * 1.6, 0, 0, TAU);
    g.fill();
  }
  for (let i = 0; i < 10; i++) {
    const x = 30 + rnd(i * 11.3) * (LOGICAL_W - 60);
    const y = top + 26 + rnd(i * 5.7) * (LOGICAL_H - top - 34);
    const rx = 4 + rnd(i) * 5;
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath();
    g.ellipse(x + 1.5, y + 2, rx, rx * 0.62, 0, 0, TAU);
    g.fill();
    g.fillStyle = pal.dirtLight;
    g.beginPath();
    g.ellipse(x, y, rx, rx * 0.6, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.30)';
    g.beginPath();
    g.ellipse(x - rx * 0.25, y - rx * 0.2, rx * 0.45, rx * 0.25, 0, 0, TAU);
    g.fill();
  }

  // 草边（波浪形，压在泥土上沿）
  const edgeY = (x: number) => top + 2 + Math.sin(x * 0.043) * 2.4 + Math.sin(x * 0.017 + 1.3) * 2;
  g.beginPath();
  g.moveTo(0, top + 22);
  for (let x = 0; x <= LOGICAL_W; x += 12) g.lineTo(x, edgeY(x));
  g.lineTo(LOGICAL_W, top + 22);
  g.closePath();
  g.fillStyle = pal.lawnEdge;
  g.fill();
  // 草边上沿亮色
  g.beginPath();
  for (let x = 0; x <= LOGICAL_W; x += 12) {
    if (x === 0) g.moveTo(x, edgeY(x) + 1.5);
    else g.lineTo(x, edgeY(x) + 1.5);
  }
  g.strokeStyle = pal.lawnB;
  g.globalAlpha = 0.75;
  g.lineWidth = 3;
  g.stroke();
  g.globalAlpha = 1;
  // 草边下沿深色
  g.beginPath();
  for (let x = 0; x <= LOGICAL_W; x += 12) {
    if (x === 0) g.moveTo(x, edgeY(x) + 11);
    else g.lineTo(x, edgeY(x) + 11);
  }
  g.strokeStyle = 'rgba(20,35,12,0.42)';
  g.lineWidth = 3;
  g.stroke();
  // 草丛
  for (let i = 0; i < 26; i++) {
    const x = 16 + i * 49 + rnd(i * 4.7) * 18;
    const y = edgeY(x) + 6;
    tuft(g, x, y, 12 + rnd(i * 2.2) * 7, pal.lawnB, pal.lawnEdge);
  }
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

export function buildBackgroundImage(scene: SceneType, _level: LevelDef): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = LOGICAL_W;
  c.height = LOGICAL_H;
  const g = c.getContext('2d');
  if (!g) return c;
  const pal = SCENE_PALETTES[scene];
  const rows = sceneRows(scene);
  const cellH = rows === 6 ? 90 : 108;
  const boardBottom = BOARD_Y + rows * cellH;

  // 1. 天空 / 远景
  paintSky(g, pal);
  // 2. 左侧房屋
  paintHouse(g, pal);
  // 3. 草坪条纹（含水路/瓦片底层）
  paintLawn(g, pal, rows, cellH, boardBottom);
  if (pal.water) paintPoolCoping(g, pal, cellH);
  if (pal.roofTiles) paintRoofTiles(g, pal, rows, cellH);
  // 房屋投影到草坪
  paintHouseShadow(g, boardBottom);
  // 4. 右侧出怪口树篱
  paintHedge(g, pal, boardBottom);
  // 5. 暗角
  paintVignette(g, pal);
  // 夜晚 / 迷雾整体色调
  if (pal.tint) {
    g.fillStyle = pal.tint;
    g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  }
  // 6. 底部前景（草边 + 泥土）
  paintForeground(g, pal);
  // 画面最底部的轻微压暗
  const bottom = g.createLinearGradient(0, LOGICAL_H - 26, 0, LOGICAL_H);
  bottom.addColorStop(0, 'rgba(0,0,0,0)');
  bottom.addColorStop(1, 'rgba(0,0,0,0.30)');
  g.fillStyle = bottom;
  g.fillRect(0, LOGICAL_H - 26, LOGICAL_W, 26);
  return c;
}
