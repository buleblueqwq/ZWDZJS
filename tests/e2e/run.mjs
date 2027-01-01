#!/usr/bin/env node
/**
 * 端到端验收脚本（Playwright）：
 *   - 把 dist 以 GitHub Pages 项目站点形式挂载在 /ZWDZJS/ 子路径下
 *   - 在 Chromium / Firefox / WebKit 桌面视口与移动视口（触屏）跑完整流程
 *   - 检查控制台/页面错误、资源 404、子路径、刷新恢复、存档迁移、四类模式可玩
 *   - 生成 docs/e2e-report.md 与 docs/screenshots/*.png
 *
 * 用法：node tests/e2e/run.mjs [--no-build] [--browsers=chromium,firefox,webkit]
 */
import { chromium, firefox, webkit, devices } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'dist');
const DOCS = path.join(ROOT, 'docs');
const SHOTS = path.join(DOCS, 'screenshots');
const PREFIX = '/ZWDZJS';
const args = process.argv.slice(2);
const noBuild = args.includes('--no-build');
const browserArg = args.find((a) => a.startsWith('--browsers='));
const wantedBrowsers = browserArg ? browserArg.split('=')[1].split(',').map((s) => s.trim()) : ['chromium', 'firefox', 'webkit'];

const CHROMIUM_EXE = '/root/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

// ---------------------------------------------------------------------------
// 构建检查
// ---------------------------------------------------------------------------
function newestMtime(target) {
  const st = fs.statSync(target);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    max = Math.max(max, newestMtime(path.join(target, entry.name)));
  }
  return max;
}
function ensureBuild() {
  const idx = path.join(DIST, 'index.html');
  const stale = !fs.existsSync(idx) || newestMtime(path.join(ROOT, 'src')) > fs.statSync(idx).mtimeMs
    || fs.statSync(path.join(ROOT, 'index.html')).mtimeMs > fs.statSync(idx).mtimeMs;
  if (!noBuild && stale) {
    console.log('构建 dist …');
    execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  }
  if (!fs.existsSync(idx)) throw new Error('dist/index.html 不存在，请先运行 npm run build');
}

// ---------------------------------------------------------------------------
// 静态服务器：以 /ZWDZJS/ 子路径托管 dist，模拟 GitHub Pages 项目站点
// ---------------------------------------------------------------------------
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      let p;
      try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end('Bad Request'); return; }
      if (p === '/' || p === PREFIX) { res.writeHead(302, { Location: `${PREFIX}/` }); res.end(); return; }
      if (!p.startsWith(`${PREFIX}/`)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not Found'); return; }
      let rel = p.slice(PREFIX.length);
      if (rel === '/' || rel === '') rel = '/index.html';
      let file = path.normalize(path.join(DIST, rel));
      if (!file.startsWith(DIST)) { res.writeHead(403); res.end('Forbidden'); return; }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (fs.existsSync(file)) {
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
        return;
      }
      // GitHub Pages 行为：未知路径返回 404 状态码 + 404.html 内容（本项目 404.html 为不引用任何资源的极简跳转页）
      const fb = path.join(DIST, '404.html');
      if (fs.existsSync(fb)) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        fs.createReadStream(fb).pipe(res);
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------------------
// 结果收集
// ---------------------------------------------------------------------------
const results = [];
let currentSuite = 'general';
function suite(name) { currentSuite = name; console.log(`\n== ${name} ==`); }
function check(name, cond, detail = '') {
  const ok = !!cond;
  results.push({ suite: currentSuite, name, ok, detail: String(detail ?? '') });
  if (ok) console.log(`  ✓ ${name}`);
  else console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  return ok;
}
function summarizeFailures() {
  return results.filter((r) => !r.ok);
}

// ---------------------------------------------------------------------------
// 浏览器辅助
// ---------------------------------------------------------------------------
const consoleErrors = new WeakMap();
function track(page, opts = {}) {
  const errors = [];
  consoleErrors.set(page, errors);
  const allowExpected404 = opts.allowExpected404 ?? false;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (allowExpected404 && /404|Failed to load resource/.test(t)) return;
    errors.push(`console: ${t}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    const f = r.failure();
    if (/ERR_ABORTED/.test(f?.errorText ?? '')) return;
    errors.push(`requestfailed: ${r.url()} ${f?.errorText ?? ''}`);
  });
  page.on('response', (res) => {
    if (res.status() < 400) return;
    if (allowExpected404 && res.request().resourceType() === 'document') return;
    errors.push(`http ${res.status()}: ${res.url()}`);
  });
  return errors;
}
function pageErrors(page) { return consoleErrors.get(page) ?? []; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitMenu(page) {
  await page.waitForSelector('.menu-btns [data-nav="#/adventure"]', { timeout: 20000 });
}
async function waitBattle(page) {
  await page.waitForSelector('#frame canvas', { timeout: 10000 });
  await sleep(350);
}
async function getState(page) {
  return page.evaluate(() => {
    const app = window.__zwdzjs?.app;
    const b = app?.battle;
    const e = b?.engine;
    return {
      screen: app?.screen ?? null,
      hasBattle: !!b,
      mode: e?.mode ?? null,
      levelId: e?.level?.id ?? null,
      outcome: e?.outcome ?? null,
      endReason: e?.endReason ?? null,
      time: e?.time ?? 0,
      sun: e?.sun ?? 0,
      plants: e?.plants?.map((p) => ({ type: p.type, row: p.row, col: p.col, hp: p.hp })) ?? [],
      zombies: e?.zombies?.length ?? 0,
      vases: e?.vases?.map((v) => ({ row: v.row, col: v.col, broken: v.broken, x: v.x, y: v.y })) ?? [],
      zombieSun: e?.zombieSun ?? null,
      rows: e?.rows ?? 0,
      waterRows: e?.waterRows ?? [],
      deck: e?.deck ? [...e.deck] : [],
      currentWave: e?.currentWave ?? 0,
      bestWave: e?.bestWave ?? 0,
      paused: b?.paused ?? null,
      modal: b?.modal ?? null,
      ended: b?.ended ?? null,
      speed: b?.speed ?? null,
      selected: b?.selected ?? null,
      lang: app?.save?.lang ?? null,
      save: app?.save ? JSON.parse(JSON.stringify(app.save)) : null,
      stored: (() => { try { return JSON.parse(localStorage.getItem('zwdzjs.save') ?? 'null'); } catch { return null; } })(),
      cards: Array.from(document.querySelectorAll('#cards .card')).map((el) => el.getAttribute('data-card')),
      hash: location.hash,
    };
  });
}
/** 逻辑坐标 → 页面客户端坐标（与 Renderer 的等比缩放居中一致） */
async function logicalPoint(page, lx, ly) {
  const box = await page.locator('#frame').boundingBox();
  const scale = Math.min(box.width / 1280, box.height / 720);
  const offX = (box.width - 1280 * scale) / 2;
  const offY = (box.height - 720 * scale) / 2;
  return { x: box.x + offX + lx * scale, y: box.y + offY + ly * scale };
}
async function logicalTap(page, lx, ly, touch = false) {
  const pt = await logicalPoint(page, lx, ly);
  if (touch) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  await sleep(120);
}
function cellCenter(row, col, rows = 5) {
  const cellH = rows === 6 ? 90 : 108;
  return { x: 150 + col * 94 + 47, y: 136 + row * cellH + cellH / 2 };
}
async function tapEl(page, selector, touch = false) {
  const loc = page.locator(selector).first();
  const box = await loc.boundingBox();
  if (!box) throw new Error(`元素不可见: ${selector}`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await sleep(120);
}
async function shot(page, name) {
  try {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, name) });
  } catch (e) {
    console.log(`  (截图失败 ${name}: ${e.message})`);
  }
}

// ---------------------------------------------------------------------------
// 静态资源 / 子路径检查（不需要浏览器）
// ---------------------------------------------------------------------------
async function staticChecks(origin, base) {
  suite('静态站点与子路径（/ZWDZJS/）');
  const indexRes = await fetch(base);
  const indexHtml = await indexRes.text();
  check('GET /ZWDZJS/ 返回 200 HTML', indexRes.status === 200 && /<div id="app">/.test(indexHtml), `status=${indexRes.status}`);
  const assetRefs = [...indexHtml.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:') && !u.startsWith('#'));
  check('index.html 不硬编码 /assets/ 绝对路径', !assetRefs.some((u) => u.startsWith('/')), assetRefs.join(', '));
  check('index.html 资源使用相对路径 ./assets/', assetRefs.some((u) => u.startsWith('./assets/')), assetRefs.join(', '));
  let assetsOk = true;
  const assetDetails = [];
  for (const ref of assetRefs) {
    const u = new URL(ref, base).toString();
    const r = await fetch(u);
    if (r.status !== 200) assetsOk = false;
    assetDetails.push(`${ref} → ${r.status}`);
  }
  check('index.html 引用的全部资源在子路径下 200', assetsOk && assetRefs.length >= 2, assetDetails.join('; '));

  const deep = await fetch(`${base}deep/unknown/path`);
  const deepText = await deep.text();
  check('未知深层路径返回 404 状态 + 极简跳转兜底页（不引用外部资源）', deep.status === 404 && /location\.replace/.test(deepText) && !/\.\/assets\//.test(deepText), `status=${deep.status}`);
  const fb = await fetch(`${base}404.html`);
  check('404.html 存在于站点根目录', fb.status === 200);

  // 体积统计
  const assetDir = path.join(DIST, 'assets');
  const files = fs.existsSync(assetDir) ? fs.readdirSync(assetDir) : [];
  const sizes = files.map((f) => {
    const buf = fs.readFileSync(path.join(assetDir, f));
    return { file: f, raw: buf.length, gzip: zlib.gzipSync(buf).length };
  });
  const totalRaw = sizes.reduce((n, s) => n + s.raw, 0);
  const totalGzip = sizes.reduce((n, s) => n + s.gzip, 0);
  check('构建产物受控（gzip 后 JS+CSS 总体积 < 400KB）', totalGzip > 0 && totalGzip < 400 * 1024, `${(totalGzip / 1024).toFixed(1)} KB gzip / ${(totalRaw / 1024).toFixed(1)} KB raw`);
  return { sizes, totalRaw, totalGzip };
}

// ---------------------------------------------------------------------------
// 桌面主流程（冒险）
// ---------------------------------------------------------------------------
async function adventureSuite(browser, base, label, screenshots) {
  suite(`${label} · 冒险主流程`);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = track(page);
  const requests = [];
  page.on('request', (req) => requests.push(req.url()));

  await page.goto(base, { waitUntil: 'load' });
  await waitMenu(page);
  check('加载完成进入主菜单', (await page.locator('.menu-btns .btn').count()) >= 6);
  check('全部请求同源且位于 /ZWDZJS/ 子路径', requests.length > 0 && requests.every((u) => u.startsWith(`${base}`)), requests.filter((u) => !u.startsWith(base)).join(', '));
  if (screenshots) await shot(page, '01-menu.png');

  // 冒险选关
  await page.click('[data-nav="#/adventure"]');
  await page.waitForSelector('.lvl-grid .lvl');
  check('选关界面显示 50 关', (await page.locator('.lvl').count()) === 50);
  check('初始仅第 1 关解锁（49 关锁定）', (await page.locator('.lvl.locked').count()) === 49, `locked=${await page.locator('.lvl.locked').count()}`);
  check('未解锁关卡按钮为 disabled 且带文字提示', await page.locator('.lvl.locked').first().isDisabled() && /未解锁|locked/.test(await page.locator('.lvl.locked').first().getAttribute('aria-label') ?? ''));
  if (screenshots) await shot(page, '02-levels.png');

  // 选卡
  await page.click('[data-nav="#/deck/a-1"]');
  await page.waitForSelector('#slot-count');
  check('选卡界面槽位数与推荐卡组正确（2/2）', (await page.textContent('#slot-count')).trim() === '2');
  check('必选卡默认选中并带“必选”标记', (await page.locator('.pick.sel').count()) === 2 && (await page.locator('.pforced').count()) === 2);
  await page.click('[data-pick="sunflower"]');
  await sleep(100);
  check('点击必选卡不会取消选择（仍为 2/2）', (await page.textContent('#slot-count')).trim() === '2' && (await page.locator('.pick.sel').count()) === 2);
  check('开始战斗按钮可用', await page.locator('[data-act="start-battle"]').isEnabled());
  if (screenshots) await shot(page, '03-deck.png');

  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  let st = await getState(page);
  check('进入战斗：模式 adventure、第 1 关', st.screen === 'battle' && st.mode === 'adventure' && st.levelId === 1);
  check('战斗 HUD：阳光/卡牌/波次/暂停/速度按钮齐全',
    (await page.locator('#sun-box').isVisible()) && (await page.locator('#cards .card').count()) === 2
    && (await page.locator('#btn-pause').isVisible()) && (await page.locator('#btn-speed').isVisible()) && (await page.locator('#wave-info').isVisible()));

  // 点击种植向日葵
  await page.click('#cards [data-card="sunflower"]');
  await sleep(100);
  st = await getState(page);
  check('点击卡牌进入选中状态（卡槽高亮 + aria-pressed）', st.selected === 'sunflower' && (await page.getAttribute('#cards [data-card="sunflower"]', 'aria-pressed')) === 'true');
  const c00 = cellCenter(0, 0);
  await logicalTap(page, c00.x, c00.y);
  st = await getState(page);
  check('点击格子成功种植向日葵 (0,0)', st.plants.some((p) => p.type === 'sunflower' && p.row === 0 && p.col === 0), JSON.stringify(st.plants));
  check('种植后自动取消选中', st.selected === null);

  // 美术 · 卡牌扇形冷却遮罩（--cd 随冷却递减）
  const cdInfo = await page.evaluate(() => {
    const mask = document.querySelector('#cards [data-card="sunflower"] .cmask');
    return { cd: parseFloat(mask.style.getPropertyValue('--cd') || '0'), bg: getComputedStyle(mask).backgroundImage };
  });
  await sleep(320);
  const cd2 = await page.evaluate(() => parseFloat(document.querySelector('#cards [data-card="sunflower"] .cmask').style.getPropertyValue('--cd') || '0'));
  check('卡牌冷却为扇形遮罩（conic-gradient 且 --cd 递减）', /conic-gradient/.test(cdInfo.bg) && cdInfo.cd > 80 && cd2 < cdInfo.cd && cd2 > 0, `cd=${cdInfo.cd}→${cd2}`);

  // 非法/阳光不足提示（此时阳光 50 < 豌豆 100）
  await page.click('#cards [data-card="peashooter"]');
  await sleep(150);
  st = await getState(page);
  check('阳光不足时不会选中卡牌并给出 toast 提示', st.selected === null && (await page.locator('#toast.show').count()) === 1, await page.textContent('#toast'));
  check('点击不可用卡牌触发左右抖动（.card.nope）', (await page.locator('#cards .card.nope').count()) === 1);
  if (screenshots) await shot(page, '04-battle.png');

  // 速度切换
  await page.click('#btn-speed');
  await sleep(80);
  check('速度按钮切换到 2×', (await getState(page)).speed === 2);
  await page.click('#btn-speed');
  await sleep(80);
  check('速度按钮切回 1×', (await getState(page)).speed === 1);

  // 暂停 / 继续
  await page.click('#btn-pause');
  await sleep(150);
  st = await getState(page);
  check('暂停按钮打开暂停菜单并冻结逻辑（paused + modal=pause）', st.paused === true && st.modal === 'pause' && (await page.locator('.modal').isVisible()));
  check('暂停菜单包含 继续/重开/静音/退出 四个按钮', (await page.locator('.modal [data-act]').count()) === 4, `count=${await page.locator('.modal [data-act]').count()}`);
  const tPaused = st.time;
  await sleep(500);
  check('暂停期间逻辑时间不推进', Math.abs((await getState(page)).time - tPaused) < 1e-9, `Δt=${(await getState(page)).time - tPaused}`);
  if (screenshots) await shot(page, '05-pause.png');
  await page.click('[data-act="resume"]');
  await sleep(300);
  st = await getState(page);
  check('继续游戏后恢复运行且时间推进', st.paused === false && st.modal === 'none' && st.time > tPaused);

  // 失焦自动暂停
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await sleep(150);
  st = await getState(page);
  check('窗口失焦自动暂停并弹出暂停菜单', st.paused === true && st.modal === 'pause');
  await page.click('[data-act="resume"]');
  await sleep(200);

  // 重开
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="restart"]');
  await sleep(500);
  st = await getState(page);
  check('暂停菜单重开：逻辑时间归零、植物清空、恢复运行', st.hasBattle && st.time < 2 && st.plants.length === 0 && st.modal === 'none' && st.paused === false, `t=${st.time.toFixed(2)} plants=${st.plants.length}`);

  // 美术验收（画布取色 + HUD 计算样式）：条纹草坪 / 无网格线 / 房屋与出怪口 / 暗角 / 木质种子槽 / 波次条
  const art = await page.evaluate(() => {
    const c = document.getElementById('game');
    const rect = c.getBoundingClientRect();
    const s = Math.min(rect.width / 1280, rect.height / 720);
    const ox = (rect.width - 1280 * s) / 2, oy = (rect.height - 720 * s) / 2;
    const dpr = c.width / rect.width;
    const g = c.getContext('2d');
    const avg = (x0, y0, x1, y1) => {
      const d = g.getImageData(Math.max(0, Math.round((ox + x0 * s) * dpr)), Math.max(0, Math.round((oy + y0 * s) * dpr)), Math.max(1, Math.round((x1 - x0) * s * dpr)), Math.max(1, Math.round((y1 - y0) * s * dpr))).data;
      let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
      return (r + gg + b) / (3 * n);
    };
    const rows = [0, 1, 2, 3, 4].map((r) => avg(560, 136 + r * 108 + 54 - 16, 680, 136 + r * 108 + 54 + 16));
    const top = getComputedStyle(document.getElementById('hud-top'));
    const card = document.querySelector('#cards .card');
    const waveBar = document.getElementById('wave-bar');
    return {
      rows,
      colEdge: avg(241, 604, 247, 640),
      colMid: avg(270, 604, 290, 640),
      house: avg(34, 296, 46, 306),
      hedge: avg(1140, 330, 1160, 390),
      left: avg(152, 172, 170, 208),
      mid: avg(600, 172, 680, 208),
      hudBorder: parseFloat(top.borderTopWidth),
      hudRadius: parseFloat(top.borderTopLeftRadius),
      hudBg: top.backgroundImage,
      sunInHud: !!document.querySelector('#hud-top #sun-box'),
      cardBg: card ? getComputedStyle(card).backgroundImage : '',
      cardBorder: card ? getComputedStyle(card).borderTopColor : '',
      maskBg: card ? getComputedStyle(card.querySelector('.cmask')).backgroundImage : '',
      waveBarOn: !!waveBar && !waveBar.hidden && waveBar.offsetHeight > 0,
      waveFlags: document.querySelectorAll('#wave-bar .wb-flag').length,
      waveTotal: window.__zwdzjs.app.battle.engine.waveLabel().total,
    };
  });
  check('美术 · 草坪为横向条纹（偶数行亮 / 奇数行暗，逐行交替）',
    art.rows[0] - art.rows[1] >= 12 && art.rows[2] - art.rows[1] >= 12 && art.rows[2] - art.rows[3] >= 12 && art.rows[4] - art.rows[3] >= 12
    && Math.abs(art.rows[0] - art.rows[2]) <= 6 && Math.abs(art.rows[1] - art.rows[3]) <= 6,
    art.rows.map((v) => v.toFixed(1)).join(','));
  check('美术 · 草坪不画网格线（列边界与格内亮度一致）', Math.abs(art.colEdge - art.colMid) <= 6, `edge=${art.colEdge.toFixed(1)} mid=${art.colMid.toFixed(1)}`);
  check('美术 · 左侧房屋（暖色墙面）与右侧树篱出怪口（深色）', art.house >= 150 && art.hedge <= 110, `house=${art.house.toFixed(0)} hedge=${art.hedge.toFixed(0)}`);
  check('美术 · 四周暗角（草坪左缘暗于草坪中部）', art.mid - art.left >= 10, `left=${art.left.toFixed(1)} mid=${art.mid.toFixed(1)}`);
  check('美术 · 顶部种子槽木质厚框（粗边框 + 圆角 + 渐变木纹，含阳光计数器）', art.hudBorder >= 2 && art.hudRadius >= 4 && /gradient/.test(art.hudBg) && art.sunInHud, `border=${art.hudBorder} radius=${art.hudRadius}`);
  check('美术 · 卡牌奶油底深棕描边 + 扇形冷却遮罩', /gradient/.test(art.cardBg) && /rgb\(139,\s*90,\s*43\)/.test(art.cardBorder) && /conic-gradient/.test(art.maskBg), `${art.cardBorder}`);
  check('美术 · 底部波次进度条显示且旗标数 = 总波数', art.waveBarOn && art.waveFlags === art.waveTotal && art.waveTotal >= 2, `flags=${art.waveFlags} total=${art.waveTotal}`);

  // 美术 · 僵尸受击白闪 + 命中火花（渲染层纯视觉状态，不参与逻辑）
  const flash = await page.evaluate(async () => {
    const b = window.__zwdzjs.app.battle;
    const z = b.engine.spawnZombie('normal', 0, 520);
    const frames = (n) => new Promise((res) => { let k = 0; const tick = () => (++k >= n ? res() : requestAnimationFrame(tick)); requestAnimationFrame(tick); });
    await frames(2);
    z.hp -= 60;
    await frames(2);
    const out = { flash: b.renderer.zFlash.size, sparks: b.renderer.zSparks.length };
    z.dead = true; // 仅用于验证受击特效，测完移除，避免干扰后续快进通关
    return out;
  });
  check('美术 · 僵尸受击触发白闪与命中火花', flash.flash >= 1 && flash.sparks >= 1, JSON.stringify(flash));

  // 重新种一棵向日葵，再通过引擎快进到胜利
  await page.click('#cards [data-card="sunflower"]');
  await logicalTap(page, c00.x, c00.y);
  await page.click('#btn-pause');
  await sleep(120);
  const fast = await page.evaluate(() => {
    const b = window.__zwdzjs.app.battle;
    const e = b.engine;
    e.sun = 5000;
    for (const c of [...e.deck]) e.cooldowns[c] = 0;
    for (const row of [0, 1, 2]) {
      e.cooldowns.peashooter = 0;
      e.plant('peashooter', row, 2);
    }
    let guard = 0;
    while (e.outcome === 'playing' && guard++ < 60 * 200) e.step(1 / 60);
    return { outcome: e.outcome, time: e.time, kills: e.stats.kills, seconds: guard / 60 };
  });
  check('快进后引擎判定胜利（清完波次）', fast.outcome === 'won');
  await page.click('[data-act="resume"]');
  await page.waitForSelector('.modal .res-badge', { timeout: 8000 });
  await sleep(200);
  st = await getState(page);
  check('结算弹窗出现：胜利徽标 ✓ 与统计网格', /✓/.test(await page.textContent('.modal .res-badge')) && (await page.locator('.modal .stats .stat').count()) >= 5);
  check('结算状态：ended + modal=result，逻辑已冻结', st.ended === true && st.modal === 'result');
  check('冒险胜利写入存档：第 1 关已通关、解锁第 2 关、保存本次卡组', st.save.adventure.cleared.includes(1) && st.save.adventure.unlocked === 2 && JSON.stringify(st.save.adventure.decks['1']) === JSON.stringify(['sunflower', 'peashooter']), JSON.stringify(st.save.adventure));
  check('胜利计数 + 击杀统计写入存档', st.save.totalWins >= 1 && st.save.totalKills >= 1, `wins=${st.save.totalWins} kills=${st.save.totalKills}`);
  check('存档已持久化到 localStorage（zwdzjs.save）', st.stored && st.stored.adventure.unlocked === 2 && Array.isArray(st.stored.adventure.cleared));
  if (screenshots) await shot(page, '06-result.png');

  // 结算后下一关
  await page.click('[data-act="next"]');
  await page.waitForSelector('#slot-count');
  await sleep(150);
  st = await getState(page);
  check('“下一关”进入第 2 关选卡（3 槽）', st.hash === '#/deck/a-2' && (await page.textContent('#slot-count')).trim() === '3' && /第 2 关/.test(await page.textContent('.sc-head h2')));
  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  st = await getState(page);
  check('第 2 关战斗启动', st.mode === 'adventure' && st.levelId === 2);
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="quit"]');
  await page.waitForSelector('.lvl-grid .lvl');
  await sleep(150);
  st = await getState(page);
  check('退出返回选关：第 1 关标记已通关、第 2 关解锁、其余 48 关锁定',
    st.screen === 'levels' && !st.hasBattle && (await page.locator('.lvl.cleared').count()) === 1 && (await page.locator('.lvl.locked').count()) === 48);

  // 刷新恢复
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.lvl-grid .lvl', { timeout: 20000 });
  await sleep(150);
  st = await getState(page);
  check('刷新后 hash 路由恢复选关界面且不白屏', st.screen === 'levels' && (await page.locator('.lvl').count()) === 50);
  check('刷新后存档保留：解锁 2、已通关 [1]', st.save.adventure.unlocked === 2 && JSON.stringify(st.save.adventure.cleared) === '[1]');

  // 首次加载兜底：没有战斗上下文的 #/play 与未知 hash 不应停在加载界面
  await page.goto(`${base}#/play`, { waitUntil: 'load' });
  await sleep(120);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.menu-btns [data-nav="#/adventure"]', { timeout: 20000 });
  st = await getState(page);
  check('在 #/play 刷新（无战斗上下文）自动回到主菜单，不停在加载界面', st.screen === 'menu' && (await page.locator('.menu-btns .btn').count()) >= 6 && (st.hash === '#/' || st.hash === ''), `screen=${st.screen} hash=${st.hash}`);
  await page.goto(`${base}#/no-such-route`, { waitUntil: 'load' });
  await sleep(120);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.menu-btns [data-nav="#/adventure"]', { timeout: 20000 });
  st = await getState(page);
  check('首次加载未知 hash 自动回到主菜单', st.screen === 'menu' && (st.hash === '#/' || st.hash === ''), `screen=${st.screen} hash=${st.hash}`);

  check('主流程无控制台错误/页面异常/404', errors.length === 0, errors.join(' | '));
  const state = await context.storageState();
  await context.close();
  return state;
}

// ---------------------------------------------------------------------------
// 设置、语言、存档导出/导入/清档
// ---------------------------------------------------------------------------
async function settingsSuite(browser, base, label, screenshots, storageState) {
  suite(`${label} · 设置与存档`);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...(storageState ? { storageState } : {}) });
  const page = await context.newPage();
  const errors = track(page);
  await page.goto(`${base}#/settings`, { waitUntil: 'load' });
  await page.waitForSelector('#save-text', { timeout: 20000 });
  check('设置界面包含 声音 / 玩法与画面 / 存档 三个分区', (await page.locator('.set-sec').count()) === 3);

  // 静音 / 自动收集 / 画质 / 默认速度
  await page.click('#set-mute');
  let st = await getState(page);
  check('静音开关写入存档', st.save.audio.muted === true && st.stored.audio.muted === true);
  await page.click('#set-mute');
  check('取消静音写入存档', (await getState(page)).save.audio.muted === false);
  await page.click('#set-auto');
  check('自动收集开关写入存档', (await getState(page)).save.settings.autoCollect === false);
  await page.click('#set-auto');
  await page.selectOption('#set-q', 'low');
  check('画质切换为 low 并持久化', (await getState(page)).stored.settings.quality === 'low');
  await page.selectOption('#set-q', 'high');
  await page.selectOption('#set-speed', '2');
  check('默认速度切换为 2× 并持久化', (await getState(page)).stored.settings.speed === 2);
  await page.selectOption('#set-speed', '1');

  // 语言
  await page.selectOption('#set-lang', 'en');
  await sleep(250);
  st = await getState(page);
  const enText = await page.textContent('.panel');
  check('切换英文：界面立即变为英文并写入存档', st.save.lang === 'en' && /Settings & Save/.test(enText) && /Audio/.test(enText), enText.slice(0, 80));
  if (screenshots) await shot(page, '15-settings-en.png');
  await page.selectOption('#set-lang', 'zh');
  await sleep(250);
  check('切回中文界面恢复', /设置与存档/.test(await page.textContent('.panel')) && (await getState(page)).save.lang === 'zh');
  if (screenshots) await shot(page, '07-settings.png');

  // 导出
  const backupText = await page.inputValue('#save-text');
  let backup = null;
  try { backup = JSON.parse(backupText); } catch { /* ignore */ }
  check('导出文本为合法 JSON，包含 game/exportedAt 与当前进度（解锁 2、已通关 [1]）',
    !!backup && backup.game === 'zwdzjs' && typeof backup.exportedAt === 'string' && backup.adventure.unlocked === 2 && JSON.stringify(backup.adventure.cleared) === '[1]',
    backup ? JSON.stringify(backup.adventure) : 'parse failed');

  // 清档二次确认
  await page.click('[data-act="clear-save"]');
  await sleep(150);
  const btnText1 = await page.textContent('[data-act="clear-save"]');
  st = await getState(page);
  check('清档第一次点击仅进入确认态，不立即删除', /再次点击|confirm/i.test(btnText1) && st.save.adventure.unlocked === 2, btnText1);
  await page.click('[data-act="clear-save"]');
  await sleep(200);
  st = await getState(page);
  check('清档第二次点击生效：解锁 1、通关清空、无无尽记录、统计归零',
    st.save.adventure.unlocked === 1 && st.save.adventure.cleared.length === 0 && st.save.endless.bestWave === 0 && !st.save.endless.run && st.save.totalWins === 0,
    JSON.stringify({ a: st.save.adventure, e: st.save.endless, w: st.save.totalWins }));
  check('清档已写入 localStorage', st.stored.adventure.unlocked === 1 && st.stored.adventure.cleared.length === 0);

  // 非法导入
  await page.fill('#save-text', 'not a json');
  await page.click('[data-act="import-save"]');
  await sleep(200);
  st = await getState(page);
  const msg1 = await page.textContent('#save-msg');
  check('导入非 JSON 文本：提示错误且不改动原存档', msg1.length > 0 && st.save.adventure.unlocked === 1, msg1);
  await page.fill('#save-text', '42');
  await page.click('[data-act="import-save"]');
  await sleep(200);
  st = await getState(page);
  const msg2 = await page.textContent('#save-msg');
  check('导入非对象 JSON：提示错误且不改动原存档', msg2.length > 0 && st.save.adventure.unlocked === 1, msg2);

  // 合法导入恢复
  await page.fill('#save-text', backupText);
  await page.click('[data-act="import-save"]');
  await sleep(250);
  st = await getState(page);
  check('导入备份文本恢复进度（解锁 2、已通关 [1]、胜利计数恢复）',
    st.save.adventure.unlocked === 2 && JSON.stringify(st.save.adventure.cleared) === '[1]' && st.save.totalWins >= 1 && st.stored.adventure.unlocked === 2,
    JSON.stringify(st.save.adventure));
  const msg3 = await page.textContent('#save-msg');
  check('导入成功提示非空', msg3.length > 0, msg3);

  check('设置与存档流程无控制台错误/页面异常', errors.length === 0, errors.join(' | '));
  await context.close();
}

// ---------------------------------------------------------------------------
// 迷你游戏 / 破罐者 / 我是僵尸
// ---------------------------------------------------------------------------
async function puzzleSuite(browser, base, label, screenshots) {
  suite(`${label} · 迷你游戏与解谜模式`);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = track(page);

  // 迷你游戏列表
  await page.goto(`${base}#/minigames`, { waitUntil: 'load' });
  await page.waitForSelector('[data-nav="#/deck/m-gardenRush"]', { timeout: 20000 });
  check('迷你游戏列表包含 4 个配置化规则关卡', (await page.locator('.info-card').count()) === 4);
  if (screenshots) await shot(page, '08-minigames.png');
  await page.click('[data-nav="#/deck/m-gardenRush"]');
  await page.waitForSelector('[data-act="start-battle"]');
  const ruleText = await page.textContent('.rule-big');
  check('迷你游戏选卡页展示固定卡组（8 张，只读）与规则文案', (await page.locator('.pick.ro').count()) === 8 && ruleText.length > 10);
  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  let st = await getState(page);
  check('迷你游戏 gardenRush 启动：mode=minigame、8 张卡、无阳光生产卡', st.mode === 'minigame' && st.levelId === 901 && st.cards.length === 8 && !st.cards.includes('sunflower'));
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="quit"]');
  await page.waitForSelector('[data-nav="#/deck/m-gardenRush"]');
  st = await getState(page);
  check('退出迷你游戏返回迷你游戏列表', st.screen === 'minigames' && !st.hasBattle);

  // 解谜列表
  await page.click('[data-nav="#/"]');
  await waitMenu(page);
  await page.click('[data-nav="#/puzzles"]');
  await page.waitForSelector('[data-nav="#/deck/v-vase-day"]');
  check('解谜列表包含 2 个破罐者 + 2 个我是僵尸', (await page.locator('.info-card').count()) === 4 && (await page.locator('[data-nav^="#/deck/v-"]').count()) === 2 && (await page.locator('[data-nav^="#/deck/i-"]').count()) === 2);
  if (screenshots) await shot(page, '09-puzzles.png');

  // 破罐者
  await page.click('[data-nav="#/deck/v-vase-day"]');
  await page.waitForSelector('[data-act="start-battle"]');
  check('破罐者选卡页展示规则与内容清单', (await page.locator('.chip').count()) >= 2);
  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  st = await getState(page);
  const vaseCount0 = st.vases.length;
  check('破罐者启动：mode=vasebreaker、场上陶罐 > 0、隐藏阳光栏', st.mode === 'vasebreaker' && vaseCount0 > 0 && (await page.locator('#sun-box').isHidden()));
  const v0 = st.vases[0];
  await logicalTap(page, v0.x, v0.y);
  await sleep(250);
  st = await getState(page);
  const changed = st.vases.length < vaseCount0 || st.vases.some((v) => v.broken) || st.plants.length > 0 || st.zombies > 0;
  check('点击陶罐可砸开（罐子进入破碎动画/植物或僵尸出现）', changed, JSON.stringify({ before: vaseCount0, after: st.vases.length, plants: st.plants.length, zombies: st.zombies }));
  if (screenshots) await shot(page, '10-vasebreaker.png');
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="quit"]');
  await page.waitForSelector('[data-nav="#/deck/v-vase-day"]');
  check('退出破罐者返回解谜列表', (await getState(page)).screen === 'puzzles');

  // 我是僵尸
  await page.click('[data-nav="#/deck/i-iz-day"]');
  await page.waitForSelector('[data-act="start-battle"]');
  check('我是僵尸选卡页展示固定资源与僵尸卡清单', (await page.locator('.chip').count()) >= 2);
  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  st = await getState(page);
  check('我是僵尸启动：mode=izombie、僵尸阳光 325、5 行脑子、卡牌为僵尸卡', st.mode === 'izombie' && st.zombieSun === 325 && st.rows === 5 && st.cards.includes('normal'), `sun=${st.zombieSun} rows=${st.rows} cards=${st.cards}`);
  await page.click('#cards [data-card="normal"]');
  await sleep(100);
  check('顶部僵尸卡可选中', (await getState(page)).selected === 'normal');
  const deploy = cellCenter(0, 6);
  await logicalTap(page, deploy.x, deploy.y);
  await sleep(200);
  st = await getState(page);
  check('在右侧部署区部署僵尸成功（僵尸阳光 325→300，僵尸出现）', st.zombies >= 1 && st.zombieSun === 300, `zombies=${st.zombies} sun=${st.zombieSun}`);
  await logicalTap(page, cellCenter(0, 2).x, cellCenter(0, 2).y);
  await sleep(150);
  st = await getState(page);
  check('左侧非部署区点击不消耗僵尸卡（僵尸阳光仍为 300）', st.zombieSun === 300);
  if (screenshots) await shot(page, '11-izombie.png');
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="quit"]');
  await page.waitForSelector('[data-nav="#/deck/v-vase-day"]');
  check('退出我是僵尸返回解谜列表', (await getState(page)).screen === 'puzzles');

  check('迷你游戏与解谜流程无控制台错误/页面异常', errors.length === 0, errors.join(' | '));
  await context.close();
}

// ---------------------------------------------------------------------------
// 无尽模式：开始、退出保存续玩、继续
// ---------------------------------------------------------------------------
async function endlessSuite(browser, base, label, screenshots) {
  suite(`${label} · 生存无尽`);
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = track(page);
  await page.goto(`${base}#/deck/e`, { waitUntil: 'load' });
  await page.waitForSelector('[data-act="start-battle"]', { timeout: 20000 });
  const defaultPicks = await page.locator('.pick.sel').count();
  check('无尽选卡：默认预选 10 张卡（核心组合齐备）', (await page.textContent('#slot-count')).trim() === '10' && defaultPicks === 10);
  await page.click('[data-act="start-battle"]');
  await waitBattle(page);
  let st = await getState(page);
  check('无尽启动：mode=endless、6 行泳池、水路 2 行、10 张卡组', st.mode === 'endless' && st.rows === 6 && JSON.stringify(st.waterRows) === '[2,3]' && st.deck.length === 10);
  check('初始阳光 350 且开局自动收集天降阳光', st.sun >= 350, `sun=${st.sun}`);
  check('进入战斗即写入续玩进度（种子 + 起始波次 + 卡组）', !!st.save.endless.run && st.save.endless.run.wave >= 1 && typeof st.save.endless.run.seed === 'number' && st.save.endless.run.deck.length === 10, JSON.stringify(st.save.endless.run));
  if (screenshots) await shot(page, '12-endless.png');

  await page.click('#btn-pause');
  await sleep(150);
  const pauseText = await page.textContent('.modal');
  check('无尽暂停菜单包含“退出并保存续玩进度”', /退出并保存续玩进度/.test(pauseText));
  await page.click('[data-act="quit"]');
  await waitMenu(page);
  await sleep(150);
  st = await getState(page);
  check('退出后回到主菜单，存档仍保留续玩进度与当前波次', st.screen === 'menu' && !!st.save.endless.run && st.save.endless.run.wave >= 1);
  check('主菜单出现“继续无尽”按钮', (await page.locator('[data-act="endless-continue"]').isVisible()));

  const savedSeed = st.save.endless.run.seed;
  const savedDeckLen = st.save.endless.run.deck.length;
  await page.click('[data-act="endless-continue"]');
  await waitBattle(page);
  st = await getState(page);
  check('点击“继续无尽”从存档恢复同一局（6 行泳池、10 卡组）', st.mode === 'endless' && st.rows === 6 && st.deck.length === savedDeckLen && st.save.endless.run && st.save.endless.run.seed === savedSeed);
  await page.click('#btn-pause');
  await sleep(120);
  await page.click('[data-act="quit"]');
  await waitMenu(page);
  check('再次退出仍保留续玩进度（未结算不丢档）', !!(await getState(page)).save.endless.run);

  check('无尽流程无控制台错误/页面异常', errors.length === 0, errors.join(' | '));
  await context.close();
}

// ---------------------------------------------------------------------------
// 移动端：竖屏提示 + 横屏触屏可玩（Chromium Android / WebKit iPhone）
// ---------------------------------------------------------------------------
async function mobileSuite(browser, base, label, ctxOpts, screenshots) {
  suite(`${label} · 移动端`);
  // 竖屏：显示横屏提示并覆盖全屏
  const portrait = await browser.newContext({ ...ctxOpts, viewport: { width: 390, height: 844 } });
  const pp = await portrait.newPage();
  const perr = track(pp);
  await pp.goto(base, { waitUntil: 'load' });
  await waitMenu(pp);
  // 竖屏下仍可正常进入战斗；进入战斗后显示横屏提示并覆盖全屏
  await tapEl(pp, '[data-nav="#/adventure"]', true);
  await pp.waitForSelector('.lvl-grid .lvl');
  await tapEl(pp, '[data-nav="#/deck/a-1"]', true);
  await pp.waitForSelector('[data-act="start-battle"]');
  await tapEl(pp, '[data-act="start-battle"]', true);
  await waitBattle(pp);
  const hint = pp.locator('.rotate-hint');
  const hintVisible = await hint.isVisible();
  const hintBox = hintVisible ? await hint.boundingBox() : null;
  check('竖屏战斗显示“请横屏游玩”提示并覆盖整个视口', hintVisible && !!hintBox && hintBox.width >= 389 && hintBox.height >= 843, hintBox ? `${hintBox.width}x${hintBox.height}` : 'hidden');
  if (screenshots) await shot(pp, '13-mobile-portrait.png');
  check('竖屏提示不产生控制台错误', perr.length === 0, perr.join(' | '));
  await portrait.close();

  // 横屏：触屏选卡、点格种植、暂停/继续
  const land = await browser.newContext({ ...ctxOpts, viewport: { width: 844, height: 390 } });
  const page = await land.newPage();
  const errors = track(page);
  await page.goto(base, { waitUntil: 'load' });
  await waitMenu(page);
  check('横屏不显示竖屏提示', !(await page.locator('.rotate-hint').isVisible()));
  await tapEl(page, '[data-nav="#/adventure"]', true);
  await page.waitForSelector('.lvl-grid .lvl');
  await tapEl(page, '[data-nav="#/deck/a-1"]', true);
  await page.waitForSelector('[data-act="start-battle"]');
  await tapEl(page, '[data-act="start-battle"]', true);
  await waitBattle(page);
  let st = await getState(page);
  check('移动端横屏进入第 1 关战斗', st.mode === 'adventure' && st.levelId === 1);

  // 卡牌不重叠、不超出视口
  const cardBoxes = [];
  const cardCount = await page.locator('#cards .card').count();
  for (let i = 0; i < cardCount; i++) cardBoxes.push(await page.locator('#cards .card').nth(i).boundingBox());
  const inView = cardBoxes.every((b) => b && b.x >= 0 && b.x + b.width <= 844 && b.width >= 28 && b.height >= 28);
  const noOverlap = cardBoxes.every((b, i) => i === 0 || !b || !cardBoxes[i - 1] || b.x >= cardBoxes[i - 1].x + cardBoxes[i - 1].width - 1);
  check('横屏卡牌全部可见、无重叠、可点击（热区 ≥ 28px）', cardCount === 2 && inView && noOverlap, JSON.stringify(cardBoxes.map((b) => b && [Math.round(b.x), Math.round(b.width)])));

  // 触屏点卡 + 点格种植
  await tapEl(page, '#cards [data-card="sunflower"]', true);
  st = await getState(page);
  check('触屏点击卡牌可选中', st.selected === 'sunflower');
  const c = cellCenter(0, 0);
  await logicalTap(page, c.x, c.y, true);
  st = await getState(page);
  check('触屏点击格子成功种植向日葵 (0,0)', st.plants.some((p) => p.type === 'sunflower' && p.row === 0 && p.col === 0), JSON.stringify(st.plants));
  if (screenshots) await shot(page, '14-mobile-landscape.png');

  // 触屏暂停 / 继续
  await tapEl(page, '#btn-pause', true);
  st = await getState(page);
  check('触屏点击暂停按钮生效', st.paused === true && st.modal === 'pause');
  await tapEl(page, '[data-act="resume"]', true);
  st = await getState(page);
  check('触屏点击继续恢复运行', st.paused === false && st.modal === 'none');
  check('移动端流程无控制台错误/页面异常', errors.length === 0, errors.join(' | '));
  await land.close();
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------
async function main() {
  ensureBuild();
  const server = await startServer();
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const base = `${origin}${PREFIX}/`;
  console.log(`静态站点：${base}`);

  const staticInfo = await staticChecks(origin, base);

  const launchers = {
    chromium: () => chromium.launch(fs.existsSync(CHROMIUM_EXE) ? { executablePath: CHROMIUM_EXE } : {}),
    firefox: () => firefox.launch(),
    webkit: () => webkit.launch(),
  };
  const versions = {};
  const runErrors = [];

  suite('深层链接与 404 兜底（浏览器）');
  {
    const b = await launchers.chromium();
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errs = track(page, { allowExpected404: true });
    const resp = await page.goto(`${base}deep/unknown/path`, { waitUntil: 'load' });
    await waitMenu(page);
    check('直接访问未知深层路径仍渲染主菜单（不白屏）', (await page.locator('.menu-btns .btn').count()) >= 6, `status=${resp?.status()}`);
    check('深层兜底只产生初始文档 404，无额外资源 404 或脚本异常', errs.length === 0, errs.join(' | '));
    await ctx.close();
    await b.close();
  }

  for (const name of wantedBrowsers) {
    if (!launchers[name]) continue;
    let browser;
    try {
      browser = await launchers[name]();
    } catch (e) {
      check(`${name} 启动`, false, e.message.split('\n')[0]);
      continue;
    }
    versions[name] = browser.version();
    const label = { chromium: 'Chromium 桌面', firefox: 'Firefox 桌面', webkit: 'WebKit 桌面' }[name] ?? name;
    const shots = name === 'chromium';
    try {
      const state = await adventureSuite(browser, base, label, shots);
      await settingsSuite(browser, base, label, shots, state);
      await puzzleSuite(browser, base, label, shots);
      await endlessSuite(browser, base, label, shots);
    } catch (e) {
      check(`${label} 套件执行未抛异常`, false, e.message.split('\n')[0]);
      console.log(e);
    }
    if (name === 'chromium') {
      try {
        await mobileSuite(browser, base, 'Android Chrome', { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true);
      } catch (e) {
        check('Android Chrome 移动套件执行未抛异常', false, e.message.split('\n')[0]);
      }
    }
    if (name === 'webkit') {
      try {
        const opts = { ...devices['iPhone 13'] };
        delete opts.defaultBrowserType;
        delete opts.viewport;
        await mobileSuite(browser, base, 'iPhone Safari (WebKit)', { ...opts, hasTouch: true, isMobile: true }, false);
      } catch (e) {
        check('iPhone Safari 移动套件执行未抛异常', false, e.message.split('\n')[0]);
      }
    }
    await browser.close();
  }

  server.close();

  // 汇总
  const failed = summarizeFailures();
  const total = results.length;
  const passed = total - failed.length;
  console.log(`\n========== E2E 汇总：${passed}/${total} 通过，${failed.length} 失败 ==========`);
  for (const f of failed) console.log(`  ✗ [${f.suite}] ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);

  // 写入报告
  fs.mkdirSync(DOCS, { recursive: true });
  const now = new Date();
  const lines = [];
  lines.push('# 端到端（E2E）测试记录');
  lines.push('');
  lines.push(`- 生成时间：${now.toISOString()}（UTC）`);
  lines.push(`- 测试对象：\`dist/\` 以 GitHub Pages 项目站点形式挂载在 \`${PREFIX}/\` 子路径（本地静态服务器，无后端）`);
  lines.push(`- 浏览器版本：${Object.entries(versions).map(([k, v]) => `${k} ${v}`).join('；') || '—'}`);
  lines.push(`- 结果：**${passed}/${total} 项通过，${failed.length} 项失败**`);
  lines.push(`- 构建产物体积：JS+CSS 原始 ${(staticInfo.totalRaw / 1024).toFixed(1)} KB，gzip 后 ${(staticInfo.totalGzip / 1024).toFixed(1)} KB`);
  lines.push('');
  lines.push('| 资源 | 原始大小 | gzip |');
  lines.push('| --- | ---: | ---: |');
  for (const s of staticInfo.sizes) lines.push(`| \`assets/${s.file}\` | ${(s.raw / 1024).toFixed(1)} KB | ${(s.gzip / 1024).toFixed(1)} KB |`);
  lines.push('');
  lines.push('## 检查明细');
  const suites = [...new Set(results.map((r) => r.suite))];
  for (const s of suites) {
    lines.push('');
    lines.push(`### ${s}`);
    lines.push('');
    lines.push('| 结果 | 检查项 | 备注 |');
    lines.push('| --- | --- | --- |');
    for (const r of results.filter((x) => x.suite === s)) {
      const detail = r.ok ? '' : r.detail.replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 200);
      lines.push(`| ${r.ok ? '✅ 通过' : '❌ 失败'} | ${r.name.replace(/\|/g, '\\|')} | ${detail} |`);
    }
  }
  lines.push('');
  lines.push('## 截图');
  lines.push('');
  lines.push('截图位于 `docs/screenshots/`（由 Chromium 桌面/移动端流程生成，仅作人工复核与存档）。');
  lines.push('');
  fs.writeFileSync(path.join(DOCS, 'e2e-report.md'), lines.join('\n'), 'utf8');
  console.log(`报告已写入 docs/e2e-report.md`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
