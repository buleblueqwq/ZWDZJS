/**
 * 统一色板：背景、角色、特效与 HUD 只从这里取色。
 * 设计原则：低饱和暖色 + 粗描边（#2E3B1F）+ 左上高光 / 右下暗部，光源统一左上 45°。
 */
import type { SceneType } from '../engine/types';

export const PAL = {
  // 草坪
  lawnLight: '#8BC34A',
  lawnDark: '#6FA83A',
  lawnEdge: '#5B8A2E',
  lawnDeep: '#3F6B24',
  // 泥土 / 小路
  dirt: '#C8A96E',
  dirtDark: '#A9854E',
  dirtLight: '#DCC08F',
  // 木质 UI
  woodLight: '#D2A679',
  woodMid: '#B98A5A',
  woodDark: '#8B5A2B',
  woodDeep: '#5E3A1A',
  paper: '#F5E6C8',
  paperDark: '#E6D2A8',
  // 描边与文字
  ink: '#2E3B1F',
  inkSoft: '#4A4A32',
  // 僵尸
  zombieSkin: '#9CB88A',
  zombieSkinDark: '#7E9C6E',
  zombieSkinDeep: '#5E7A50',
  zombieSuit: '#6B6B6B',
  zombieSuitDark: '#4E5052',
  // 阳光 / 天空 / 树篱
  sun: '#FFD54F',
  sunDeep: '#F2A82A',
  sunPale: '#FFF3C2',
  sky: '#9FB7C9',
  skyPale: '#D7E4EC',
  hedge: '#4F7A3A',
  hedgeDark: '#3B5E2B',
  hedgeLight: '#6B9A4C',
  // 阴影 / 暗角
  shadow: 'rgba(0,0,0,0.25)',
  vignette: 'rgba(0,0,0,0.20)',
  // 常见点缀色（低饱和）
  red: '#D84315',
  redDark: '#A8320F',
  orange: '#E67E22',
  orangeDark: '#B85A12',
  yellow: '#FFC53D',
  cream: '#FFF4DC',
  brown: '#7B4A2B',
  brownDark: '#4E2D18',
  metal: '#B0BEC5',
  metalDark: '#78909C',
  steel: '#9E9E9E',
  steelDark: '#6E757A',
  white: '#F5F5F5',
  water: '#4F9FC4',
  waterDark: '#3B7F9E',
  waterLight: '#8FCBE4',
  purple: '#7E5A9E',
  purpleDark: '#553A70',
  pink: '#E58BA5',
} as const;

export interface ScenePalette {
  skyTop: string;
  skyBottom: string;
  lawnA: string;
  lawnB: string;
  lawnEdge: string;
  dirt: string;
  dirtDark: string;
  dirtLight: string;
  house: string;
  houseShade: string;
  houseTrim: string;
  roof: string;
  roofDark: string;
  window: string;
  windowShade: string;
  windowLit: string;
  hedge: string;
  hedgeDark: string;
  hedgeLight: string;
  night: boolean;
  fog: boolean;
  roofTiles: boolean;
  water?: [string, string];
  waterLight?: string;
  waterEdge?: string;
  /** 夜晚/迷雾的整体色调叠加 */
  tint?: string;
  vignette: number;
  /** 顶部 HUD 背板（木质）颜色 */
  woodLight: string;
  woodDark: string;
}

/** 各场景调色：日间为基准，夜晚/迷雾/泳池/屋顶做降饱和与偏色处理 */
export const SCENE_PALETTES: Record<SceneType, ScenePalette> = {
  day: {
    skyTop: '#9FB7C9', skyBottom: '#DDE9EF',
    lawnA: '#8BC34A', lawnB: '#6FA83A', lawnEdge: '#5B8A2E',
    dirt: '#C8A96E', dirtDark: '#A9854E', dirtLight: '#DCC08F',
    house: '#D8BE90', houseShade: '#B99A6A', houseTrim: '#8B5A2B',
    roof: '#A9553A', roofDark: '#7E3E2A',
    window: '#9FB7C9', windowShade: '#7E9AB0', windowLit: '#FFD54F',
    hedge: '#4F7A3A', hedgeDark: '#3B5E2B', hedgeLight: '#6B9A4C',
    night: false, fog: false, roofTiles: false,
    vignette: 0.20, woodLight: '#D2A679', woodDark: '#8B5A2B',
  },
  night: {
    skyTop: '#18233C', skyBottom: '#33465F',
    lawnA: '#5E7F58', lawnB: '#50704E', lawnEdge: '#3F5B3F',
    dirt: '#9A845E', dirtDark: '#7C6A4A', dirtLight: '#AE9870',
    house: '#A99C84', houseShade: '#837868', houseTrim: '#6B4A2E',
    roof: '#6E4038', roofDark: '#4E2C28',
    window: '#FFD54F', windowShade: '#E0A83A', windowLit: '#FFE082',
    hedge: '#3E5E36', hedgeDark: '#2C4528', hedgeLight: '#57794A',
    night: true, fog: false, roofTiles: false,
    tint: 'rgba(18, 30, 68, 0.26)',
    vignette: 0.26, woodLight: '#A8875E', woodDark: '#6B4622',
  },
  pool: {
    skyTop: '#93B4CB', skyBottom: '#E2EEF4',
    lawnA: '#8BC34A', lawnB: '#6FA83A', lawnEdge: '#5B8A2E',
    dirt: '#C8A96E', dirtDark: '#A9854E', dirtLight: '#DCC08F',
    house: '#D8BE90', houseShade: '#B99A6A', houseTrim: '#8B5A2B',
    roof: '#A9553A', roofDark: '#7E3E2A',
    window: '#9FB7C9', windowShade: '#7E9AB0', windowLit: '#FFD54F',
    hedge: '#4F7A3A', hedgeDark: '#3B5E2B', hedgeLight: '#6B9A4C',
    night: false, fog: false, roofTiles: false,
    water: ['#4F9FC4', '#3F89AC'], waterLight: '#8FCBE4', waterEdge: '#D9CFB4',
    vignette: 0.20, woodLight: '#D2A679', woodDark: '#8B5A2B',
  },
  fog: {
    skyTop: '#28383F', skyBottom: '#4A6168',
    lawnA: '#5D7D64', lawnB: '#506F59', lawnEdge: '#3F5949',
    dirt: '#8F7E62', dirtDark: '#73654E', dirtLight: '#A59474',
    house: '#9A9C90', houseShade: '#74786F', houseTrim: '#5E4A34',
    roof: '#5E4A44', roofDark: '#3E302E',
    window: '#FFD54F', windowShade: '#D8A840', windowLit: '#FFE082',
    hedge: '#3B5644', hedgeDark: '#2A4034', hedgeLight: '#53745C',
    night: true, fog: true, roofTiles: false,
    tint: 'rgba(36, 56, 58, 0.24)',
    vignette: 0.28, woodLight: '#9C8464', woodDark: '#644428',
  },
  roof: {
    skyTop: '#D08A62', skyBottom: '#F5D3A0',
    lawnA: '#B5653F', lawnB: '#A25534', lawnEdge: '#7A3F26',
    dirt: '#B98A5A', dirtDark: '#986A40', dirtLight: '#D2A679',
    house: '#D8BE90', houseShade: '#B99A6A', houseTrim: '#8B5A2B',
    roof: '#C9744A', roofDark: '#9A4E2E',
    window: '#9FB7C9', windowShade: '#7E9AB0', windowLit: '#FFD54F',
    hedge: '#6B7A3E', hedgeDark: '#4E5A2C', hedgeLight: '#8A9A52',
    night: false, fog: false, roofTiles: true,
    vignette: 0.22, woodLight: '#D2A679', woodDark: '#8B5A2B',
  },
};

/** 十六进制颜色与白色/黑色混合，用于生成同色系的亮部与暗部 */
export function mixHex(hex: string, other: string, t: number): string {
  const a = parseHex(hex);
  const b = parseHex(other);
  if (!a || !b) return hex;
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
export function lighten(hex: string, t: number): string { return mixHex(hex, '#ffffff', t); }
export function darken(hex: string, t: number): string { return mixHex(hex, '#000000', t); }

function parseHex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
