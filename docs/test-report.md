# 测试与验收记录

- 记录时间：2026-12-31
- 运行环境：Linux x86_64（沙箱）、Node.js 22、Chromium 1248 / Firefox 1589 / WebKit 2413（Playwright 1.66.1）
- 复现命令：

```bash
npm ci
npm run typecheck        # TypeScript 严格类型检查
npm run check:data       # 配置表结构与不变量自检
npm test                 # Vitest 单元/集成测试（tests/unit）
npm run sim              # 机器人跑完冒险 50 关（固定种子）
npm run sim:endless -- 30  # 无尽 8 种子 × 30 波稳定性
npm run build            # 产物输出到 dist/（含 404.html 兜底）
npm run test:e2e         # 三浏览器 + 移动端端到端验收（自动生成 docs/e2e-report.md）
npm run verify           # test + build + e2e 一键验收
```

## 1. 自动化测试总览

| 层级 | 工具 | 结果 | 覆盖重点 |
| --- | --- | --- | --- |
| 类型检查 | `tsc --noEmit` | ✅ 通过 | 源码 + 单元测试 + Vite 配置严格类型 |
| 配置自检 | `scripts/check-data.ts` | ✅ 50 关 0 问题 | 卡组/卡槽/必选/推荐、波次预算、僵尸 id 与行号、引导僵尸、教学文案、机制答案位、解谜配置 |
| 单元/集成 | Vitest（5 个文件 108 项） | ✅ 108/108 | 配置表、核心机制、四类模式规则、存档迁移、50 关可通、迷你/解谜可通、无尽 8 种子 30 波 |
| 端到端 | Playwright（Chromium/Firefox/WebKit 桌面 + Android Chrome/iPhone WebKit 移动端） | ✅ 269/269 | 加载、子路径、404 兜底、主流程、暂停/失焦/重开、结算写档、刷新恢复、`#/play` 刷新与未知 hash 兜底、设置/语言/导出导入/清档、迷你/解谜、无尽续玩、移动端触屏 |
| 线上站点 | GitHub Pages 实际部署地址（Chromium 桌面 + 移动仿真） | ✅ 34/34 | 线上资源 200、`./assets/` 相对路径、战中刷新回主菜单、深层路径 404 兜底无额外资源 404、触屏选卡/种植/暂停/继续 |

## 2. 单元/集成测试（Vitest）

```
tests/unit/data.test.ts       22 项  配置表：34 植物 / 20 僵尸 / 50 关 / 预算函数 / 迷你 / 破罐者 / 我是僵尸 / 无尽波次生成
tests/unit/mechanics.test.ts  52 项  固定步长与确定性、快照回滚、checkPlacement 全部失败原因、铲子优先级、阳光经济、减速不叠加、冻结与免疫、铁栅门、磁力菇、撑竿/海豚/跳跳/高坚果、气球/三叶草/香蒲、土豆雷/樱桃/辣椒/窝瓜、玉米炮、大嘴花、地刺、墓碑、矿工、梯子、南瓜头、飞贼、巨人、割草机、胜负与教学
tests/unit/modes.test.ts      12 项  破罐者、我是僵尸、无尽引擎规则（波次、最高波次、种子确定性）
tests/unit/campaign.test.ts    7 项  冒险 50 关全通、迷你 4 关全通、破罐者 2 关全通、我是僵尸 2 关全通、无尽 8 种子 ≥30 波
tests/unit/save.test.ts       15 项  默认值、读写往返、损坏回退、配额失败、清档、v1/v2 迁移、异常值钳制、续玩校验、导出/导入与非法输入
```

关键断言：

- **配置表结构校验**：id 唯一、数值非负、`initialCooldown ≤ cooldown`、推荐卡组长度 = 卡槽且包含全部必选卡、最后一波必为大波、波次威胁 ≤ 预算上限（trim 后置条件）、关键僵尸在关卡可选卡池中有答案位、浓雾/屋顶预算系数、无尽每 5 波大波且威胁随波次递增。
- **冒险每关可通 + 答案位**：50 关在推荐卡组下由“稳健但不极限操作”的机器人逐一通关；`MECHANISM_ANSWERS` 校验每关出现的每种关键僵尸（气球/矿工/冰车/巨人/飞贼/梯子/跳跳/撑竿/海豚/铁栅门/铁桶/读报/潜水）至少有一张对应答案卡在卡组内。
- **经济模拟**：白天 95 秒 10 次天降（250 阳光）；向日葵 6s 首产 + 22s 周期；阳光菇夜间直接工作、20→60s 成长→25；白天睡觉需咖啡豆唤醒；阳光上限 9990；天降阳光对象上限 70。
- **暂停/继续/失焦/切标签页/重开/结算后状态**：引擎层验证 `outcome !== playing` 后 `step` 不再推进时间；App 层由 E2E 验证暂停按钮、暂停期间时间冻结、`blur` 自动暂停、重开归零、结算后 `ended=true` 且弹窗显示、逻辑冻结。
- **存档**：刷新恢复、v1 扁平存档与 v2 存档迁移到 v3、异常值钳制、损坏 JSON 回退默认、配额不足返回 false、导出文本含 `exportedAt/game`、导入非 JSON 抛 `INVALID_JSON`、非对象抛 `INVALID_SAVE`、清档二次确认（4 秒内）。

## 3. 配置表自检输出

```text
levels 50 issues 0
L1 {"startSun":100,"slots":2,"cards":["sunflower","peashooter"],"forced":["sunflower","peashooter"],"rec":["sunflower","peashooter"],"tutorial":5,"waves":3,"delay":20}
Summary: 50 pass, 0 fail
```

## 4. 冒险 50 关可通记录（固定种子 12345+关卡号，推荐卡组，机器人自动游玩）

| 关卡 | 名称 | 结果 | 用时 | 完成波次 | 割草机 | 击杀 | 种植 | 损失 | 备注 |
| ---: | --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 初学乍练 | ✅ 通过 | 95s | 3 | 0 | 5 | 9 | 0 |  |
| 2 | 草坪新兵 | ✅ 通过 | 109s | 3 | 0 | 6 | 10 | 0 |  |
| 3 | 路障警报 | ✅ 通过 | 141s | 4 | 0 | 5 | 15 | 1 |  |
| 4 | 撑杆惊魂 | ✅ 通过 | 122s | 4 | 2 | 6 | 13 | 4 |  |
| 5 | 铁桶初现 | ✅ 通过 | 167s | 4 | 2 | 5 | 16 | 3 |  |
| 6 | 读报先生 | ✅ 通过 | 134s | 4 | 0 | 5 | 15 | 0 |  |
| 7 | 铁栅难关 | ✅ 通过 | 170s | 4 | 1 | 5 | 19 | 7 |  |
| 8 | 铁桶冲锋 | ✅ 通过 | 198s | 4 | 2 | 4 | 19 | 10 |  |
| 9 | 暮色前奏 | ✅ 通过 | 164s | 4 | 1 | 4 | 18 | 4 |  |
| 10 | 庭院守卫战 | ✅ 通过 | 226s | 6 | 1 | 6 | 24 | 8 |  |
| 11 | 月下初战 | ✅ 通过 | 164s | 4 | 2 | 10 | 14 | 3 |  |
| 12 | 夜色渐浓 | ✅ 通过 | 162s | 4 | 2 | 7 | 12 | 3 |  |
| 13 | 报纸与铁桶 | ✅ 通过 | 194s | 4 | 3 | 5 | 17 | 8 |  |
| 14 | 铁门夜袭 | ✅ 通过 | 191s | 4 | 1 | 6 | 16 | 3 |  |
| 15 | 矿工地道 | ✅ 通过 | 194s | 4 | 3 | 3 | 19 | 12 |  |
| 16 | 跳跳惊魂 | ✅ 通过 | 200s | 4 | 1 | 6 | 16 | 3 |  |
| 17 | 冰车压境 | ✅ 通过 | 174s | 4 | 3 | 5 | 17 | 12 |  |
| 18 | 气球夜航 | ✅ 通过 | 170s | 4 | 1 | 7 | 13 | 2 |  |
| 19 | 群尸乱舞 | ✅ 通过 | 183s | 5 | 2 | 10 | 14 | 2 |  |
| 20 | 夜幕巨人 | ✅ 通过 | 274s | 7 | 2 | 11 | 25 | 10 |  |
| 21 | 泳池初体验 | ✅ 通过 | 180s | 4 | 1 | 12 | 19 | 2 |  |
| 22 | 水下来客 | ✅ 通过 | 183s | 5 | 3 | 14 | 22 | 7 |  |
| 23 | 海豚骑士 | ✅ 通过 | 177s | 4 | 2 | 13 | 24 | 6 |  |
| 24 | 铁桶与铁门 | ✅ 通过 | 212s | 5 | 2 | 8 | 26 | 7 |  |
| 25 | 南瓜防护 | ✅ 通过 | 218s | 5 | 2 | 11 | 24 | 6 |  |
| 26 | 冰车与气球 | ✅ 通过 | 200s | 5 | 3 | 8 | 22 | 9 |  |
| 27 | 橄榄球泳将 | ✅ 通过 | 181s | 5 | 1 | 9 | 21 | 5 |  |
| 28 | 巨人登场 | ✅ 通过 | 206s | 6 | 0 | 15 | 24 | 2 |  |
| 29 | 泳池大混战 | ✅ 通过 | 226s | 6 | 1 | 11 | 19 | 2 |  |
| 30 | 泳池守卫战 | ✅ 通过 | 260s | 8 | 1 | 15 | 18 | 0 |  |
| 31 | 迷雾初现 | ✅ 通过 | 174s | 4 | 2 | 10 | 16 | 5 |  |
| 32 | 雾中气球 | ✅ 通过 | 191s | 5 | 1 | 7 | 15 | 3 |  |
| 33 | 地道与跳杆 | ✅ 通过 | 229s | 5 | 1 | 6 | 18 | 5 |  |
| 34 | 雾里铁门 | ✅ 通过 | 203s | 5 | 3 | 7 | 19 | 8 |  |
| 35 | 雾夜冲锋 | ✅ 通过 | 244s | 5 | 3 | 9 | 22 | 11 |  |
| 36 | 冰车矿工 | ✅ 通过 | 226s | 5 | 3 | 6 | 20 | 13 |  |
| 37 | 巨人与飞贼 | ✅ 通过 | 206s | 6 | 2 | 8 | 18 | 8 |  |
| 38 | 雾中乱流 | ✅ 通过 | 243s | 5 | 2 | 10 | 22 | 10 |  |
| 39 | 迷雾群像 | ✅ 通过 | 249s | 6 | 1 | 13 | 22 | 5 |  |
| 40 | 迷雾守卫战 | ✅ 通过 | 298s | 7 | 4 | 14 | 28 | 15 |  |
| 41 | 屋顶初战 | ✅ 通过 | 228s | 4 | 2 | 12 | 44 | 14 |  |
| 42 | 玉米加农炮 | ✅ 通过 | 221s | 5 | 0 | 10 | 34 | 3 |  |
| 43 | 西瓜风暴 | ✅ 通过 | 206s | 5 | 1 | 8 | 37 | 11 |  |
| 44 | 梯子与跳杆 | ✅ 通过 | 219s | 5 | 4 | 9 | 40 | 26 |  |
| 45 | 屋顶冰车 | ✅ 通过 | 228s | 5 | 1 | 8 | 38 | 12 |  |
| 46 | 屋顶气球 | ✅ 通过 | 209s | 5 | 4 | 11 | 37 | 17 |  |
| 47 | 屋顶巨人 | ✅ 通过 | 280s | 6 | 3 | 9 | 52 | 31 |  |
| 48 | 屋顶大混战 | ✅ 通过 | 278s | 6 | 0 | 10 | 50 | 17 |  |
| 49 | 屋顶双雄 | ✅ 通过 | 290s | 6 | 2 | 12 | 50 | 24 |  |
| 50 | 屋顶终局 | ✅ 通过 | 310s | 8 | 2 | 19 | 58 | 37 |  |

汇总：**50 通过 / 0 失败**。

同一次模拟还覆盖：

```text
PASS MINI gardenRush t=173 wave=6 mowers=2 kills=10
PASS MINI nightSiege  t=181 wave=7 mowers=4 kills=9
PASS MINI roofBlitz   t=200 wave=6 mowers=3 kills=10
PASS MINI poolParty   t=194 wave=6 mowers=2 kills=9
Summary: 50 pass, 0 fail → 迷你游戏 4/4 通过
vase-day    PASS vases 145.7 {"kills":4,"sunCollected":0,"plantsPlanted":6,"plantsLost":3,"time":145.65...}
vase-night  PASS vases 131.0 {"kills":6,"sunCollected":0,"plantsPlanted":8,"plantsLost":3,"time":131.03...}
iz-day      PASS brains 66.7 placed 7 / 7  brains 全部吃掉
iz-night    PASS brains 112.7 placed 5 / 5  brains 全部吃掉
```

## 5. 生存无尽稳定性记录

### 5.1 8 个种子 × 第 30 波（`npm run sim:endless -- 30`，最长 6000 秒模拟时间，默认卡组）

```text
seed=1 bestWave=30 reason=running t=840 mowers=1 kills=167 lost=17
seed=2 bestWave=30 reason=running t=842 mowers=2 kills=151 lost=24
seed=3 bestWave=30 reason=running t=836 mowers=0 kills=165 lost=11
seed=4 bestWave=30 reason=running t=842 mowers=0 kills=145 lost=10
seed=5 bestWave=30 reason=running t=836 mowers=1 kills=149 lost=13
seed=42 bestWave=30 reason=running t=836 mowers=0 kills=152 lost=10
seed=777 bestWave=30 reason=running t=839 mowers=1 kills=146 lost=12
seed=20240601 bestWave=30 reason=running t=842 mowers=1 kills=149 lost=12
avg=30.0 min=30
```

### 5.2 同样 8 个种子 × 第 50 波上限、6000 秒长跑（验证 80+ 波仍不崩溃、不抛异常）

```text
seed=1 bestWave=87 reason=running t=6000 mowers=2 kills=1443 lost=103
seed=2 bestWave=88 reason=running t=6000 mowers=2 kills=1458 lost=118
seed=3 bestWave=88 reason=running t=6000 mowers=0 kills=1444 lost=89
seed=4 bestWave=88 reason=running t=6000 mowers=0 kills=1435 lost=94
seed=5 bestWave=88 reason=running t=6000 mowers=1 kills=1443 lost=81
seed=42 bestWave=88 reason=running t=6000 mowers=0 kills=1442 lost=85
seed=777 bestWave=87 reason=running t=6000 mowers=2 kills=1427 lost=84
seed=20240601 bestWave=88 reason=running t=6000 mowers=1 kills=1444 lost=92
avg=87.8 min=87
```

结论：无尽波次由种子确定性生成，威胁预算随波次平滑递增；8 个种子（含 777、20240601 等极端值）全部稳定越过 30 波并跑到 87–88 波，期间无异常、无对象数量爆炸（阳光上限 70、粒子上限、同屏僵尸上限 26、生成队列受 maxAlive 节流）。

## 6. 端到端（E2E）验收

完整逐项结果与截图见 [docs/e2e-report.md](e2e-report.md) 与 `docs/screenshots/`。摘要：

| 环境 | 套件 | 结果 |
| --- | --- | --- |
| 静态站点（Node 抓取） | 子路径 `/ZWDZJS/` 资源全 200、无 `/assets/` 绝对路径、404 兜底、体积受控 | ✅ 7/7 |
| Chromium 桌面 | 冒险主流程、设置与存档、迷你/解谜、无尽 | ✅ 全通过 |
| Firefox 桌面 | 同上 | ✅ 全通过 |
| WebKit 桌面（Safari 内核） | 同上 | ✅ 全通过 |
| Android Chrome（触屏横屏 844×390 + 竖屏 390×844） | 竖屏提示覆盖全屏、横屏触屏选卡/种植/暂停 | ✅ 全通过 |
| iPhone Safari（WebKit，触屏） | 同上 | ✅ 全通过 |

所有浏览器流程均要求：控制台 error = 0、`pageerror` = 0、失败请求 = 0、HTTP ≥400 = 0。

**线上部署验收**：推送后 GitHub Actions `Deploy to GitHub Pages` 成功完成，对 `https://buleblueqwq.github.io/ZWDZJS/` 实测 34 项全部通过（见上表）。线上验收额外发现并修复了两个本地 E2E 未覆盖的问题，随后均补了回归用例并重新部署验证：

1. 战斗中刷新（首次加载 hash 为 `#/play` 且无战斗上下文）或首次加载未知 hash 时会停在加载界面：`replace()` 内部再次调用 `onRoute()` 被 loading 守卫拦截，且 `replaceState` 不触发 `hashchange`；现已让 `replace()` 在 loading 阶段跳过守卫。
2. 深层未知路径的 `404.html` 原先是注入脚本的 `index.html`，浏览器预加载扫描器会先按深层目录请求 `./assets/*` 造成额外 404；现改为不引用任何外部资源的极简跳转页。

## 7. 已知限制与未覆盖项

- 机器人验证的是“策略上可通”，不等价于人类手感；数值平衡以稳健机器人为下限，人类玩家有更大操作空间。
- 60fps 与低端自动降级（连续两个 2.5 秒窗口 <40fps → high→medium→low 并写入存档）在无头浏览器中无法反映真实 GPU 帧率，未做量化断言；画质档位（DPR 上限、粒子/简化阳光/半分辨率雾层）在渲染层实现并可在设置中手动切换。
- Chrome/Edge 共用 Chromium 内核，E2E 以 Chromium 代表；Safari 以 WebKit + iPhone 设备仿真代表，未在实体手机上测试。
- 首屏“资源加载进度/失败重试”针对程序化精灵预热阶段（分片绘制、失败占位与重试按钮）；本项目不加载外部图片/音频资源，因此没有网络资源 404 场景。
- 像素级视觉回归未纳入自动化；通过 `docs/screenshots/` 截图人工复核。
