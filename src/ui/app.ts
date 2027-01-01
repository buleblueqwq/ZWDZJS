/**
 * 应用层：界面状态机、输入（键鼠 / 触屏）、主循环、存档与音频接线。
 * 核心原则：
 *  - 逻辑固定步长 1/60s，单帧 Delta 上限 0.1s，渲染使用插值 alpha；
 *  - 暂停 / 结算 / 选卡 / 失焦 / 标签页隐藏时冻结逻辑；
 *  - 所有战斗都在同一个 GameEngine 中运行，战斗之外的界面只读写存档。
 */
import { GameEngine, makeEndlessLevel, makeIZombieLevel, makeVaseLevel } from '../engine/engine';
import {
  BOARD_X, BOARD_Y, CELL_W, COLS, type EndlessWaveState, type GameEvent, type GameMode, type LevelDef, type PlantEntity,
  type Quality, type SceneType, type SunEntity, type VasebreakerDef, type IZombieDef,
} from '../engine/types';
import { PLANTS, PLANT_BY_ID } from '../data/plants';
import { ZOMBIE_BY_ID } from '../data/zombies';
import {
  IZOMBIE_BY_ID, IZOMBIES, LEVELS, LEVEL_BY_ID, MINIGAME_BY_ID, MINIGAMES, TOTAL_LEVELS, VASEBREAKER_BY_ID, VASEBREAKERS,
  WORLD_NAMES,
} from '../data/levels';
import { ENDLESS } from '../data/endless';
import {
  SAVE_VERSION, defaultSave, exportSave, importSave, loadSave, persistSave, type SaveData,
} from '../core/save';
import { AudioManager, type SfxName, type MusicTheme } from '../audio/audio';
import { L, getLang, pickLang, setLang } from './i18n';
import { Renderer, type FrameState, type Particle } from '../render/renderer';
import { getPlantSprite, getZombieSprite, prepareAssets } from '../render/assets';
import { PLANT_SPRITE_H, PLANT_SPRITE_W, ZOMBIE_SPRITE_H, ZOMBIE_SPRITE_W } from '../render/sprites';
import { esc, qs, qsa } from './dom';
import type { PlacementFailReason } from '../engine/types';

const STEP = 1 / 60;
const MAX_FRAME = 0.1;

type Screen = 'loading' | 'menu' | 'levels' | 'minigames' | 'puzzles' | 'deck' | 'settings' | 'help' | 'battle';

interface BattleConfig {
  mode: GameMode;
  level: LevelDef;
  deck: string[];
  seed?: number;
  endless?: EndlessWaveState;
  vase?: VasebreakerDef;
  izombie?: IZombieDef;
  back: string;
  titleZh: string;
  titleEn: string;
  /** 冒险关卡 id / 迷你游戏 id / 解谜 id，用于结算写档 */
  refId: string;
}

interface CardRef {
  root: HTMLButtonElement;
  mask: HTMLElement;
  cost: HTMLElement;
  badge: HTMLElement;
  cdText: HTMLElement;
  keyEl: HTMLElement;
}

interface Battle {
  cfg: BattleConfig;
  engine: GameEngine;
  renderer: Renderer;
  acc: number;
  lastTs: number;
  speed: 1 | 2;
  selected: string | null;
  shovel: boolean;
  aimUid: number | null;
  hover: { row: number; col: number } | null;
  particles: Particle[];
  shake: number;
  paused: boolean;
  modal: 'none' | 'pause' | 'result';
  raf: number;
  ended: boolean;
  cards: Map<string, CardRef>;
  hud: {
    sunVal: HTMLElement;
    sunBox: HTMLElement;
    waveInfo: HTMLElement;
    waveBar: HTMLElement;
    speedBtn: HTMLButtonElement;
    shovelBtn: HTMLButtonElement;
    pauseBtn: HTMLButtonElement;
    hintBar: HTMLElement;
    hintText: HTMLElement;
    toast: HTMLElement;
    modalRoot: HTMLElement;
    sr: HTMLElement;
    cardsEl: HTMLElement;
  };
  fpsFrames: number;
  fpsTime: number;
  lowFps: number;
  lastSun: number;
  lastWaveStr: string;
  lastWaveBarKey: string;
  lastHint: string;
  lastSpeed: number;
  cardOrder: string[];
}

/** 内联 SVG 标志：向日葵（不依赖 emoji 字体） */
function logoSvg(cls = ''): string {
  let petals = '';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 360;
    petals += `<ellipse cx="50" cy="17" rx="8.5" ry="16" fill="${i % 2 ? '#ffd84a' : '#f6c62f'}" stroke="#b98a14" stroke-width="2" transform="rotate(${a} 50 50)"/>`;
  }
  return `<svg class="logo-svg ${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <g>${petals}</g>
    <circle cx="50" cy="50" r="24" fill="#8a5a2a" stroke="#5a3616" stroke-width="3"/>
    <circle cx="42" cy="45" r="5" fill="#fff8e0"/><circle cx="43" cy="46" r="2.6" fill="#3a2410"/>
    <circle cx="58" cy="45" r="5" fill="#fff8e0"/><circle cx="59" cy="46" r="2.6" fill="#3a2410"/>
    <path d="M40 57 Q50 67 60 57" fill="none" stroke="#3a2410" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="40" cy="38" rx="7" ry="4" fill="rgba(255,255,255,0.22)"/>
  </svg>`;
}

/** 内联 SVG 阳光图标 */
function sunSvg(): string {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rays += `<line x1="${16 + Math.cos(a) * 10}" y1="${16 + Math.sin(a) * 10}" x2="${16 + Math.cos(a) * 14.5}" y2="${16 + Math.sin(a) * 14.5}" stroke="#ffd84a" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  return `<svg class="sun-svg" viewBox="0 0 32 32" aria-hidden="true" focusable="false">${rays}<circle cx="16" cy="16" r="8" fill="#ffd84a" stroke="#c8861a" stroke-width="2"/><circle cx="13.5" cy="13.5" r="2.6" fill="#fff6c8"/></svg>`;
}

/** 内联 SVG 铲子图标：斜 45°，金属头 + 木柄 + 深色描边 */
function shovelSvg(): string {
  return `<svg class="shovel-svg" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <g transform="rotate(45 16 16)" stroke="#2E3B1F" stroke-width="1.6" stroke-linejoin="round">
      <rect x="13.6" y="2.4" width="4.8" height="4" rx="1.6" fill="#8B5A2B"/>
      <rect x="14.6" y="5.6" width="2.8" height="12.8" rx="1.2" fill="#D2A679"/>
      <path d="M10.4 17.6H21.6L20 26.4Q19.4 29.2 16 29.6Q12.6 29.2 12 26.4Z" fill="#B0BEC5"/>
      <path d="M12.4 19.2V25.6" fill="none" stroke="#E8F0F2" stroke-width="1.2" stroke-linecap="round"/>
    </g>
  </svg>`;
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function randomSeed(): number {
  return ((Date.now() & 0x7fffffff) ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

export class App {
  private root: HTMLElement;
  private save: SaveData;
  private audio = new AudioManager();
  private renderer: Renderer | null = null;
  private screen: Screen = 'loading';
  private battle: Battle | null = null;
  private uiTime = 0;
  private toastTimer = 0;
  private frameObs: ResizeObserver | null = null;
  private deckCode = '';
  private deckSel: string[] = [];
  private deckBack = '#/';
  private clearArmUntil = 0;
  private loadingBusy = false;
  private importMsg = '';

  constructor(root: HTMLElement) {
    this.root = root;
    this.save = loadSave();
    setLang(this.save.lang);
    this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);

    this.root.addEventListener('click', (ev) => this.onRootClick(ev));
    // 首次任意手势解锁音频（浏览器自动播放策略）
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener('keydown', (ev) => this.onKeyDown(ev));
    window.addEventListener('hashchange', () => this.onRoute());
    window.addEventListener('blur', () => this.onBlur());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.onBlur();
    });
    // 刷新/关闭/跳转前关闭 AudioContext（避免 Firefox 在导航时对未结束音频节点报 InvalidStateError）
    window.addEventListener('pagehide', () => this.audio.shutdown());
  }

  // -------------------------------------------------------------------------
  // 启动与加载
  // -------------------------------------------------------------------------

  start(): void {
    void this.runLoading();
  }

  private async runLoading(): Promise<void> {
    if (this.loadingBusy) return;
    this.loadingBusy = true;
    this.screen = 'loading';
    this.showLoading(0, 0, 1, '');
    try {
      const res = await prepareAssets((p) => {
        if (this.screen === 'loading') this.showLoading(p.done, p.total, 0.02 + 0.96 * (p.done / Math.max(1, p.total)), '');
      });
      this.loadingBusy = false;
      const note = res.failed > 0 ? L(`有 ${res.failed} 个精灵使用占位图形`, `${res.failed} sprites fell back to placeholders`) : '';
      if (note) this.showLoading(res.done, res.total, 1, note);
      await new Promise<void>((r) => setTimeout(r, note ? 350 : 60));
      if (this.screen === 'loading') this.onRoute(true);
    } catch (err) {
      this.loadingBusy = false;
      this.showLoading(0, 1, 0, L('资源准备失败，请点击重试。', 'Failed to prepare assets. Please retry.'));
    }
  }

  private showLoading(done: number, total: number, ratio: number, msg: string): void {
    const pct = Math.round(clamp(ratio, 0, 1) * 100);
    const failed = !!msg && ratio < 1;
    this.root.innerHTML = `
      <div class="screen loading">
        <div class="panel load-panel">
          ${logoSvg('big')}
          <h1 class="game-title">${esc(L('庭院守卫战', 'Garden Defense'))}</h1>
          <p class="tagline">${esc(L('植物大战僵尸风格 · 原创同人非商业网页游戏', 'A Plants-vs-Zombies-style fan game · original assets · non-commercial'))}</p>
          <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(L('加载进度', 'Loading progress'))}">
            <div class="bar-fill" style="width:${pct}%"></div>
          </div>
          <p class="load-text">${esc(msg || L(`正在绘制精灵与场景… ${done}/${total}`, `Painting sprites & scenes… ${done}/${total}`))}</p>
          <button class="btn primary" type="button" data-act="retry-load" ${failed ? '' : 'hidden'}>${esc(L('重试', 'Retry'))}</button>
        </div>
      </div>`;
  }

  // -------------------------------------------------------------------------
  // 路由
  // -------------------------------------------------------------------------

  private currentPath(): string {
    const h = location.hash || '';
    if (!h || h === '#') return '/';
    return h.startsWith('#') ? h.slice(1) : h;
  }

  private navigate(hash: string): void {
    if (location.hash === hash) {
      this.onRoute();
      return;
    }
    location.hash = hash;
  }

  private replace(hash: string): void {
    try {
      history.replaceState(null, '', hash);
    } catch {
      location.hash = hash;
    }
    // replaceState 不会触发 hashchange；首次加载仍在 loading 屏时需跳过守卫，否则会停在加载界面
    this.onRoute(this.screen === 'loading');
  }

  private onRoute(skipBattleGuard = false): void {
    const path = this.currentPath();
    if (this.screen === 'loading' && !skipBattleGuard) return;
    if (path === '/play') {
      // 战斗界面由 startBattle 直接构建；刷新后没有战斗上下文则回到主菜单
      if (!this.battle) this.replace('#/');
      return;
    }
    if (this.battle) this.disposeBattle();
    if (path === '/' || path === '') this.showMenu();
    else if (path === '/adventure') this.showLevels();
    else if (path === '/minigames') this.showMinigames();
    else if (path === '/puzzles') this.showPuzzles();
    else if (path === '/settings') this.showSettings();
    else if (path === '/help') this.showHelp();
    else if (path.startsWith('/deck/')) this.showDeck(path.slice('/deck/'.length));
    else this.replace('#/');
  }

  private setScreen(screen: Screen, html: string): void {
    this.frameObs?.disconnect();
    this.frameObs = null;
    this.screen = screen;
    this.root.innerHTML = html;
    this.paintIcons(this.root);
    this.updateMusic();
    window.scrollTo(0, 0);
  }

  private updateMusic(): void {
    let theme: MusicTheme = null;
    if (this.battle && this.screen === 'battle') {
      const scene = this.battle.engine.level.scene;
      theme = this.battle.engine.mode === 'endless' ? 'endless' : scene === 'night' || scene === 'fog' ? 'night' : scene === 'roof' ? 'roof' : 'day';
    } else if (this.screen !== 'loading') {
      theme = 'menu';
    }
    this.audio.setMusic(theme);
  }

  // -------------------------------------------------------------------------
  // 图标绘制（卡牌 / 选卡界面）
  // -------------------------------------------------------------------------

  private paintIcons(root: ParentNode): void {
    qsa<HTMLCanvasElement>(root, 'canvas[data-plant]').forEach((c) => this.paintIcon(c, 'plant', c.dataset.plant ?? ''));
    qsa<HTMLCanvasElement>(root, 'canvas[data-zombie]').forEach((c) => this.paintIcon(c, 'zombie', c.dataset.zombie ?? ''));
  }

  private paintIcon(canvas: HTMLCanvasElement, kind: 'plant' | 'zombie', type: string): void {
    const g = canvas.getContext('2d');
    if (!g) return;
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    const sprite = kind === 'plant' ? getPlantSprite(type) : getZombieSprite(type);
    const def = kind === 'plant' ? PLANT_BY_ID[type] : ZOMBIE_BY_ID[type];
    if (sprite) {
      const sw = sprite.width;
      const sh = sprite.height;
      const scale = Math.min((W * 0.92) / sw, (H * 0.94) / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      if (kind === 'plant') {
        g.drawImage(sprite, (W - dw) / 2, H - dh - H * 0.03, dw, dh);
      } else {
        // 僵尸精灵身体中心在 34/72 处，头部靠上；底部对齐
        g.drawImage(sprite, W / 2 - dw * (34 / 72), H - dh - H * 0.02, dw, dh);
      }
    } else {
      g.fillStyle = def?.tint ?? (kind === 'plant' ? '#5cae43' : '#7f9a76');
      g.beginPath();
      g.arc(W / 2, H / 2, W * 0.36, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.font = 'bold 44px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText((type[0] || '?').toUpperCase(), W / 2, H / 2);
    }
  }

  // -------------------------------------------------------------------------
  // 菜单 / 选关 / 列表 / 设置 / 帮助
  // -------------------------------------------------------------------------

  private langBtn(): string {
    return `<button class="btn ghost small" type="button" data-act="toggle-lang">${getLang() === 'zh' ? 'English' : '简体中文'}</button>`;
  }

  private showMenu(): void {
    const cleared = this.save.adventure.cleared.length;
    const unlocked = this.save.adventure.unlocked;
    const run = this.save.endless.run;
    const best = this.save.endless.bestWave;
    const html = `
      <div class="screen menu">
        <div class="panel menu-panel">
          <div class="logo">
            ${logoSvg('big')}
            <h1 class="game-title">${esc(L('庭院守卫战', 'Garden Defense'))}</h1>
            <p class="tagline">${esc(L('植物大战僵尸风格 · 原创同人非商业网页游戏', 'A Plants-vs-Zombies-style fan game · original assets · non-commercial'))}</p>
          </div>
          <div class="menu-btns">
            <button class="btn primary big" type="button" data-nav="#/adventure">
              <b>${esc(L('冒险模式', 'Adventure'))}</b>
              <span>${esc(L(`已解锁第 ${unlocked} / ${TOTAL_LEVELS} 关 · 已通关 ${cleared} 关`, `Unlocked level ${unlocked} / ${TOTAL_LEVELS} · ${cleared} cleared`))}</span>
            </button>
            ${run
              ? `<button class="btn primary big" type="button" data-act="endless-continue">
                  <b>${esc(L(`继续无尽 · 第 ${run.wave} 波`, `Continue Endless · Wave ${run.wave}`))}</b>
                  <span>${esc(L(`历史最高 ${best} 波 · 种子 ${run.seed}`, `Best ${best} waves · seed ${run.seed}`))}</span>
                </button>
                <button class="btn ghost" type="button" data-nav="#/deck/e">${esc(L('重新开始无尽（重选卡组）', 'Start a new Endless run (pick deck)'))}</button>`
              : `<button class="btn primary big" type="button" data-nav="#/deck/e">
                  <b>${esc(L('生存无尽', 'Survival Endless'))}</b>
                  <span>${esc(best > 0 ? L(`历史最高 ${best} 波`, `Best ${best} waves`) : L('6 行泳池 · 波次无限递增', '6-lane pool · endless escalating waves'))}</span>
                </button>`}
            <div class="menu-row">
              <button class="btn secondary big" type="button" data-nav="#/minigames">
                <b>${esc(L('迷你游戏', 'Mini-games'))}</b>
                <span>${esc(L(`${MINIGAMES.filter((m) => this.save.minigames[m.id]).length} / ${MINIGAMES.length} 已通关`, `${MINIGAMES.filter((m) => this.save.minigames[m.id]).length} / ${MINIGAMES.length} cleared`))}</span>
              </button>
              <button class="btn secondary big" type="button" data-nav="#/puzzles">
                <b>${esc(L('解谜模式', 'Puzzles'))}</b>
                <span>${esc(L('破罐者 · 我是僵尸', 'Vasebreaker · I, Zombie'))}</span>
              </button>
            </div>
            <div class="menu-row">
              <button class="btn ghost" type="button" data-nav="#/settings">${esc(L('设置与存档', 'Settings & Save'))}</button>
              <button class="btn ghost" type="button" data-nav="#/help">${esc(L('操作说明', 'How to Play'))}</button>
              ${this.langBtn()}
            </div>
          </div>
          <p class="foot">${esc(L(`累计击杀 ${this.save.totalKills} · 通关 ${this.save.totalWins} 次 · 存档 v${SAVE_VERSION}`, `Total kills ${this.save.totalKills} · ${this.save.totalWins} wins · save v${SAVE_VERSION}`))}</p>
        </div>
      </div>`;
    this.setScreen('menu', html);
  }

  private showLevels(): void {
    const worlds = [1, 2, 3, 4, 5];
    let body = '';
    for (const w of worlds) {
      const info = WORLD_NAMES[w];
      const lvls = LEVELS.filter((l) => l.world === w);
      if (!lvls.length) continue;
      body += `<section class="world">
        <h3>${esc(L(info.zh, info.en))}<small>${esc(L(`第 ${lvls[0].id}–${lvls[lvls.length - 1].id} 关`, `Levels ${lvls[0].id}–${lvls[lvls.length - 1].id}`))}</small></h3>
        <div class="lvl-grid">
          ${lvls.map((l) => {
            const locked = l.id > this.save.adventure.unlocked;
            const cleared = this.save.adventure.cleared.includes(l.id);
            return `<button class="lvl ${locked ? 'locked' : ''} ${cleared ? 'cleared' : ''}" type="button" ${locked ? 'disabled aria-disabled="true"' : `data-nav="#/deck/a-${l.id}"`} aria-label="${esc(L(`第 ${l.id} 关 ${l.name}`, `Level ${l.id} ${l.nameEn}`))}${locked ? esc(L(' 未解锁', ' locked')) : ''}">
              <span class="lvl-num">${l.id}</span>
              <span class="lvl-name">${esc(L(l.name, l.nameEn))}</span>
              <span class="lvl-tag">${locked ? esc(L('未解锁', 'Locked')) : cleared ? esc(L('★ 已通关', '★ Cleared')) : esc(L('可挑战', 'Ready'))}</span>
            </button>`;
          }).join('')}
        </div>
      </section>`;
    }
    const html = `
      <div class="screen">
        <div class="panel">
          <header class="sc-head">
            <button class="btn ghost" type="button" data-nav="#/">← ${esc(L('返回', 'Back'))}</button>
            <h2>${esc(L('冒险模式', 'Adventure'))}</h2>
            <span class="sub">${esc(L(`已通关 ${this.save.adventure.cleared.length} / ${TOTAL_LEVELS}`, `${this.save.adventure.cleared.length} / ${TOTAL_LEVELS} cleared`))}</span>
          </header>
          <p class="desc">${esc(L('共 5 个世界 50 关，通关后按顺序解锁下一关。每关开始前可调整卡组；关键僵尸（气球、矿工、冰车、巨人、飞贼等）在可选卡池中都有对应的答案位。', 'Five worlds, 50 levels, unlocked in order. Adjust your deck before each level; every key zombie has an answer in the available card pool.'))}</p>
          ${body}
        </div>
      </div>`;
    this.setScreen('levels', html);
  }

  private showMinigames(): void {
    const html = `
      <div class="screen">
        <div class="panel">
          <header class="sc-head">
            <button class="btn ghost" type="button" data-nav="#/">← ${esc(L('返回', 'Back'))}</button>
            <h2>${esc(L('迷你游戏', 'Mini-games'))}</h2>
          </header>
          <p class="desc">${esc(L('迷你游戏规则配置化：与冒险共用同一套战斗引擎，只是关卡、卡组、场景与波次配置不同。', 'Mini-games are configuration-driven: they share the same battle engine with different levels, decks, scenes, and waves.'))}</p>
          <div class="card-list">
            ${MINIGAMES.map((m) => `
              <article class="info-card">
                <div class="info-head">
                  <h3>${esc(L(m.name, m.nameEn))}</h3>
                  <span class="tag ${this.save.minigames[m.id] ? 'done' : ''}">${this.save.minigames[m.id] ? esc(L('★ 已通关', '★ Cleared')) : esc(L('未通关', 'Not cleared'))}</span>
                </div>
                <p>${esc(L(m.desc, m.descEn))}</p>
                <p class="rule">${esc(L('规则：', 'Rules: '))}${esc(L(m.rule, m.ruleEn))}</p>
                <button class="btn primary" type="button" data-nav="#/deck/m-${esc(m.id)}">${esc(L('查看并开始', 'View & Start'))}</button>
              </article>`).join('')}
          </div>
        </div>
      </div>`;
    this.setScreen('minigames', html);
  }

  private showPuzzles(): void {
    const html = `
      <div class="screen">
        <div class="panel">
          <header class="sc-head">
            <button class="btn ghost" type="button" data-nav="#/">← ${esc(L('返回', 'Back'))}</button>
            <h2>${esc(L('解谜模式', 'Puzzles'))}</h2>
          </header>
          <h3 class="sec-title">${esc(L('破罐者', 'Vasebreaker'))}</h3>
          <div class="card-list">
            ${VASEBREAKERS.map((v) => `
              <article class="info-card">
                <div class="info-head">
                  <h3>${esc(L(v.name, v.nameEn))}</h3>
                  <span class="tag ${this.save.vases[v.id] ? 'done' : ''}">${this.save.vases[v.id] ? esc(L('★ 已通关', '★ Cleared')) : esc(L('未通关', 'Not cleared'))}</span>
                </div>
                <p>${esc(L(v.desc, v.descEn))}</p>
                <p class="rule">${esc(L(`固定陶罐布局与内容 · 固定资源 · 种子 ${v.seed}`, `Fixed vase layout & contents · fixed resources · seed ${v.seed}`))}</p>
                <button class="btn primary" type="button" data-nav="#/deck/v-${esc(v.id)}">${esc(L('查看并开始', 'View & Start'))}</button>
              </article>`).join('')}
          </div>
          <h3 class="sec-title">${esc(L('我是僵尸', 'I, Zombie'))}</h3>
          <div class="card-list">
            ${IZOMBIES.map((z) => `
              <article class="info-card">
                <div class="info-head">
                  <h3>${esc(L(z.name, z.nameEn))}</h3>
                  <span class="tag ${this.save.izombies[z.id] ? 'done' : ''}">${this.save.izombies[z.id] ? esc(L('★ 已通关', '★ Cleared')) : esc(L('未通关', 'Not cleared'))}</span>
                </div>
                <p>${esc(L(z.desc, z.descEn))}</p>
                <p class="rule">${esc(L(`固定植物防线 · 僵尸阳光 ${z.zombieSun} · 脑子 ${z.brains} 个`, `Fixed plant defenses · zombie sun ${z.zombieSun} · ${z.brains} brains`))}</p>
                <button class="btn primary" type="button" data-nav="#/deck/i-${esc(z.id)}">${esc(L('查看并开始', 'View & Start'))}</button>
              </article>`).join('')}
          </div>
        </div>
      </div>`;
    this.setScreen('puzzles', html);
  }

  // -------------------------------------------------------------------------
  // 选卡 / 战前简报
  // -------------------------------------------------------------------------

  private setupDeck(code: string): void {
    if (this.deckCode === code) return;
    this.deckCode = code;
    const sel = this.parseDeckDefaults(code);
    this.deckSel = sel.sel;
    this.deckBack = sel.back;
  }

  private parseDeckDefaults(code: string): { sel: string[]; back: string } {
    if (code.startsWith('a-')) {
      const lv = LEVEL_BY_ID[Number(code.slice(2))];
      if (lv) {
        const avail = lv.cards.filter((c) => !!PLANT_BY_ID[c]);
        const slots = Math.min(lv.slots, avail.length);
        const forced = lv.forced.filter((f) => avail.includes(f));
        const saved = (this.save.adventure.decks[String(lv.id)] ?? []).filter((c) => avail.includes(c));
        const base = saved.length ? saved : lv.recommended.filter((c) => avail.includes(c));
        return { sel: fillDeck(base, forced, avail, slots), back: '#/adventure' };
      }
    }
    if (code === 'e') {
      const avail = ENDLESS.cardPool.filter((c) => !!PLANT_BY_ID[c]);
      const base = (this.save.endless.run?.deck ?? ENDLESS.defaultDeck).filter((c) => avail.includes(c));
      return { sel: fillDeck(base, [], avail, Math.min(ENDLESS.slots, avail.length)), back: '#/' };
    }
    if (code.startsWith('m-')) return { sel: fixedDeck(MINIGAME_BY_ID[code.slice(2)]?.level), back: '#/minigames' };
    if (code.startsWith('v-')) return { sel: [], back: '#/puzzles' };
    if (code.startsWith('i-')) return { sel: [], back: '#/puzzles' };
    return { sel: [], back: '#/' };
  }

  private showDeck(code: string): void {
    this.setupDeck(code);
    const back = this.deckBack;
    const head = (title: string, sub: string) => `
      <header class="sc-head">
        <button class="btn ghost" type="button" data-act="deck-back">← ${esc(L('返回', 'Back'))}</button>
        <h2>${esc(title)}</h2>
        <span class="sub">${esc(sub)}</span>
      </header>`;

    if (code.startsWith('a-')) {
      const lv = LEVEL_BY_ID[Number(code.slice(2))];
      if (!lv) return this.replace(back);
      const avail = lv.cards.filter((c) => !!PLANT_BY_ID[c]);
      const slots = Math.min(lv.slots, avail.length);
      const forced = lv.forced.filter((f) => avail.includes(f));
      const hint = pickLang(lv, 'hint', 'hintEn');
      const intro = lv.introZombies.map((z) => pickLang(ZOMBIE_BY_ID[z] ?? {}, 'name')).filter(Boolean).join('、');
      const html = `
        <div class="screen">
          <div class="panel">
            ${head(L(`第 ${lv.id} 关 · ${lv.name}`, `Level ${lv.id} · ${lv.nameEn}`), sceneName(lv.scene))}
            <p class="desc">${esc(hint || pickLang(lv, 'name', 'nameEn'))}</p>
            <p class="meta">${esc(L(`初始阳光 ${lv.startSun} · 卡槽 ${slots} · 波次 ${lv.waves.length} · 本关僵尸：${intro || '—'}`, `Start sun ${lv.startSun} · ${slots} slots · ${lv.waves.length} waves · Zombies: ${intro || '—'}`))}</p>
            <p class="slots-line">${esc(L('已选', 'Selected'))} <b id="slot-count">${this.deckSel.length}</b> / ${slots}${forced.length ? ` · ${esc(L('必选', 'Required'))}：${esc(forced.map((f) => L(PLANT_BY_ID[f].name, PLANT_BY_ID[f].nameEn)).join('、'))}` : ''}</p>
            <div class="pick-grid">
              ${avail.map((id) => this.pickBtn(id, this.deckSel.includes(id), false, forced.includes(id))).join('')}
            </div>
            <div class="deck-foot">
              <button class="btn ghost" type="button" data-act="deck-default">${esc(L('恢复推荐卡组', 'Reset to recommended'))}</button>
              <button class="btn primary big" type="button" data-act="start-battle" ${this.deckValidFor(code) ? '' : 'disabled'}>${esc(L('开始战斗', 'Start'))}</button>
            </div>
          </div>
        </div>`;
      this.setScreen('deck', html);
      return;
    }

    if (code === 'e') {
      const avail = ENDLESS.cardPool.filter((c) => !!PLANT_BY_ID[c]);
      const slots = Math.min(ENDLESS.slots, avail.length);
      const html = `
        <div class="screen">
          <div class="panel">
            ${head(L('生存无尽 · 选择卡组', 'Survival Endless · Pick Deck'), L('6 行泳池', '6-lane pool'))}
            <p class="desc">${esc(L('无尽模式波次由种子确定并无限递增，每 5 波是大波。推荐核心组合：冰西瓜群减速、玉米加农炮点杀巨人、忧郁菇清漏、南瓜头保护。', 'Endless waves are seed-deterministic and escalate forever; every 5th wave is a huge wave. Core combo: Winter Melons to slow, Cob Cannon for giants, Gloom-shroom for stragglers, Pumpkins for cover.'))}</p>
            <p class="meta">${esc(L(`初始阳光 ${ENDLESS.startSun} · 天降阳光每 ${ENDLESS.skySunInterval} 秒 · 卡槽 ${slots} · 历史最高 ${this.save.endless.bestWave} 波`, `Start sun ${ENDLESS.startSun} · sky sun every ${ENDLESS.skySunInterval}s · ${slots} slots · best ${this.save.endless.bestWave} waves`))}</p>
            <p class="slots-line">${esc(L('已选', 'Selected'))} <b id="slot-count">${this.deckSel.length}</b> / ${slots}</p>
            <div class="pick-grid">
              ${avail.map((id) => this.pickBtn(id, this.deckSel.includes(id), false, false)).join('')}
            </div>
            <div class="deck-foot">
              <button class="btn ghost" type="button" data-act="deck-default">${esc(L('恢复推荐卡组', 'Reset to recommended'))}</button>
              <button class="btn primary big" type="button" data-act="start-battle" ${this.deckValidFor(code) ? '' : 'disabled'}>${esc(L('开始无尽', 'Start Endless'))}</button>
            </div>
          </div>
        </div>`;
      this.setScreen('deck', html);
      return;
    }

    if (code.startsWith('m-')) {
      const m = MINIGAME_BY_ID[code.slice(2)];
      if (!m) return this.replace(back);
      const deck = fixedDeck(m.level);
      const html = `
        <div class="screen">
          <div class="panel">
            ${head(L(m.name, m.nameEn), L('迷你游戏', 'Mini-game'))}
            <p class="desc">${esc(L(m.desc, m.descEn))}</p>
            <p class="rule-big">${esc(L('规则：', 'Rules: '))}${esc(L(m.rule, m.ruleEn))}</p>
            <p class="desc">${esc(pickLang(m.level, 'hint', 'hintEn'))}</p>
            <p class="meta">${esc(L(`固定卡组（${deck.length} 槽，不可更改）`, `Fixed deck (${deck.length} slots, not editable)`))}</p>
            <div class="pick-grid">
              ${deck.map((id) => this.pickBtn(id, true, true, false)).join('')}
            </div>
            <div class="deck-foot">
              <button class="btn primary big" type="button" data-act="start-battle">${esc(L('开始战斗', 'Start'))}</button>
            </div>
          </div>
        </div>`;
      this.setScreen('deck', html);
      return;
    }

    if (code.startsWith('v-')) {
      const v = VASEBREAKER_BY_ID[code.slice(2)];
      if (!v) return this.replace(back);
      const kinds = new Map<string, number>();
      for (const c of v.contents) {
        const def = c.kind === 'plant' ? PLANT_BY_ID[c.type] : ZOMBIE_BY_ID[c.type];
        const nm = def ? pickLang(def, 'name') : c.type;
        const key = `${c.kind === 'plant' ? L('植物', 'Plant') : L('僵尸', 'Zombie')} · ${nm}`;
        kinds.set(key, (kinds.get(key) ?? 0) + 1);
      }
      const html = `
        <div class="screen">
          <div class="panel">
            ${head(L(v.name, v.nameEn), L('破罐者', 'Vasebreaker'))}
            <p class="desc">${esc(L(v.desc, v.descEn))}</p>
            <p class="rule-big">${esc(L('规则：点击陶罐砸开，里面可能是植物（自动种在罐子位置）或僵尸（从右侧入场）。清空全部陶罐并消灭全部僵尸即获胜，僵尸进屋则失败。', 'Tap a vase to smash it: it holds either a plant (auto-planted on that tile) or a zombie (enters from the right). Smash every vase and defeat every zombie to win; a zombie reaching the house loses.'))}</p>
            <p class="meta">${esc(L(`陶罐 ${v.vases.length} 个 · 割草机 ${v.mowers ? '有' : '无'} · 固定种子 ${v.seed}`, `${v.vases.length} vases · mowers ${v.mowers ? 'yes' : 'no'} · fixed seed ${v.seed}`))}</p>
            <div class="chip-list">${Array.from(kinds.entries()).map(([k, n]) => `<span class="chip">${esc(k)} × ${n}</span>`).join('')}</div>
            <div class="deck-foot">
              <button class="btn primary big" type="button" data-act="start-battle">${esc(L('开始挑战', 'Start'))}</button>
            </div>
          </div>
        </div>`;
      this.setScreen('deck', html);
      return;
    }

    if (code.startsWith('i-')) {
      const z = IZOMBIE_BY_ID[code.slice(2)];
      if (!z) return this.replace(back);
      const html = `
        <div class="screen">
          <div class="panel">
            ${head(L(z.name, z.nameEn), L('我是僵尸', 'I, Zombie'))}
            <p class="desc">${esc(L(z.desc, z.descEn))}</p>
            <p class="rule-big">${esc(L('规则：花僵尸阳光把僵尸部署在右侧 3 列，吃光所有行的脑子即获胜。本作中预置植物会正常反击，请留意每行火力。', 'Spend zombie sun to deploy zombies in the rightmost 3 columns and eat every brain to win. Pre-planted plants fight back here, so watch each lane.'))}</p>
            <p class="meta">${esc(L(`僵尸阳光 ${z.zombieSun} · 脑子 ${z.brains} 个 · 固定种子 ${z.seed}`, `Zombie sun ${z.zombieSun} · ${z.brains} brains · fixed seed ${z.seed}`))}</p>
            <div class="chip-list">
              ${z.zombies.map((c) => {
                const def = ZOMBIE_BY_ID[c.type];
                return `<span class="chip">${esc(def ? pickLang(def, 'name') : c.type)} × ${c.count} · ${esc(L('费用', 'cost'))} ${c.cost}</span>`;
              }).join('')}
            </div>
            <div class="deck-foot">
              <button class="btn primary big" type="button" data-act="start-battle">${esc(L('开始挑战', 'Start'))}</button>
            </div>
          </div>
        </div>`;
      this.setScreen('deck', html);
      return;
    }
    this.replace(back);
  }

  private pickBtn(id: string, sel: boolean, readonly: boolean, forced: boolean): string {
    const def = PLANT_BY_ID[id];
    if (!def) return '';
    const name = L(def.name, def.nameEn);
    const desc = L(def.desc, def.descEn);
    return `<button class="pick ${sel ? 'sel' : ''} ${readonly ? 'ro' : ''}" type="button" data-pick="${esc(id)}" aria-pressed="${sel ? 'true' : 'false'}" ${readonly ? 'disabled aria-disabled="true"' : ''} title="${esc(`${name} · ${desc}`)}">
      <canvas class="pico" width="96" height="96" data-plant="${esc(id)}" aria-hidden="true"></canvas>
      <span class="pname">${esc(name)}</span>
      <span class="pcost">☀ ${def.cost}</span>
      <span class="pcheck">${sel ? '✓' : ''}</span>
      ${forced ? `<span class="pforced">${esc(L('必选', 'Req'))}</span>` : ''}
    </button>`;
  }

  private deckValidFor(code: string): boolean {
    if (code.startsWith('a-')) {
      const lv = LEVEL_BY_ID[Number(code.slice(2))];
      if (!lv) return false;
      const avail = lv.cards.filter((c) => !!PLANT_BY_ID[c]);
      const slots = Math.min(lv.slots, avail.length);
      const forced = lv.forced.filter((f) => avail.includes(f));
      return this.deckSel.length === slots && forced.every((f) => this.deckSel.includes(f));
    }
    if (code === 'e') {
      return this.deckSel.length === Math.min(ENDLESS.slots, ENDLESS.cardPool.filter((c) => !!PLANT_BY_ID[c]).length);
    }
    return true;
  }

  private togglePick(id: string): void {
    const code = this.deckCode;
    if (code.startsWith('m-') || code.startsWith('v-') || code.startsWith('i-')) return;
    let forced: string[] = [];
    let slots = ENDLESS.slots;
    let avail: string[] = ENDLESS.cardPool.filter((c) => !!PLANT_BY_ID[c]);
    if (code.startsWith('a-')) {
      const lv = LEVEL_BY_ID[Number(code.slice(2))];
      if (!lv) return;
      avail = lv.cards.filter((c) => !!PLANT_BY_ID[c]);
      slots = Math.min(lv.slots, avail.length);
      forced = lv.forced.filter((f) => avail.includes(f));
    } else if (code === 'e') {
      slots = Math.min(ENDLESS.slots, avail.length);
    } else return;
    this.audio.play('click');
    if (this.deckSel.includes(id)) {
      if (forced.includes(id)) {
        this.flashScreenToast(L('必选卡牌不能移除', 'Required card cannot be removed'));
        return;
      }
      this.deckSel = this.deckSel.filter((c) => c !== id);
    } else if (this.deckSel.length >= slots) {
      this.flashScreenToast(L('卡槽已满，请先取消一张', 'Deck is full — remove a card first'));
      return;
    } else {
      this.deckSel = [...this.deckSel, id];
    }
    this.showDeck(code);
    const el = qs<HTMLButtonElement>(this.root, `[data-pick="${id}"]`);
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
  }

  private flashScreenToast(text: string): void {
    let el = qs<HTMLElement>(this.root, '#screen-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'screen-toast';
      el.className = 'toast show';
      el.setAttribute('role', 'status');
      this.root.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el?.classList.remove('show'), 1600);
  }

  // -------------------------------------------------------------------------
  // 设置与帮助
  // -------------------------------------------------------------------------

  private showSettings(): void {
    const s = this.save;
    const html = `
      <div class="screen">
        <div class="panel narrow">
          <header class="sc-head">
            <button class="btn ghost" type="button" data-nav="#/">← ${esc(L('返回', 'Back'))}</button>
            <h2>${esc(L('设置与存档', 'Settings & Save'))}</h2>
          </header>
          <section class="set-sec">
            <h3>${esc(L('声音', 'Audio'))}</h3>
            <label class="row"><span>${esc(L('静音（全部声音）', 'Mute all sound'))}</span><input type="checkbox" id="set-mute" ${s.audio.muted ? 'checked' : ''}></label>
            <label class="row"><span>${esc(L('音效音量', 'SFX volume'))}</span><input type="range" id="set-sfx" min="0" max="1" step="0.05" value="${s.audio.sfx}" aria-label="${esc(L('音效音量', 'SFX volume'))}"></label>
            <label class="row"><span>${esc(L('音乐音量', 'Music volume'))}</span><input type="range" id="set-music" min="0" max="1" step="0.05" value="${s.audio.music}" aria-label="${esc(L('音乐音量', 'Music volume'))}"></label>
            <p class="note">${esc(L('音频在首次点击或按键后解锁；音效与音乐音量独立调节。', 'Audio unlocks on your first tap or key press; SFX and music volumes are independent.'))}</p>
          </section>
          <section class="set-sec">
            <h3>${esc(L('玩法与画面', 'Gameplay & Display'))}</h3>
            <label class="row"><span>${esc(L('自动收集阳光', 'Auto-collect sun'))}</span><input type="checkbox" id="set-auto" ${s.settings.autoCollect ? 'checked' : ''}></label>
            <label class="row"><span>${esc(L('语言', 'Language'))}</span>
              <select id="set-lang">
                <option value="zh" ${s.lang === 'zh' ? 'selected' : ''}>简体中文</option>
                <option value="en" ${s.lang === 'en' ? 'selected' : ''}>English</option>
              </select>
            </label>
            <label class="row"><span>${esc(L('画质', 'Quality'))}</span>
              <select id="set-q">
                <option value="high" ${s.settings.quality === 'high' ? 'selected' : ''}>${esc(L('高（完整粒子 + 2x 精度）', 'High (full particles + 2x DPR)'))}</option>
                <option value="medium" ${s.settings.quality === 'medium' ? 'selected' : ''}>${esc(L('中（关闭碎屑粒子）', 'Medium (no debris particles)'))}</option>
                <option value="low" ${s.settings.quality === 'low' ? 'selected' : ''}>${esc(L('低（简化阳光 / 帧率优先）', 'Low (simple sun / FPS first)'))}</option>
              </select>
            </label>
            <label class="row"><span>${esc(L('屏幕震动', 'Screen shake'))}</span><input type="checkbox" id="set-shake" ${s.settings.shake ? 'checked' : ''}></label>
            <label class="row"><span>${esc(L('默认速度', 'Default speed'))}</span>
              <select id="set-speed">
                <option value="1" ${s.settings.speed === 1 ? 'selected' : ''}>1×</option>
                <option value="2" ${s.settings.speed === 2 ? 'selected' : ''}>2×</option>
              </select>
            </label>
          </section>
          <section class="set-sec">
            <h3>${esc(L('存档', 'Save data'))}</h3>
            <p class="note">${esc(L(`存档保存在本机 localStorage（键 ${'zwdzjs.save'}，版本 v${SAVE_VERSION}）。可导出备份或粘贴导入；导入会自动校验与迁移。`, `Saved in localStorage (key zwdzjs.save, v${SAVE_VERSION}). Export a backup or paste to import; imports are validated and migrated.`))}</p>
            <textarea id="save-text" class="save-text" rows="4" spellcheck="false" aria-label="${esc(L('存档文本', 'Save text'))}">${esc(exportSave(this.save))}</textarea>
            <div class="btn-row">
              <button class="btn secondary" type="button" data-act="export-copy">${esc(L('复制导出', 'Copy export'))}</button>
              <button class="btn secondary" type="button" data-act="import-save">${esc(L('从文本导入', 'Import from text'))}</button>
              <button class="btn danger" type="button" data-act="clear-save">${esc(L('清空存档…', 'Clear save…'))}</button>
            </div>
            <p class="note" id="save-msg" role="status">${esc(this.importMsg)}</p>
          </section>
        </div>
      </div>`;
    this.setScreen('settings', html);
    const q = <T extends HTMLElement>(id: string) => qs<T>(this.root, id);
    const persist = () => {
      this.save.updatedAt = Date.now();
      persistSave(this.save);
    };
    q<HTMLInputElement>('#set-mute')?.addEventListener('change', (e) => {
      this.save.audio.muted = (e.target as HTMLInputElement).checked;
      this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
      persist();
    });
    q<HTMLInputElement>('#set-sfx')?.addEventListener('input', (e) => {
      this.save.audio.sfx = Number((e.target as HTMLInputElement).value);
      this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
      persist();
    });
    q<HTMLInputElement>('#set-music')?.addEventListener('input', (e) => {
      this.save.audio.music = Number((e.target as HTMLInputElement).value);
      this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
      persist();
    });
    q<HTMLInputElement>('#set-auto')?.addEventListener('change', (e) => {
      this.save.settings.autoCollect = (e.target as HTMLInputElement).checked;
      persist();
    });
    q<HTMLInputElement>('#set-shake')?.addEventListener('change', (e) => {
      this.save.settings.shake = (e.target as HTMLInputElement).checked;
      persist();
    });
    q<HTMLSelectElement>('#set-lang')?.addEventListener('change', (e) => {
      this.save.lang = (e.target as HTMLSelectElement).value === 'en' ? 'en' : 'zh';
      setLang(this.save.lang);
      persist();
      this.showSettings();
    });
    q<HTMLSelectElement>('#set-q')?.addEventListener('change', (e) => {
      this.save.settings.quality = (e.target as HTMLSelectElement).value as Quality;
      persist();
    });
    q<HTMLSelectElement>('#set-speed')?.addEventListener('change', (e) => {
      this.save.settings.speed = (e.target as HTMLSelectElement).value === '2' ? 2 : 1;
      persist();
    });
    q<HTMLTextAreaElement>('#save-text')?.addEventListener('focus', (e) => (e.target as HTMLTextAreaElement).select());
  }

  private showHelp(): void {
    const html = `
      <div class="screen">
        <div class="panel">
          <header class="sc-head">
            <button class="btn ghost" type="button" data-nav="#/">← ${esc(L('返回', 'Back'))}</button>
            <h2>${esc(L('操作说明', 'How to Play'))}</h2>
          </header>
          <section class="help-sec">
            <h3>${esc(L('基本操作', 'Controls'))}</h3>
            <ul>
              <li>${esc(L('鼠标 / 触屏：点击卡牌选中植物，再点击草坪格子种下；也可以直接从卡牌拖到格子上。', 'Mouse / touch: tap a seed card, then tap a lawn tile to plant. You can also drag a card straight onto a tile.'))}</li>
              <li>${esc(L('点击阳光收集（设置中可开启自动收集）。', 'Tap suns to collect them (auto-collect can be enabled in Settings).'))}</li>
              <li>${esc(L('铲子按钮或 S 键：进入铲除模式，点击植物移除（南瓜头外壳优先）。', 'Shovel button or S: enter shovel mode, then tap a plant to remove it (Pumpkin shell first).'))}</li>
              <li>${esc(L('玉米加农炮装填完毕后，点击炮身选择落点（黄色准星圈为爆炸范围；红圈表示过近）。', 'When a Cob Cannon is loaded, tap it to aim (yellow reticle = blast radius; red = too close).'))}</li>
              <li>${esc(L('快捷键：1–9、0 选择对应卡牌；空格 / P 暂停；F 切换 1× / 2× 速度；Esc 取消当前选择或暂停。', 'Hotkeys: 1–9 and 0 pick cards; Space / P pauses; F toggles 1× / 2× speed; Esc cancels the current tool or pauses.'))}</li>
              <li>${esc(L('切换标签页或窗口失焦会自动暂停；横屏体验最佳。', 'Switching tabs or losing window focus pauses automatically; landscape orientation is recommended.'))}</li>
            </ul>
          </section>
          <section class="help-sec">
            <h3>${esc(L('植物五大类', 'Five plant families'))}</h3>
            <ul>
              <li><b>${esc(L('生产', 'Producers'))}</b>：${esc(L('向日葵、双子向日葵、阳光菇（夜间直接工作，白天会睡觉，需咖啡豆唤醒）。', 'Sunflower, Twin Sunflower, Sun-shroom (works at night; sleeps in the day and needs Coffee Bean).'))}</li>
              <li><b>${esc(L('射手', 'Shooters'))}</b>：${esc(L('豌豆、寒冰（减速）、双发、机枪、三线、仙人掌（可打气球）、香蒲（需睡莲，追踪并反气球）。', 'Peashooter, Snow Pea (slow), Repeater, Gatling, Threepeater, Cactus (hits balloons), Cattail (needs Lily Pad, homing + anti-air).'))}</li>
              <li><b>${esc(L('投手', 'Lobbers'))}</b>：${esc(L('卷心菜、玉米（黄油定身）、西瓜、冰西瓜（群体减速）。抛物线可越过障碍，屋顶更稳。', 'Cabbage-pult, Kernel-pult (butter stun), Melon-pult, Winter Melon (area slow). Lobbed shots arc over obstacles and shine on roofs.'))}</li>
              <li><b>${esc(L('防御', 'Defense'))}</b>：${esc(L('坚果、高坚果（挡撑杆与海豚跳）、南瓜头（套在其他植物外）、地刺 / 地刺王（扎车，会被碾压）。', 'Wall-nut, Tall-nut (blocks pole/dolphin jumps), Pumpkin (shell around another plant), Spikeweed / Spikerock (hurts vehicles, crushed by them).'))}</li>
              <li><b>${esc(L('即时与功能', 'Instant & utility'))}</b>：${esc(L('樱桃、辣椒、窝瓜、土豆雷、冰冻生菜、三叶草（吹走气球并驱雾）、大嘴花、磁力菇、咖啡豆、灯笼草（迷雾中照明）、墓碑吞噬者、睡莲、花盆、玉米加农炮。', 'Cherry Bomb, Jalapeno, Squash, Potato Mine, Iceberg Lettuce, Blover (blows balloons, clears fog), Chomper, Magnet-shroom, Coffee Bean, Plantern (lights fog), Grave Buster, Lily Pad, Flower Pot, Cob Cannon.'))}</li>
            </ul>
          </section>
          <section class="help-sec">
            <h3>${esc(L('关键僵尸与应对', 'Key zombies & answers'))}</h3>
            <ul>
              <li>${esc(L('路障 / 铁桶：高血量，用磁力菇吸走金属或集中火力。', 'Cone / Bucket: high HP; Magnet-shroom removes metal or focus fire.'))}</li>
              <li>${esc(L('撑杆 / 海豚：会跳过第一株植物，用高坚果挡住（海豚只在水路）。', 'Pole / Dolphin: vault the first plant; block with Tall-nut (Dolphin is pool-only).'))}</li>
              <li>${esc(L('读报：报纸被打碎后狂暴加速；铁栅门挡直线弹道，但抛物线可越过。', 'Newspaper: goes berserk when the paper breaks; Screen Door blocks straight shots but not lobbed ones.'))}</li>
              <li>${esc(L('气球：飞越植物，用仙人掌、香蒲或三叶草。矿工：从地下绕到后排，用地刺、窝瓜、樱桃或磁力菇。', 'Balloon: flies over plants — use Cactus, Cattail, or Blover. Digger: tunnels behind you — Spikeweed, Squash, Cherry Bomb, or Magnet.'))}</li>
              <li>${esc(L('冰车：碾压植物，地刺 / 地刺王 / 辣椒 / 窝瓜 / 玉米加农炮可解。巨人：砸击并投掷小鬼，需要辣椒、樱桃、玉米加农炮或忧郁菇。', 'Zomboni: crushes plants — Spikeweed, Spikerock, Jalapeno, Squash, Cob Cannon. Gargantuar: smashes and throws an Imp — Jalapeno, Cherry Bomb, Cob Cannon, Gloom-shroom.'))}</li>
              <li>${esc(L('飞贼：从空中偷走植物，忧郁菇、玉米加农炮或即时植物可应对。梯子：给防线搭梯，磁力菇可吸走。', 'Bungee: steals plants from above — Gloom-shroom, Cob Cannon, or instant plants. Ladder: builds ladders on defenses — Magnet removes it.'))}</li>
            </ul>
          </section>
          <section class="help-sec">
            <h3>${esc(L('模式与存档', 'Modes & saving'))}</h3>
            <ul>
              <li>${esc(L('冒险：50 关按世界解锁，通关自动保存进度与卡组。', 'Adventure: 50 levels across five worlds; progress and decks save automatically.'))}</li>
              <li>${esc(L('生存无尽：波次无限递增，每 5 波为大波；自动保存最高波次与当前进度，可在主菜单继续。', 'Endless: waves escalate forever with a huge wave every 5th; best wave and current run are saved for continuing from the menu.'))}</li>
              <li>${esc(L('迷你游戏：固定卡组的规则关卡；解谜：破罐者与我是僵尸各自有固定初始局面、固定资源与独立胜负条件，可随时重开。', 'Mini-games: fixed-deck rule variants. Puzzles: Vasebreaker and I, Zombie each have fixed setups, fixed resources, and separate win conditions, restartable anytime.'))}</li>
              <li>${esc(L('存档支持版本迁移、导出与导入；清空存档需要二次确认。', 'Saves support version migration, export and import; clearing requires a second confirmation.'))}</li>
            </ul>
          </section>
        </div>
      </div>`;
    this.setScreen('help', html);
  }

  // -------------------------------------------------------------------------
  // 点击分发
  // -------------------------------------------------------------------------

  private onRootClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const nav = target.closest('[data-nav]') as HTMLElement | null;
    if (nav && !(nav as HTMLButtonElement).disabled) {
      this.audio.unlock();
      this.audio.play('click');
      this.navigate(nav.dataset.nav ?? '#/');
      return;
    }
    const pick = target.closest('[data-pick]') as HTMLButtonElement | null;
    if (pick && !pick.disabled) {
      this.togglePick(pick.dataset.pick ?? '');
      return;
    }
    const actEl = target.closest('[data-act]') as HTMLElement | null;
    if (actEl) {
      this.audio.unlock();
      this.handleAction(actEl.dataset.act ?? '', actEl, ev);
    }
  }

  private handleAction(act: string, el: HTMLElement, _ev: MouseEvent): void {
    switch (act) {
      case 'retry-load':
        void this.runLoading();
        break;
      case 'toggle-lang': {
        this.save.lang = this.save.lang === 'zh' ? 'en' : 'zh';
        setLang(this.save.lang);
        this.persist();
        const path = this.currentPath();
        this.deckCode = '';
        if (path.startsWith('/deck/')) {
          this.deckSel = this.parseDeckDefaults(path.slice('/deck/'.length)).sel;
          this.deckBack = this.parseDeckDefaults(path.slice('/deck/'.length)).back;
        }
        this.onRoute();
        break;
      }
      case 'deck-back':
        this.audio.play('click');
        this.deckCode = '';
        this.navigate(this.deckBack);
        break;
      case 'deck-default':
        this.audio.play('click');
        this.deckCode = '';
        this.showDeck(this.currentPath().slice('/deck/'.length));
        break;
      case 'start-battle':
        this.startFromDeck();
        break;
      case 'endless-continue':
        this.continueEndless();
        break;
      case 'export-copy': {
        const ta = qs<HTMLTextAreaElement>(this.root, '#save-text');
        const text = exportSave(this.save);
        let ok = false;
        try {
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(text).catch(() => undefined);
            ok = true;
          }
        } catch { ok = false; }
        if (ta) {
          ta.value = text;
          ta.focus();
          ta.select();
          try { ok = document.execCommand('copy') || ok; } catch { /* 忽略 */ }
        }
        this.setSaveMsg(ok ? L('已复制到剪贴板（若浏览器拦截，请手动全选复制文本框）。', 'Copied (if blocked, select and copy the text box manually).') : L('请手动全选复制文本框内容。', 'Please select and copy the text box manually.'));
        break;
      }
      case 'import-save': {
        const ta = qs<HTMLTextAreaElement>(this.root, '#save-text');
        const text = ta?.value ?? '';
        try {
          const data = importSave(text);
          this.save = data;
          setLang(this.save.lang);
          this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
          persistSave(this.save);
          this.importMsg = L('导入成功，存档已更新。', 'Import successful — save updated.');
          this.showSettings();
        } catch (err) {
          const code = err instanceof Error ? err.message : 'INVALID';
          this.importMsg = code === 'INVALID_JSON' ? L('导入失败：不是合法的 JSON 文本，原存档未改动。', 'Import failed: not valid JSON. Your save was not changed.') : L('导入失败：文本不是有效的存档结构，原存档未改动。', 'Import failed: not a valid save structure. Your save was not changed.');
          this.setSaveMsg(this.importMsg);
        }
        break;
      }
      case 'clear-save': {
        const now = Date.now();
        if (now > this.clearArmUntil) {
          this.clearArmUntil = now + 4000;
          el.textContent = L('再次点击确认清空（4 秒内有效）', 'Click again to confirm (valid 4s)');
          el.classList.add('armed');
          this.setSaveMsg(L('清空会删除冒险进度、无尽最高波次、通关记录与设置。', 'Clearing removes adventure progress, endless best, records, and settings.'));
          window.setTimeout(() => {
            if (Date.now() >= this.clearArmUntil) {
              el.textContent = L('清空存档…', 'Clear save…');
              el.classList.remove('armed');
            }
          }, 4100);
          return;
        }
        this.clearArmUntil = 0;
        this.save = defaultSave();
        setLang(this.save.lang);
        this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
        persistSave(this.save);
        this.importMsg = L('存档已清空并恢复默认。', 'Save cleared and reset to defaults.');
        this.showSettings();
        break;
      }
      case 'pause':
        if (this.battle) this.pauseBattle();
        break;
      case 'resume':
        if (this.battle) this.resumeBattle();
        break;
      case 'restart':
        if (this.battle) this.restartBattle();
        break;
      case 'quit':
        if (this.battle) this.quitBattle();
        break;
      case 'next':
        if (this.battle) {
          const id = Number(this.battle.cfg.refId) + 1;
          const back = this.battle.cfg.back;
          this.disposeBattle();
          this.deckCode = '';
          this.navigate(`${back === '#/adventure' ? '#/deck/a-' : '#/deck/a-'}${id}`);
        }
        break;
      case 'retry':
        if (this.battle) this.restartBattle();
        break;
      case 'back':
        if (this.battle) {
          const back = this.battle.cfg.back;
          this.disposeBattle();
          this.navigate(back);
        }
        break;
      case 'home':
        this.disposeBattle();
        this.navigate('#/');
        break;
      case 'endless-new':
        this.disposeBattle();
        this.deckCode = '';
        this.navigate('#/deck/e');
        break;
      case 'pause-mute':
        this.save.audio.muted = !this.save.audio.muted;
        this.audio.configure(this.save.audio.muted, this.save.audio.sfx, this.save.audio.music);
        this.persist();
        if (this.battle) this.openPauseModal();
        break;
      default:
        break;
    }
  }

  private setSaveMsg(text: string): void {
    const el = qs<HTMLElement>(this.root, '#save-msg');
    if (el) el.textContent = text;
  }

  private persist(): void {
    this.save.updatedAt = Date.now();
    const ok = persistSave(this.save);
    if (!ok) this.flashScreenToast(L('无法写入本地存档（可能处于隐私模式或存储已满）', 'Could not write local save (private mode or storage full)'));
  }

  // -------------------------------------------------------------------------
  // 开始战斗
  // -------------------------------------------------------------------------

  private startFromDeck(): void {
    const code = this.deckCode || this.currentPath().slice('/deck/'.length);
    if (!this.deckValidFor(code)) {
      this.audio.play('invalid');
      return;
    }
    this.audio.play('click');
    const autoCollect = this.save.settings.autoCollect;
    if (code.startsWith('a-')) {
      const lv = LEVEL_BY_ID[Number(code.slice(2))];
      if (!lv) return;
      this.save.adventure.decks[String(lv.id)] = [...this.deckSel];
      this.persist();
      this.startBattle({
        mode: 'adventure', level: lv, deck: [...this.deckSel], seed: lv.id * 7919 + 101, back: '#/adventure',
        titleZh: lv.name, titleEn: lv.nameEn, refId: String(lv.id),
      }, autoCollect);
      return;
    }
    if (code === 'e') {
      const seed = randomSeed();
      const deck = [...this.deckSel];
      this.save.endless.run = { seed, wave: ENDLESS.startWave, deck };
      this.persist();
      this.startBattle({
        mode: 'endless', level: makeEndlessLevel(), deck, seed, back: '#/',
        endless: { seed, startWave: ENDLESS.startWave, bestWave: this.save.endless.bestWave },
        titleZh: '生存无尽', titleEn: 'Survival Endless', refId: 'endless',
      }, autoCollect);
      return;
    }
    if (code.startsWith('m-')) {
      const m = MINIGAME_BY_ID[code.slice(2)];
      if (!m) return;
      this.startBattle({
        mode: 'minigame', level: m.level, deck: fixedDeck(m.level), seed: m.level.id * 7919 + 101, back: '#/minigames',
        titleZh: m.name, titleEn: m.nameEn, refId: m.id,
      }, autoCollect);
      return;
    }
    if (code.startsWith('v-')) {
      const v = VASEBREAKER_BY_ID[code.slice(2)];
      if (!v) return;
      this.startBattle({
        mode: 'vasebreaker', level: makeVaseLevel(v), deck: [], seed: v.seed, back: '#/puzzles', vase: v,
        titleZh: v.name, titleEn: v.nameEn, refId: v.id,
      }, true);
      return;
    }
    if (code.startsWith('i-')) {
      const z = IZOMBIE_BY_ID[code.slice(2)];
      if (!z) return;
      this.startBattle({
        mode: 'izombie', level: makeIZombieLevel(z), deck: [], seed: z.seed, back: '#/puzzles', izombie: z,
        titleZh: z.name, titleEn: z.nameEn, refId: z.id,
      }, true);
    }
  }

  private continueEndless(): void {
    const run = this.save.endless.run;
    if (!run) {
      this.navigate('#/deck/e');
      return;
    }
    this.audio.play('click');
    const deck = run.deck.filter((c) => !!PLANT_BY_ID[c]);
    this.startBattle({
      mode: 'endless', level: makeEndlessLevel(), deck, seed: run.seed, back: '#/',
      endless: { seed: run.seed, startWave: Math.max(1, run.wave), bestWave: this.save.endless.bestWave },
      titleZh: '生存无尽', titleEn: 'Survival Endless', refId: 'endless',
    }, this.save.settings.autoCollect);
  }

  private startBattle(cfg: BattleConfig, autoCollect: boolean): void {
    this.disposeBattle();
    this.frameObs?.disconnect();
    this.screen = 'battle';

    const opts: ConstructorParameters<typeof GameEngine>[0] = { mode: cfg.mode, level: cfg.level, deck: cfg.deck, seed: cfg.seed, autoCollect };
    if (cfg.mode === 'endless' && cfg.endless) opts.endless = cfg.endless;
    if (cfg.mode === 'vasebreaker' && cfg.vase) opts.vase = cfg.vase;
    if (cfg.mode === 'izombie' && cfg.izombie) opts.izombie = cfg.izombie;
    const engine = new GameEngine(opts);

    const isPlantMode = cfg.mode === 'adventure' || cfg.mode === 'minigame' || cfg.mode === 'endless';
    const html = `
      <div id="stage">
        <div id="frame">
          <canvas id="game" aria-label="${esc(L('战场', 'Battlefield'))}"></canvas>
          <div id="hud">
            <div id="hud-top">
              <div id="sun-box" class="sun-box" ${cfg.mode === 'vasebreaker' ? 'hidden' : ''} title="${esc(cfg.mode === 'izombie' ? L('僵尸阳光', 'Zombie sun') : L('阳光', 'Sun'))}">
                <span class="sun-ico" aria-hidden="true">${cfg.mode === 'izombie' ? '<span class="zi-ico">尸</span>' : sunSvg()}</span><b id="sun-val">0</b>
              </div>
              <div id="cards" role="toolbar" aria-label="${esc(L('卡槽', 'Seed cards'))}"></div>
              <div id="hud-right">
                <div id="wave-info" class="plaque"></div>
                <button id="btn-speed" class="hbtn" type="button" title="${esc(L('切换速度 (F)', 'Toggle speed (F)'))}">1×</button>
                ${isPlantMode ? `<button id="btn-shovel" class="hbtn icon" type="button" title="${esc(L('铲子 (S)', 'Shovel (S)'))}">${shovelSvg()}<span id="shovel-label">${esc(L('铲子', 'Shovel'))}</span></button>` : ''}
                <button id="btn-pause" class="hbtn" type="button" title="${esc(L('暂停 (空格)', 'Pause (Space)'))}">${esc(L('暂停', 'Pause'))}</button>
              </div>
            </div>
            <div id="wave-bar" class="wave-bar" hidden aria-hidden="true"></div>
            <div id="hint-bar" class="hint-bar" hidden><span id="hint-text"></span></div>
            <div id="toast" class="toast" role="status" aria-live="polite"></div>
            <div id="sr-status" class="sr-only" aria-live="polite"></div>
          </div>
          <div id="modal-root"></div>
          <div class="rotate-hint" aria-hidden="true">
            <div class="rh-ico" aria-hidden="true">↻</div>
            <b>${esc(L('请横屏游玩', 'Rotate to landscape'))}</b>
            <span>${esc(L('横屏可以获得完整的战场视野与更大的按钮', 'Landscape gives you the full battlefield and bigger buttons'))}</span>
          </div>
        </div>
      </div>`;
    this.root.innerHTML = html;

    const frame = qs<HTMLElement>(this.root, '#frame')!;
    const canvas = qs<HTMLCanvasElement>(this.root, '#game')!;
    const renderer = new Renderer(canvas);
    this.renderer = renderer;
    const updateU = () => {
      frame.style.setProperty('--u', `${frame.clientWidth / 1280}px`);
    };
    this.frameObs = new ResizeObserver(updateU);
    this.frameObs.observe(frame);
    updateU();

    const hud = {
      sunVal: qs<HTMLElement>(this.root, '#sun-val')!,
      sunBox: qs<HTMLElement>(this.root, '#sun-box')!,
      waveInfo: qs<HTMLElement>(this.root, '#wave-info')!,
      waveBar: qs<HTMLElement>(this.root, '#wave-bar')!,
      speedBtn: qs<HTMLButtonElement>(this.root, '#btn-speed')!,
      shovelBtn: qs<HTMLButtonElement>(this.root, '#btn-shovel') ?? (null as unknown as HTMLButtonElement),
      pauseBtn: qs<HTMLButtonElement>(this.root, '#btn-pause')!,
      hintBar: qs<HTMLElement>(this.root, '#hint-bar')!,
      hintText: qs<HTMLElement>(this.root, '#hint-text')!,
      toast: qs<HTMLElement>(this.root, '#toast')!,
      modalRoot: qs<HTMLElement>(this.root, '#modal-root')!,
      sr: qs<HTMLElement>(this.root, '#sr-status')!,
      cardsEl: qs<HTMLElement>(this.root, '#cards')!,
    };

    const b: Battle = {
      cfg, engine, renderer, acc: 0, lastTs: 0, speed: this.save.settings.speed === 2 ? 2 : 1,
      selected: null, shovel: false, aimUid: null, hover: null, particles: [], shake: 0,
      paused: false, modal: 'none', raf: 0, ended: false, cards: new Map(), hud,
      fpsFrames: 0, fpsTime: 0, lowFps: 0, lastSun: -1, lastWaveStr: '', lastWaveBarKey: '', lastHint: '', lastSpeed: 0,
      cardOrder: [],
    };
    this.battle = b;
    if (isPlantMode) b.cardOrder = [...engine.deck];
    else if (cfg.mode === 'izombie') b.cardOrder = engine.summonCards.map((c) => c.type);
    if (b.cardOrder.length > 8) hud.cardsEl.classList.add('many');

    // 卡槽
    hud.cardsEl.innerHTML = b.cardOrder.map((id, i) => {
      const isZ = cfg.mode === 'izombie';
      const def = isZ ? ZOMBIE_BY_ID[id] : PLANT_BY_ID[id];
      const name = def ? L(def.name, def.nameEn) : id;
      const cost = isZ ? engine.summonCards[i]?.cost ?? 0 : (def as { cost?: number } | undefined)?.cost ?? 0;
      const key = i === 9 ? '0' : String(i + 1);
      return `<button class="card" type="button" data-card="${esc(id)}" aria-label="${esc(name)}" aria-pressed="false">
        <canvas class="cico" width="96" height="96" ${isZ ? `data-zombie="${esc(id)}"` : `data-plant="${esc(id)}"`} aria-hidden="true"></canvas>
        <span class="ccost">${cost}</span>
        <span class="cmask" aria-hidden="true"></span>
        <span class="ccd" aria-hidden="true"></span>
        <span class="cbadge" aria-hidden="true"></span>
        <kbd class="ckey" aria-hidden="true">${key}</kbd>
      </button>`;
    }).join('');
    this.paintIcons(hud.cardsEl);
    qsa<HTMLButtonElement>(hud.cardsEl, '.card').forEach((el) => {
      const id = el.dataset.card ?? '';
      const ref: CardRef = {
        root: el,
        mask: qs<HTMLElement>(el, '.cmask')!,
        cost: qs<HTMLElement>(el, '.ccost')!,
        badge: qs<HTMLElement>(el, '.cbadge')!,
        cdText: qs<HTMLElement>(el, '.ccd')!,
        keyEl: qs<HTMLElement>(el, '.ckey')!,
      };
      b.cards.set(id, ref);
      el.addEventListener('pointerdown', (ev) => this.onCardPointerDown(ev, id));
      el.addEventListener('click', (ev) => {
        // 键盘触发（detail === 0）时走点击选卡；指针已在 pointerdown/up 中处理
        if (ev.detail === 0) this.trySelectCard(id);
      });
    });

    hud.speedBtn.addEventListener('click', () => this.toggleSpeed());
    hud.shovelBtn?.addEventListener('click', () => this.toggleShovel());
    hud.pauseBtn.addEventListener('click', () => this.pauseBattle());

    canvas.addEventListener('pointerdown', (ev) => this.onCanvasPointerDown(ev));
    canvas.addEventListener('pointermove', (ev) => this.onCanvasPointerMove(ev));
    canvas.addEventListener('pointerleave', () => {
      if (b) b.hover = null;
    });
    canvas.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      b.selected = null;
      b.shovel = false;
      b.aimUid = null;
    });

    // 无尽：进入战斗即记录一次续玩进度（种子 + 起始波次 + 卡组）
    if (cfg.mode === 'endless' && cfg.endless) {
      this.save.endless.run = { seed: cfg.endless.seed, wave: cfg.endless.startWave, deck: [...cfg.deck] };
      this.persist();
    }

    if (location.hash !== '#/play') {
      try {
        history.pushState(null, '', '#/play');
      } catch {
        location.hash = '#/play';
      }
    }
    this.updateMusic();
    this.updateHud(b, true);
    if (cfg.mode === 'endless') {
      this.showBannerHint(b, L(`无尽开始 · 第 ${cfg.endless?.startWave ?? 1} 波`, `Endless begins · wave ${cfg.endless?.startWave ?? 1}`));
    }
    this.audio.play('wave');
    b.lastTs = performance.now() / 1000;
    b.raf = requestAnimationFrame((ts) => this.frame(ts));
  }

  private showBannerHint(b: Battle, text: string): void {
    b.hud.sr.textContent = text;
    this.toast(text, 2200);
  }

  private disposeBattle(): void {
    const b = this.battle;
    if (!b) return;
    cancelAnimationFrame(b.raf);
    this.battle = null;
    this.frameObs?.disconnect();
    this.frameObs = null;
    this.renderer = null;
  }

  // -------------------------------------------------------------------------
  // 主循环
  // -------------------------------------------------------------------------

  private frame(tsMs: number): void {
    const b = this.battle;
    if (!b) return;
    const now = tsMs / 1000;
    let dt = now - b.lastTs;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    // 单帧 Delta 上限：切回标签页 / 卡顿不会让逻辑瞬间推进
    dt = Math.min(dt, MAX_FRAME);
    b.lastTs = now;
    this.uiTime += dt;
    const running = !b.paused && b.modal === 'none' && !b.ended;

    if (running) {
      b.acc += dt * b.speed;
      let steps = 0;
      const maxSteps = 8 * b.speed;
      while (b.acc >= STEP && steps < maxSteps) {
        b.engine.step(STEP);
        b.acc -= STEP;
        steps++;
        this.handleEvents(b);
        if (b.engine.outcome !== 'playing') {
          // 让胜负事件后的最后状态可见，再进入结算
          this.finishBattle(b);
          break;
        }
      }
      if (b.acc > STEP * 6) b.acc = STEP * 6;
      if (b.shake > 0) b.shake = Math.max(0, b.shake - dt);
      this.updateParticles(b, dt);
      this.monitorFps(b, dt);
    } else {
      b.acc = 0;
    }

    const alpha = running ? clamp(b.acc / STEP, 0, 1) : 1;
    const fs: FrameState = {
      engine: b.engine,
      alpha,
      uiTime: this.uiTime,
      hover: b.hover,
      selected: b.selected,
      shovel: b.shovel,
      aimUid: b.aimUid,
      particles: b.particles,
      shake: this.save.settings.shake ? b.shake : 0,
      quality: this.save.settings.quality,
    };
    b.renderer.render(fs);
    this.updateHud(b, false);
    b.raf = requestAnimationFrame((ts) => this.frame(ts));
  }

  private monitorFps(b: Battle, dt: number): void {
    b.fpsFrames++;
    b.fpsTime += dt;
    if (b.fpsTime < 2.5) return;
    const fps = b.fpsFrames / b.fpsTime;
    b.fpsFrames = 0;
    b.fpsTime = 0;
    if (document.hidden) return;
    const q = this.save.settings.quality;
    if (fps < 40 && q !== 'low') {
      b.lowFps++;
      if (b.lowFps >= 2) {
        b.lowFps = 0;
        this.save.settings.quality = q === 'high' ? 'medium' : 'low';
        this.persist();
        this.toast(L('检测到帧率偏低，已自动降低画质（可在设置中调整）', 'Low FPS detected — quality lowered automatically (change in Settings)'));
      }
    } else {
      b.lowFps = 0;
    }
  }

  private updateParticles(b: Battle, dt: number): void {
    if (!b.particles.length) return;
    for (const p of b.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.grav * dt;
    }
    b.particles = b.particles.filter((p) => p.life > 0);
  }

  // -------------------------------------------------------------------------
  // 事件 → 音效 / 粒子 / 震动
  // -------------------------------------------------------------------------

  private sfx(name: SfxName): void {
    this.audio.play(name);
  }

  private handleEvents(b: Battle): void {
    const evs = b.engine.drainEvents();
    for (const ev of evs) this.onEvent(b, ev);
  }

  private onEvent(b: Battle, ev: GameEvent): void {
    const eng = b.engine;
    const q = this.save.settings.quality;
    switch (ev.type) {
      case 'plant':
        this.sfx('plant');
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#8fe07a', 6, 70);
        break;
      case 'shovel':
        this.sfx('shovel');
        break;
      case 'explosion': {
        this.sfx('explosion');
        this.ring(b, ev.x ?? 0, ev.y ?? 0, '#ffd27a', ev.value ?? 120);
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#ff9a3a', q === 'high' ? 20 : 10, 190);
        if (this.save.settings.shake) b.shake = Math.max(b.shake, 0.38);
        break;
      }
      case 'mower':
        this.sfx('mower');
        if (this.save.settings.shake) b.shake = Math.max(b.shake, 0.22);
        break;
      case 'chomp':
        this.sfx('chomp');
        break;
      case 'freeze':
        this.sfx('freeze');
        this.ring(b, ev.x ?? 0, ev.y ?? 0, '#bff0ff', 92);
        break;
      case 'cannonReady':
        this.sfx('cannonReady');
        this.floatText(b, ev.x ?? 0, (ev.y ?? 0) - 44, L('玉米炮就绪', 'Cannon ready'), '#ffe27a');
        break;
      case 'cannonFire':
        this.sfx('cannon');
        break;
      case 'vase':
        this.sfx('vase');
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#c98e6a', 12, 130);
        break;
      case 'summon':
        this.sfx('summon');
        this.ring(b, ev.x ?? 0, ev.y ?? 0, '#c9a0e8', 64);
        break;
      case 'wake':
        this.sfx('wake');
        break;
      case 'win':
        this.sfx('win');
        break;
      case 'lose':
        this.sfx('lose');
        if (this.save.settings.shake) b.shake = Math.max(b.shake, 0.3);
        break;
      case 'wave': {
        const kind = ev.row ?? 0;
        this.sfx(kind === 2 ? 'huge' : 'wave');
        if (kind === 2 && this.save.settings.shake) b.shake = Math.max(b.shake, 0.42);
        const ban = eng.banner;
        if (ban) b.hud.sr.textContent = pickLang(ban, 'zh', 'en');
        if (eng.mode === 'endless') {
          this.save.endless.run = { seed: b.cfg.seed ?? eng.seed, wave: Math.max(1, eng.currentWave), deck: [...b.cfg.deck] };
          this.persist();
        }
        break;
      }
      case 'armorBreak':
        this.sfx('armor');
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#d8dce0', 8, 110);
        break;
      case 'steal':
        this.sfx('steal');
        this.floatText(b, ev.x ?? 0, (ev.y ?? 0) - 24, L('植物被偷！', 'Stolen!'), '#ff9a8a');
        break;
      case 'bungeeDrop':
        this.floatText(b, ev.x ?? 0, (ev.y ?? 0) - 36, '!', '#ff9a8a');
        break;
      case 'gargWindup':
        this.floatText(b, ev.x ?? 0, (ev.y ?? 0) - 96, '!', '#ff6a5a');
        break;
      case 'graveSpawn':
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#8a8a8e', 8, 70);
        break;
      case 'blown':
        this.floatText(b, ev.x ?? 0, (ev.y ?? 0) - 30, L('吹飞！', 'Blown away!'), '#bfe8ff');
        break;
      case 'throwImp':
      case 'throwStart':
        if (this.save.settings.shake) b.shake = Math.max(b.shake, 0.25);
        break;
      case 'jumpBlocked':
        this.burst(b, ev.x ?? 0, ev.y ?? 0, '#c8b08a', 6, 80);
        break;
      case 'hit':
        this.sfx('hit');
        break;
      default:
        break;
    }
  }

  private burst(b: Battle, x: number, y: number, color: string, count: number, speed: number): void {
    const q = this.save.settings.quality;
    if (q === 'low') return;
    if (b.particles.length > 300) return;
    const n = q === 'medium' ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.25 + Math.random() * 0.75);
      const life = 0.4 + Math.random() * 0.4;
      b.particles.push({
        x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 20,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life, max: life, color, size: 3 + Math.random() * 4, grav: 300, kind: 'dot',
      });
    }
  }

  private ring(b: Battle, x: number, y: number, color: string, size: number): void {
    const life = 0.36;
    b.particles.push({ x, y, vx: 0, vy: 0, life, max: life, color, size, grav: 0, kind: 'ring' });
  }

  private floatText(b: Battle, x: number, y: number, text: string, color: string): void {
    if (b.particles.length > 320) return;
    const life = 0.95;
    b.particles.push({ x, y, vx: 0, vy: -38, life, max: life, color, size: 20, grav: 0, kind: 'text', text });
  }

  private toast(text: string, ms = 1700): void {
    const b = this.battle;
    if (!b) {
      this.flashScreenToast(text);
      return;
    }
    const el = b.hud.toast;
    el.textContent = text;
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.battle) this.battle.hud.toast.classList.remove('show');
    }, ms);
  }

  /** 卡牌不可用/种植失败时左右抖动 2px，给出即时反馈 */
  private shakeCard(id: string): void {
    const ref = this.battle?.cards.get(id);
    if (!ref) return;
    const el = ref.root;
    el.classList.remove('nope');
    void el.offsetWidth;
    el.classList.add('nope');
    window.setTimeout(() => el.classList.remove('nope'), 430);
  }

  // -------------------------------------------------------------------------
  // HUD 刷新
  // -------------------------------------------------------------------------

  private updateHud(b: Battle, force: boolean): void {
    const eng = b.engine;
    const hud = b.hud;
    // 阳光
    const sunShown = Math.floor(eng.mode === 'izombie' ? eng.zombieSun : eng.sun);
    if (force || sunShown !== b.lastSun) {
      b.lastSun = sunShown;
      hud.sunVal.textContent = String(sunShown);
    }
    // 卡槽
    for (const [id, ref] of b.cards) {
      let cd = 0;
      let cdMax = 1;
      let afford = false;
      let count = -1;
      let selected = b.selected === id;
      let cost = 0;
      if (eng.mode === 'izombie') {
        const sc = eng.summonCards.find((c) => c.type === id);
        if (!sc) continue;
        cd = sc.cooldownLeft;
        cdMax = Math.max(0.01, sc.cooldown);
        afford = eng.zombieSun + 1e-6 >= sc.cost && sc.count > 0;
        count = sc.count;
        cost = sc.cost;
      } else {
        const def = PLANT_BY_ID[id];
        if (!def) continue;
        cd = eng.getCooldown(id);
        cdMax = Math.max(0.01, def.cooldown);
        afford = eng.sun + 1e-6 >= def.cost;
        cost = def.cost;
      }
      const ready = cd <= 1e-6;
      const usable = ready && afford;
      ref.root.classList.toggle('sel', selected);
      ref.root.classList.toggle('cd', !ready);
      ref.root.classList.toggle('dis', !usable && count !== 0);
      ref.root.classList.toggle('empty', count === 0);
      ref.root.setAttribute('aria-pressed', selected ? 'true' : 'false');
      const ratio = clamp(cd / cdMax, 0, 1);
      // 扇形冷却：conic-gradient 由 --cd 驱动，从 12 点方向顺时针填充遮罩
      ref.mask.style.setProperty('--cd', `${(ratio * 100).toFixed(1)}%`);
      const cdStr = cd > 0.05 ? String(Math.ceil(cd)) : '';
      if (ref.cdText.textContent !== cdStr) ref.cdText.textContent = cdStr;
      const badge = selected ? '✓' : count === 0 ? '×' : !ready ? '' : !afford ? '!' : '';
      if (ref.badge.textContent !== badge) ref.badge.textContent = badge;
      const costStr = count >= 0 ? `${cost}·${count}` : String(cost);
      if (ref.cost.textContent !== costStr) ref.cost.textContent = costStr;
      if (force) ref.root.title = `${id} · ${costStr}`;
    }
    // 波次信息
    let waveStr = '';
    if (eng.mode === 'endless') {
      const cur = Math.max(1, eng.currentWave);
      const best = Math.max(this.save.endless.bestWave, eng.bestWave, cur);
      waveStr = L(`第 ${cur} 波 · 最高 ${best}`, `Wave ${cur} · Best ${best}`);
    } else if (eng.mode === 'vasebreaker') {
      const left = eng.vases.filter((v) => !v.broken).length;
      waveStr = L(`剩余陶罐 ${left} · 僵尸 ${eng.zombies.length}`, `Vases ${left} · Zombies ${eng.zombies.length}`);
    } else if (eng.mode === 'izombie') {
      const left = eng.brains.filter(Boolean).length;
      waveStr = L(`剩余脑子 ${left} · 僵尸阳光`, `Brains ${left} · Zombie sun`);
    } else {
      const wl = eng.waveLabel();
      const cur = clamp(wl.current, 0, wl.total);
      waveStr = L(`第 ${cur} / ${wl.total} 波`, `Wave ${cur} / ${wl.total}`);
    }
    waveStr += ` · ${fmtTime(eng.time)}`;
    if (force || waveStr !== b.lastWaveStr) {
      b.lastWaveStr = waveStr;
      hud.waveInfo.textContent = waveStr;
    }
    // 波次进度条（仅有限波次的关卡：冒险 / 迷你游戏且总波数 ≥ 2）
    const wlBar = eng.mode === 'adventure' || eng.mode === 'minigame' ? eng.waveLabel() : null;
    if (wlBar && wlBar.total >= 2) {
      const total = Math.max(1, wlBar.total);
      const cur = clamp(wlBar.current, 0, total);
      const key = `${total}:${cur}`;
      if (force || key !== b.lastWaveBarKey) {
        b.lastWaveBarKey = key;
        hud.waveBar.hidden = false;
        const p = clamp(cur / total, 0, 1);
        let flags = '';
        for (let i = 1; i <= total; i++) {
          const cls = i < cur ? 'done' : i === cur ? 'cur' : 'rest';
          flags += `<i class="wb-flag ${cls}" style="left:${((i / total) * 100).toFixed(2)}%"></i>`;
        }
        hud.waveBar.innerHTML = `<div class="wb-fill" style="width:calc((100% - var(--u) * 2) * ${p.toFixed(4)})"></div>${flags}`;
      }
    } else if (b.lastWaveBarKey !== 'none') {
      b.lastWaveBarKey = 'none';
      hud.waveBar.hidden = true;
      hud.waveBar.innerHTML = '';
    }
    // 速度按钮
    if (force || b.speed !== b.lastSpeed) {
      b.lastSpeed = b.speed;
      hud.speedBtn.textContent = b.speed === 2 ? '2×' : '1×';
      hud.speedBtn.classList.toggle('on', b.speed === 2);
      hud.speedBtn.setAttribute('aria-pressed', b.speed === 2 ? 'true' : 'false');
    }
    // 铲子按钮
    if (hud.shovelBtn) {
      hud.shovelBtn.classList.toggle('on', b.shovel);
      hud.shovelBtn.setAttribute('aria-pressed', b.shovel ? 'true' : 'false');
      const lbl = qs<HTMLElement>(hud.shovelBtn, '#shovel-label');
      if (lbl) lbl.textContent = b.shovel ? L('铲子 ✓', 'Shovel ✓') : L('铲子', 'Shovel');
    }
    // 提示栏
    let hint = '';
    const step = eng.getTutorialStep();
    if (step) hint = `▶ ${L(step.zh, step.en)}`;
    else hint = pickLang(eng.level, 'hint', 'hintEn');
    if (eng.mode === 'izombie' && !b.selected) hint = L('点击顶部僵尸卡牌，再点击右侧红色区域部署。', 'Pick a zombie card at the top, then tap the red zone on the right to deploy.');
    if (eng.mode === 'izombie' && b.selected) hint = L('点击右侧 3 列中的格子部署僵尸（可拖动）。', 'Tap a tile in the rightmost 3 columns to deploy (drag works too).');
    if (hint !== b.lastHint) {
      b.lastHint = hint;
      hud.hintBar.hidden = !hint;
      hud.hintText.textContent = hint;
    }
  }

  // -------------------------------------------------------------------------
  // 输入
  // -------------------------------------------------------------------------

  private cellFromPoint(x: number, y: number): { row: number; col: number } | null {
    const eng = this.battle?.engine;
    if (!eng) return null;
    if (x < BOARD_X || x >= BOARD_X + COLS * CELL_W) return null;
    if (y < BOARD_Y || y >= BOARD_Y + eng.rows * eng.cellH) return null;
    return { row: Math.floor((y - BOARD_Y) / eng.cellH), col: Math.floor((x - BOARD_X) / CELL_W) };
  }

  private onCanvasPointerMove(ev: PointerEvent): void {
    const b = this.battle;
    if (!b || !this.renderer) return;
    const pt = this.renderer.toLogical(ev.clientX, ev.clientY);
    b.hover = this.cellFromPoint(pt.x, pt.y);
  }

  private onCanvasPointerDown(ev: PointerEvent): void {
    const b = this.battle;
    if (!b || !this.renderer) return;
    ev.preventDefault();
    this.audio.unlock();
    const pt = this.renderer.toLogical(ev.clientX, ev.clientY);
    b.hover = this.cellFromPoint(pt.x, pt.y);
    if (b.modal !== 'none' || b.paused || b.ended) return;
    this.handleBoardTap(pt.x, pt.y, b);
  }

  private handleBoardTap(x: number, y: number, b: Battle): void {
    const eng = b.engine;
    // 1) 阳光（大热区：半径 56 内最近的一颗）
    let best: SunEntity | null = null;
    let bestD = 58;
    for (const s of eng.suns) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best && eng.collectSunAt(best.x, best.y)) {
      this.sfx('collect');
      this.floatText(b, best.x, best.y - 28, `+${best.value}`, '#ffe27a');
      this.ring(b, best.x, best.y, '#ffe27a', 40);
      return;
    }

    const cell = this.cellFromPoint(x, y);

    // 2) 我是僵尸：部署
    if (eng.mode === 'izombie') {
      if (!b.selected) {
        // 未选卡时点击：给出提示
        this.toast(L('先在顶部选择一张僵尸卡牌', 'Pick a zombie card first'));
        return;
      }
      if (!cell) {
        this.toast(L('请点击右侧红色部署区内的格子', 'Tap a tile inside the red deploy zone'));
        return;
      }
      const res = eng.summonZombie(b.selected, cell.row, cell.col);
      if (res.ok) {
        if (this.save.settings.quality === 'low') this.sfx('summon');
        b.selected = null;
      } else {
        if (res.reason !== 'cooldown' && res.reason !== 'sun') this.sfx('invalid');
        this.shakeCard(b.selected);
        this.toast(this.failText(res.reason));
      }
      return;
    }

    // 3) 破罐者：砸罐
    if (eng.mode === 'vasebreaker') {
      if (!cell) return;
      const res = eng.breakVaseAt(cell.row, cell.col);
      if (!res.ok) {
        const v = eng.vases.find((v) => v.row === cell.row && v.col === cell.col);
        if (v?.broken) this.toast(L('这个陶罐已经砸开了', 'That vase is already broken'));
      } else {
        this.handleEvents(b);
      }
      return;
    }

    // 4) 铲子
    if (b.shovel) {
      if (!cell) return;
      const removed = eng.shovelAt(cell.row, cell.col);
      if (removed) {
        b.shovel = false;
        this.handleEvents(b);
      } else {
        this.sfx('invalid');
        this.toast(L('这里没有可以铲掉的植物', 'Nothing to shovel here'));
      }
      return;
    }

    // 5) 玉米加农炮瞄准
    if (b.aimUid != null) {
      if (!cell) {
        b.aimUid = null;
        return;
      }
      const res = eng.fireCorn(b.aimUid, cell.row, cell.col);
      if (res.ok) {
        b.aimUid = null;
      } else {
        this.sfx('invalid');
        this.toast(this.failText(res.reason));
        if (res.reason === 'no-target' || res.reason === 'not-loaded') b.aimUid = null;
      }
      return;
    }

    // 6) 种植
    if (b.selected && PLANT_BY_ID[b.selected]) {
      if (!cell) {
        this.sfx('invalid');
        this.toast(L('请点击草坪格子种植', 'Tap a lawn tile to plant'));
        return;
      }
      const res = eng.plant(b.selected, cell.row, cell.col);
      if (res.ok) {
        b.selected = null;
      } else {
        this.sfx('invalid');
        this.shakeCard(b.selected);
        this.toast(this.failText(res.reason));
      }
      return;
    }

    // 7) 空手点击：已装填的玉米加农炮进入瞄准
    if (cell) {
      const cannon = eng.plants.find((p) => p.row === cell.row && p.col === cell.col && p.type === 'corncannon');
      if (cannon) {
        if (cannon.loaded) {
          b.aimUid = cannon.uid;
          this.sfx('click');
          this.toast(L('点击目标格子发射玉米加农炮（右键 / Esc 取消）', 'Tap a target tile to fire (right-click / Esc to cancel)'));
        } else {
          this.sfx('invalid');
          this.toast(L('玉米加农炮还在装填中', 'Cob Cannon is still reloading'));
        }
      }
    }
  }

  private trySelectCard(id: string): void {
    const b = this.battle;
    if (!b || b.paused || b.modal !== 'none' || b.ended) return;
    const eng = b.engine;
    if (eng.mode === 'izombie') {
      const sc = eng.summonCards.find((c) => c.type === id);
      if (!sc) return;
      if (sc.count <= 0) {
        this.sfx('invalid');
        this.shakeCard(id);
        this.toast(L('这种僵尸已经用完了', 'No more of that zombie'));
        return;
      }
      if (sc.cooldownLeft > 1e-6) {
        this.sfx('invalid');
        this.shakeCard(id);
        this.toast(L('这张卡牌还在冷却', 'That card is still cooling down'));
        return;
      }
      if (eng.zombieSun + 1e-6 < sc.cost) {
        this.sfx('invalid');
        this.shakeCard(id);
        this.toast(L('僵尸阳光不足', 'Not enough zombie sun'));
        return;
      }
      b.selected = b.selected === id ? null : id;
      b.shovel = false;
      b.aimUid = null;
      this.sfx('click');
      return;
    }
    const def = PLANT_BY_ID[id];
    if (!def) return;
    if (eng.getCooldown(id) > 1e-6) {
      this.sfx('invalid');
      this.shakeCard(id);
      this.toast(L('这张卡牌还在冷却', 'That card is still cooling down'));
      return;
    }
    if (eng.sun + 1e-6 < def.cost) {
      this.sfx('invalid');
      this.shakeCard(id);
      this.toast(L('阳光不足', 'Not enough sun'));
      return;
    }
    b.selected = b.selected === id ? null : id;
    b.shovel = false;
    b.aimUid = null;
    this.sfx('click');
  }

  private onCardPointerDown(ev: PointerEvent, id: string): void {
    const b = this.battle;
    if (!b) return;
    if (b.paused || b.modal !== 'none' || b.ended) return;
    if (ev.button !== undefined && ev.button !== 0) return;
    const startX = ev.clientX;
    const startY = ev.clientY;
    let dragging = false;
    const eng = b.engine;
    const pid = ev.pointerId;
    try {
      (ev.currentTarget as HTMLElement).setPointerCapture?.(pid);
    } catch { /* 忽略 */ }

    const canUse = (): boolean => {
      if (eng.mode === 'izombie') {
        const sc = eng.summonCards.find((c) => c.type === id);
        return !!sc && sc.count > 0 && sc.cooldownLeft <= 1e-6 && eng.zombieSun + 1e-6 >= sc.cost;
      }
      const def = PLANT_BY_ID[id];
      return !!def && eng.getCooldown(id) <= 1e-6 && eng.sun + 1e-6 >= def.cost;
    };

    const move = (e: PointerEvent) => {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) > 10) {
        if (!canUse()) return;
        dragging = true;
        b.selected = id;
        b.shovel = false;
        b.aimUid = null;
        this.sfx('click');
      }
      if (dragging && this.renderer) {
        const pt = this.renderer.toLogical(e.clientX, e.clientY);
        b.hover = this.cellFromPoint(pt.x, pt.y);
        // 拖动到卡槽区域外时保留幽灵预览；离开棋盘时 hover 为 null
      }
    };
    const finish = (e: PointerEvent, cancel: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancelFn);
      try {
        (ev.currentTarget as HTMLElement).releasePointerCapture?.(pid);
      } catch { /* 忽略 */ }
      if (!dragging) {
        if (!cancel) this.trySelectCard(id);
        return;
      }
      if (cancel) {
        b.selected = null;
        return;
      }
      const pt = this.renderer ? this.renderer.toLogical(e.clientX, e.clientY) : { x: -1, y: -1 };
      const cell = this.cellFromPoint(pt.x, pt.y);
      if (eng.mode === 'izombie') {
        if (cell) {
          const res = eng.summonZombie(id, cell.row, cell.col);
          if (!res.ok) {
            this.sfx('invalid');
            this.shakeCard(id);
            this.toast(this.failText(res.reason));
          } else if (this.save.settings.quality === 'low') {
            this.sfx('summon');
          }
        }
      } else if (cell) {
        const res = eng.plant(id, cell.row, cell.col);
        if (!res.ok) {
          this.sfx('invalid');
          this.shakeCard(id);
          this.toast(this.failText(res.reason));
        }
      }
      b.selected = null;
      b.hover = cell;
    };
    const up = (e: PointerEvent) => finish(e, false);
    const cancelFn = (e: PointerEvent) => finish(e, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancelFn);
  }

  private toggleSpeed(): void {
    const b = this.battle;
    if (!b) return;
    b.speed = b.speed === 2 ? 1 : 2;
    this.save.settings.speed = b.speed;
    this.persist();
    this.sfx('click');
  }

  private toggleShovel(): void {
    const b = this.battle;
    if (!b) return;
    b.shovel = !b.shovel;
    b.selected = null;
    b.aimUid = null;
    this.sfx('click');
  }

  private onKeyDown(ev: KeyboardEvent): void {
    const t = ev.target as HTMLElement | null;
    const tag = t?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
    const b = this.battle;
    if (b) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (b.modal === 'pause') {
          this.resumeBattle();
        } else if (b.modal === 'result') {
          return;
        } else if (b.selected || b.shovel || b.aimUid != null) {
          b.selected = null;
          b.shovel = false;
          b.aimUid = null;
        } else {
          this.pauseBattle();
        }
        return;
      }
      if (ev.key === ' ' || ev.key === 'p' || ev.key === 'P') {
        if (b.modal === 'result') return;
        ev.preventDefault();
        if (b.paused || b.modal === 'pause') this.resumeBattle();
        else this.pauseBattle();
        return;
      }
      if (b.modal === 'pause') {
        if (ev.key === 'r' || ev.key === 'R') this.restartBattle();
        return;
      }
      if (b.paused || b.modal !== 'none') return;
      if (ev.key === 'f' || ev.key === 'F') {
        ev.preventDefault();
        this.toggleSpeed();
        return;
      }
      if (ev.key === 's' || ev.key === 'S' || ev.key === 'x' || ev.key === 'X') {
        if (b.engine.mode === 'vasebreaker') return;
        ev.preventDefault();
        this.toggleShovel();
        return;
      }
      if (/^[0-9]$/.test(ev.key)) {
        const idx = ev.key === '0' ? 9 : Number(ev.key) - 1;
        const id = b.cardOrder[idx];
        if (id) {
          ev.preventDefault();
          this.trySelectCard(id);
        }
        return;
      }
      return;
    }
    // 非战斗界面：Esc 返回主菜单
    if (ev.key === 'Escape' && this.screen !== 'menu' && this.screen !== 'loading') {
      this.navigate('#/');
    }
  }

  private onBlur(): void {
    const b = this.battle;
    if (!b) return;
    if (b.modal === 'none' && !b.paused && !b.ended) {
      this.pauseBattle(true);
    }
  }

  // -------------------------------------------------------------------------
  // 暂停 / 恢复 / 重开 / 退出 / 结算
  // -------------------------------------------------------------------------

  private pauseBattle(silent = false): void {
    const b = this.battle;
    if (!b || b.ended || b.modal === 'result') return;
    if (b.paused) return;
    b.paused = true;
    b.modal = 'pause';
    b.hover = null;
    this.openPauseModal();
    if (!silent) this.sfx('click');
    b.hud.sr.textContent = L('已暂停', 'Paused');
  }

  private resumeBattle(): void {
    const b = this.battle;
    if (!b || b.modal !== 'pause') return;
    b.paused = false;
    b.modal = 'none';
    b.hud.modalRoot.innerHTML = '';
    b.lastTs = performance.now() / 1000;
    this.sfx('click');
  }

  private restartBattle(): void {
    const b = this.battle;
    if (!b) return;
    const cfg = b.cfg;
    this.startBattle(cfg, b.engine.autoCollect);
  }

  private quitBattle(): void {
    const b = this.battle;
    if (!b) return;
    const cfg = b.cfg;
    // 无尽：把当前波次写回续玩进度（不结算为失败，不算掉最高波次）
    if (cfg.mode === 'endless' && !b.ended) {
      this.save.endless.run = { seed: cfg.seed ?? b.engine.seed, wave: Math.max(1, b.engine.currentWave), deck: [...cfg.deck] };
      this.persist();
    }
    this.disposeBattle();
    this.deckCode = '';
    this.navigate(cfg.back);
  }

  private openPauseModal(): void {
    const b = this.battle;
    if (!b) return;
    const eng = b.engine;
    const title = L(b.cfg.titleZh, b.cfg.titleEn);
    const modeName = eng.mode === 'endless' ? L('生存无尽', 'Endless') : eng.mode === 'minigame' ? L('迷你游戏', 'Mini-game') : eng.mode === 'vasebreaker' ? L('破罐者', 'Vasebreaker') : eng.mode === 'izombie' ? L('我是僵尸', 'I, Zombie') : L('冒险模式', 'Adventure');
    const endlessInfo = eng.mode === 'endless'
      ? `<p class="m-note">${esc(L(`当前第 ${Math.max(1, eng.currentWave)} 波，退出不会丢失已保存的续玩进度。`, `Wave ${Math.max(1, eng.currentWave)}. Quitting keeps your saved run.`))}</p>`
      : '';
    b.hud.modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(L('暂停', 'Paused'))}">
          <h2 class="m-title">${esc(L('暂停', 'Paused'))}</h2>
          <p class="m-sub">${esc(modeName)} · ${esc(title)}</p>
          ${endlessInfo}
          <div class="m-btns">
            <button class="btn primary big" type="button" data-act="resume">${esc(L('继续游戏', 'Resume'))}</button>
            <button class="btn secondary" type="button" data-act="restart">${esc(L('重新开始本局', 'Restart'))}</button>
            <button class="btn secondary" type="button" data-act="pause-mute">${esc(this.save.audio.muted ? L('声音：已静音（点击开启）', 'Sound: OFF (tap to unmute)') : L('声音：开启（点击静音）', 'Sound: ON (tap to mute)'))}</button>
            <button class="btn ghost" type="button" data-act="quit">${esc(eng.mode === 'endless' ? L('退出并保存续玩进度', 'Quit & keep run saved') : L('退出到返回页', 'Quit'))}</button>
          </div>
          <p class="m-note">${esc(L('快捷键：空格 / P 继续，Esc 继续，R 重开。切换到其他标签页会自动暂停。', 'Hotkeys: Space / P resume, Esc resume, R restart. Switching tabs pauses automatically.'))}</p>
        </div>
      </div>`;
    const first = qs<HTMLButtonElement>(b.hud.modalRoot, '[data-act="resume"]');
    first?.focus({ preventScroll: true });
  }

  private failText(reason: PlacementFailReason): string {
    switch (reason) {
      case 'no-card': return L('这张卡牌不在本局卡组中', 'That card is not in this deck');
      case 'cooldown': return L('卡牌还在冷却中', 'Card is still cooling down');
      case 'sun': return L('阳光不足', 'Not enough sun');
      case 'out-of-bounds': return L('超出可种植范围', 'Out of bounds');
      case 'grave': return L('墓碑上不能直接种植（可用墓碑吞噬者）', 'Cannot plant on a grave (use Grave Buster)');
      case 'occupied': return L('这个格子已经被占用', 'That tile is occupied');
      case 'needs-lilypad': return L('水路需要先放睡莲', 'Water tiles need a Lily Pad first');
      case 'needs-flowerpot': return L('屋顶需要先放花盆', 'Roof tiles need a Flower Pot first');
      case 'invalid-cell': return L('这里不能放置', 'Cannot place here');
      case 'not-sleeping': return L('这里没有睡着的蘑菇', 'No sleeping mushroom here');
      case 'not-grave': return L('这里没有墓碑', 'No grave here');
      case 'no-target': return L('没有可用目标', 'No valid target');
      case 'not-loaded': return L('还没有装填完毕', 'Not loaded yet');
      case 'too-close': return L('离玉米加农炮太近了', 'Too close to the Cob Cannon');
      default: return L('无法执行', 'Cannot do that');
    }
  }

  private finishBattle(b: Battle): void {
    if (b.ended) return;
    b.ended = true;
    b.modal = 'result';
    b.paused = false;
    b.hover = null;
    b.selected = null;
    b.shovel = false;
    b.aimUid = null;
    const eng = b.engine;
    const res = eng.getResult();
    const cfg = b.cfg;
    const won = res.outcome === 'won';

    // 写入存档
    let endlessReached = 0;
    if (cfg.mode === 'adventure' && won) {
      const id = Number(cfg.refId);
      if (!this.save.adventure.cleared.includes(id)) this.save.adventure.cleared.push(id);
      this.save.adventure.cleared.sort((a, c) => a - c);
      this.save.adventure.unlocked = Math.max(this.save.adventure.unlocked, Math.min(TOTAL_LEVELS, id + 1));
      this.save.adventure.decks[String(id)] = [...cfg.deck];
    } else if (cfg.mode === 'minigame' && won) {
      this.save.minigames[cfg.refId] = true;
    } else if (cfg.mode === 'vasebreaker' && won) {
      this.save.vases[cfg.refId] = true;
    } else if (cfg.mode === 'izombie' && won) {
      this.save.izombies[cfg.refId] = true;
    } else if (cfg.mode === 'endless') {
      endlessReached = Math.max(1, eng.currentWave, eng.bestWave);
      this.save.endless.bestWave = Math.max(this.save.endless.bestWave, endlessReached);
      delete this.save.endless.run;
    }
    if (won) this.save.totalWins++;
    this.save.totalKills += res.stats.kills;
    if (cfg.mode !== 'endless' || won) {
      // 无尽只在结束时保留 run（已 delete）；此处无需额外处理
    }
    this.persist();

    const reasonText = (): string => {
      if (cfg.mode === 'endless') return L(`无尽结束：到达第 ${endlessReached} 波 · 历史最高 ${this.save.endless.bestWave} 波`, `Endless over: reached wave ${endlessReached} · best ${this.save.endless.bestWave}`);
      if (res.reason === 'waves') return L('所有波次已清空，庭院守住了！', 'All waves cleared — the lawn is safe!');
      if (res.reason === 'vases') return L('全部陶罐已清空，僵尸全部消灭！', 'Every vase smashed and every zombie defeated!');
      if (res.reason === 'brains') return L('所有脑子都被吃掉了！', 'Every brain has been eaten!');
      if (res.reason === 'house') return L('有僵尸闯进了房子……', 'A zombie got into the house…');
      if (res.reason === 'budget') return L('僵尸阳光耗尽，已无法继续部署。', 'Zombie sun is exhausted — no more zombies can be deployed.');
      if (res.reason === 'quit') return L('已退出本局。', 'Run ended.');
      return '';
    };

    const stats = res.stats;
    const statItems: [string, string][] = [
      [L('击杀僵尸', 'Zombies defeated'), String(stats.kills)],
      [L('收集阳光', 'Sun collected'), String(stats.sunCollected)],
      [L('种植次数', 'Plants planted'), String(stats.plantsPlanted)],
      [L('损失植物', 'Plants lost'), String(stats.plantsLost)],
      [L('用时', 'Time'), fmtTime(stats.time)],
    ];
    if (cfg.mode === 'adventure' || cfg.mode === 'minigame') {
      statItems.push([L('完成波次', 'Waves'), `${Math.min(res.wave, res.totalWaves)} / ${res.totalWaves}`]);
    } else if (cfg.mode === 'endless') {
      statItems.push([L('到达波次', 'Wave reached'), String(endlessReached)]);
    } else if (cfg.mode === 'izombie') {
      statItems.push([L('吃掉脑子', 'Brains eaten'), `${eng.brains.filter((x) => !x).length} / ${eng.brains.length}`]);
    }

    const buttons: string[] = [];
    if (cfg.mode === 'adventure') {
      const id = Number(cfg.refId);
      if (won && id < TOTAL_LEVELS && LEVEL_BY_ID[id + 1]) {
        buttons.push(`<button class="btn primary big" type="button" data-act="next">${esc(L('下一关', 'Next level'))}</button>`);
      }
      buttons.push(`<button class="btn ${won ? 'secondary' : 'primary'} big" type="button" data-act="retry">${esc(won ? L('再玩一次', 'Replay') : L('重新挑战', 'Retry'))}</button>`);
      buttons.push(`<button class="btn ghost" type="button" data-act="back">${esc(L('返回选关', 'Level select'))}</button>`);
    } else if (cfg.mode === 'minigame') {
      buttons.push(`<button class="btn primary big" type="button" data-act="retry">${esc(won ? L('再玩一次', 'Replay') : L('重新挑战', 'Retry'))}</button>`);
      buttons.push(`<button class="btn ghost" type="button" data-act="back">${esc(L('返回列表', 'Back to list'))}</button>`);
    } else if (cfg.mode === 'vasebreaker' || cfg.mode === 'izombie') {
      buttons.push(`<button class="btn primary big" type="button" data-act="retry">${esc(won ? L('再玩一次', 'Replay') : L('重新挑战', 'Retry'))}</button>`);
      buttons.push(`<button class="btn ghost" type="button" data-act="back">${esc(L('返回解谜列表', 'Back to puzzles'))}</button>`);
    } else if (cfg.mode === 'endless') {
      buttons.push(`<button class="btn primary big" type="button" data-act="endless-new">${esc(L('再来一局无尽', 'New Endless run'))}</button>`);
      buttons.push(`<button class="btn ghost" type="button" data-act="home">${esc(L('返回主菜单', 'Main menu'))}</button>`);
    }

    const title = cfg.mode === 'endless'
      ? L('无尽结束', 'Endless Over')
      : won ? L('胜利！', 'Victory!') : L('失败', 'Defeat');
    const titleClass = cfg.mode === 'endless' ? 'lose' : won ? 'win' : 'lose';
    const badge = cfg.mode === 'endless' ? '∞' : won ? '✓' : '×';

    b.hud.modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal result" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="res-badge" aria-hidden="true">${badge}</div>
          <h2 class="m-title ${titleClass}">${esc(title)}</h2>
          <p class="m-sub">${esc(L(cfg.titleZh, cfg.titleEn))}</p>
          <p class="res-reason">${esc(reasonText())}</p>
          <div class="stats">
            ${statItems.map(([k, v]) => `<div class="stat"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}
          </div>
          <div class="m-btns">${buttons.join('')}</div>
        </div>
      </div>`;
    b.hud.sr.textContent = `${title}。${reasonText()}`;
    const first = qs<HTMLButtonElement>(b.hud.modalRoot, '.m-btns .btn');
    first?.focus({ preventScroll: true });
  }
}

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------

function fillDeck(base: string[], forced: string[], avail: string[], slots: number): string[] {
  const sel: string[] = [];
  for (const c of base) {
    if (sel.length >= slots) break;
    if (avail.includes(c) && !sel.includes(c)) sel.push(c);
  }
  for (const f of forced) {
    if (sel.includes(f)) continue;
    if (sel.length < slots) sel.push(f);
    else if (slots > 0) sel[slots - 1] = f;
  }
  // 若替换导致其他必选缺失，再补一次
  for (const f of forced) {
    if (!sel.includes(f)) {
      for (let i = sel.length - 1; i >= 0; i--) {
        if (!forced.includes(sel[i])) {
          sel[i] = f;
          break;
        }
      }
    }
  }
  for (const c of avail) {
    if (sel.length >= slots) break;
    if (!sel.includes(c)) sel.push(c);
  }
  return sel.slice(0, slots);
}

function fixedDeck(level: LevelDef | undefined): string[] {
  if (!level) return [];
  const forced = level.forced.filter((c) => !!PLANT_BY_ID[c]);
  if (forced.length) return [...forced];
  const rec = level.recommended.filter((c) => !!PLANT_BY_ID[c]);
  if (rec.length) return [...rec];
  return level.cards.filter((c) => !!PLANT_BY_ID[c]).slice(0, Math.max(0, level.slots));
}

function sceneName(scene: SceneType): string {
  switch (scene) {
    case 'day': return L('白天庭院', 'Day Lawn');
    case 'night': return L('夜幕草坪', 'Night Lawn');
    case 'pool': return L('泳池派对', 'Pool Party');
    case 'fog': return L('迷雾码头', 'Foggy Pier');
    default: return L('屋顶决战', 'Rooftop Finale');
  }
}

// 避免未使用的导入在严格模式下报错（类型仅用于显式标注）
export type { PlantEntity, VasebreakerDef, IZombieDef };
void PLANTS;
void LEVELS;
