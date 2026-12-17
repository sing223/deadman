# 庄园夜宴（Manor Gala · Showstopper 扩展）关卡验收记录

2026-12-15 · 分支 `feat/manor-showstopper`（基于 `feat/manor-gala` `3f3351f`）· 关卡 `manor-gala`（64 m × 64 m 双层内外景庄园晚宴 · 21 个可交互机关 · 18 个功能区域 · 8 条 S 级无波及路线）· 规则沿用 60 Hz 确定性仿真与因果 DAG 评级体系。依据 [原技术方案 §2.2、§4.1](死神来了3D体素解谜游戏_策划与技术方案.md) 并参照 [M2 验收标准](M2.md)。可独立运行的单文件版见 [DeadMan-M2.html](dist/DeadMan-M2.html)（支持顶部与设置内双向切换「庄园夜宴 ↔ 街角工地与咖啡馆」，并上线双关卡内嵌关卡编辑器）。

## 一、沉淀至 `simCore.ts` 的 3 大通用底层系统

1. **生理 / 社交异常状态（`P2B`，优先级介于 `P2` 职业响应与 `P3` 调查之间）**：
   - 在 [src/simInterface.ts](src/simInterface.ts) 与 [src/simCore.ts](src/simCore.ts) 中新增通用 `ActorCondition`（`sick` 腹痛前往孤立洗手间、`soiled` 礼服被泼脏前往清理区），提供 `applyCondition()` 与 `stepCondition()` 钩子，严格遵守优先级抢占与结束后原日程复原语义，并为停靠点补充 `facePos` 定向朝向支持。
   - 在 [src/rig.ts](src/rig.ts) 中新增 4 套完全可逆的存活期体素动作：`sick`（捂腹弯腰）、`soiled`（低头拍拭衣襟）、`look_up`（仰望夜空烟花）与 `lean`（双手倚栏观景），共 **13 套**动作通过可逆性回归校验。
2. **全图阶段事件（Global Phase / Escalation）**：
   - 在 [src/simCore.ts](src/simCore.ts) 中实现 `GlobalPhaseDef` / `ActiveGlobalPhase`、`triggerPhase()`、`stepPhase()`、`getEffectiveLosRange()`、`getEffectiveSpeed()` 与 `getPhaseCause()`，支持定时阶段（`FIREWORKS`，1500 步 / 25s）与永久升级阶段（`VIP_EVAC`），可动态覆盖一批 NPC 的日程、动作、朝向、移速与 `losScale` 视野系数，并允许预约系统将阶段 ID 作为 `phase_start` / `phase_end` 事件源。
   - 在 [src/blockUi.ts](src/blockUi.ts) 与 [src/style.css](src/style.css) 中新增顶部居中**全局阶段横幅（`#phase-banner`）**，实时展示当前阶段名称与剩余倒计时（特写播放期间自动避让隐藏）。
3. **死神视野轻量「机会线索气泡（Mission Stories 雏形）」**：
   - 在 [src/simCore.ts](src/simCore.ts) 中实现 `getOpportunityClue(kind, targetId)`（按当前阶段优先匹配、消费前置后自动隐藏），在 [src/manor.json](src/manor.json) 配置 13 条上下文线索。
   - 开启死神视野（`Tab` 或视野按钮）悬停关键机关光圈时在 `#device-tip` 内附带一条线索提示；悬停场景 3D 角色或角色标签时弹出 `#clue-bubble` 机会线索气泡，点击角色在右侧面板内亦展示 `.clue-card`。

## 二、庄园夜宴《精彩表演》空间改建与实机打磨

1. **正门柱廊屋顶 → 「2F 外挑观景大露台（`Z_2F_TERRACE`）」与松动石栏双杀（`TERRACE_RAIL`）**：
   - 拆除原正门三角装饰屋顶，扩建 `16m × 5m`（`X ∈ [-8, 8], Z ∈ [1.5, 6.5], Y = 4.2`）外挑大理石观景露台，由 6 根落地古典白柱承托，2F 南廊外墙开辟内开式法式玻璃双开门连通。
   - 去除露台花车，改为由固定栓松动触发的中央**露台松动石栏（`TERRACE_RAIL`）**：【烟花高潮期】时 `T2` 步至露台前沿以 `lean` 动作倚栏观景、`T1` 与迎宾/保安面向东南方烟花发射坪（`[25.3, 0, 14.3]`）仰望夜空；点击 `TERRACE_RAIL` 后石栏松动外倾坍塌，`T2` 头朝下翻出露台精准砸中正下方红毯的 `T1`，与吊灯砸 T 台、2F 东观礼台撞坠构成互不冲突的 3 处立体坠落点。
2. **清理东南角松林 → 「烟花发射坪 & 控制台（`Z_FIREWORKS` / `FIREWORKS_CONSOLE`）」**：
   - 清理东南角松树建成石砌烟花发射坪、双排彩色迫击炮架与烟花控制台（`[23.5, 0, 14.5]`），在 [src/manorEffects.ts](src/manorEffects.ts) 复用 1536 槽零 GC 粒子池实现 3D 夜空升空尾迹与多色球形烟花绽放，触发后 `G1/G2` 抬头分神（`losScale = 0.45`）。
3. **1F 西南外墙外扩 → 「VIP 独立洗手间（`Z_RESTROOM`）」统一屋顶透视与滑倒马桶溺亡（`drown`）**：
   - 在西外墙 1F 开辟拱形通道，外贴建 `X ∈ [-22, -16], Z ∈ [-12.6, -7.4]` 封闭 VIP 独立洗手间，配与主建筑完全一致的**深蓝板岩屋顶**（并入 `roofGroup`）与**随视角自动切隐外墙**（`REST_N`/`REST_S`/`REST_W` 并入 `exteriorWalls`），外景视角密封完整，缩放进内景或播放特写时自动掀顶切墙呈现内部黑白棋盘地砖、胡桃木洗手池与敞口充水瓷马桶。
   - 击杀机关调整为**洗手池水阀（`RESTROOM_TRAP`）**：开启后洗手池放水溢出湿滑地面，`T1` 踩滑摔向马桶沿撞晕并头浸入马桶水面内持续冒水泡溺亡（`drown`），帽子与眼镜同步飞脱。
4. **后台备餐台整合（`EMETIC_VALVE` + `WINE_SPILL`）与幕后音响台（`STAGE_CONSOLE`）**：
   - 移除后台红酒桶与独立香槟滴漏架，将**香槟酒杯托盘**、**桌面清洗剂（`EMETIC_VALVE`）**与**后台备餐水池（`WINE_SPILL`）**统一整合至北墙不锈钢备餐桌面（`PREP_COUNTER`）：点击清洗剂瓶向侧边倾倒滴入香槟杯（`W1` 至 `N_PREP_CHAMPAGNE` 端酒送给 `T1` 诱发腹痛），拧开桌面洗手池水阀放水溢出令经过者踩滑冲向冰雕圆锯。
   - 将**舞台灯光音响台（`STAGE_CONSOLE`）**移至红毯幕后（`[5.8, 0, -20.2]`，位于红丝绒幕布北侧），触发后令经过或位于 `Z_STAGE` 的目标驻留重拍 +6 秒（360 步）；第二次拉响 `GARDEN_ALARM` 触发永久**【VIP 紧急撤离期（`VIP_EVAC`）】**，`G1/G2` 护送 `T1/T2` 南撤至贵宾车道复用 `GATE_OVERRIDE` / `GATE_OIL` 完成车队伏击双杀。
5. **前院统一古典方砖、控制室加顶与意向视野专属导线**：
   - 前院地板改建为沿西侧凉亭西外边线（`X = -20.6`）至东侧保安亭东外边线（`X = +21.9`）的**统一古典棋盘方砖广场**（移除锯齿星形广场与零碎步道补丁），为庄园外水电控制室加装与主建筑同款的**深蓝板岩四坡屋顶**（并入 `roofGroup`，内景时同步掀顶可见阀门与配电箱）。
   - 室内地埋线槽与前院喷泉水管/供电线槽均移至 `floor1Solid` / `gardenSolid` 实例化尾部切片，**正常视野完全隐藏，仅在死神/意向视野（`Tab`）下清晰显露**（0 额外 DrawCall）。

## 三、历史修订 2 建筑基线保留（零退化）

- 全路网无穿模保障升级至 **86 条路网边 × 全部实景/家具/新造景碰撞盒 + 全 8 路线动态角色扫掠 = 0 碰撞**（[tests/manor.test.ts](tests/manor.test.ts) 永久校验）。
- 完整保留 2F 落地清洁车、2F 天花板桁架吊灯绞盘/保险销（`y = 7.55 m`）、后台不锈钢冰雕工作台、庄园外独立水电控制室、双向地图切换与双关卡内嵌编辑器。

## 四、§4.1 七类致死表现与解剖观察点

| 死亡类型 | 标准画质实装及观察点 |
| --- | --- |
| 露台/观礼台撞坠 (`fall_smash`) | 2F 东观礼台清洁车（木栏碎裂）或 2F 前外挑露台松动石栏（石栏松动外倾坍塌、雪茄与墨镜飞脱），目标头朝下坠地碎裂；前露台支持精准砸中下方正门红毯仰望目标触发空中双杀。 |
| 洗手间滑倒溺亡 (`drown`) | 1F 独立 VIP 洗手间洗手池溢水湿滑地面，目标踩滑摔向瓷马桶撞晕、胸腹俯搭桶沿头部浸入蓝色水面内伴随连续水泡与配饰飞脱（特写自动切顶切南墙）。 |
| 玻璃斩首 (`decapitate`) | 西廊壁灯坠落切开颈部（颈椎块 + 动脉口 + 脉动血柱），头颅沿屏风西侧净空滚向香槟酒廊成为可目击刺激源。 |
| 圆锯腰斩 (`bisect`) | 后台备餐桌面洗手池放水溢出，经过者踩滑冲向不锈钢冰雕工作台圆锯，腰部上下分离露出脊柱与内脏断面及六节球关节肠链。 |
| 高压触电 (`electrocute`) | 标准画质启用 **12 Hz 高反差 X 光频闪**（原貌 ↔ 漆黑剪影 + 高亮白色 9 部位骨架 + 峰值电弧），支持喷泉与东西酒廊；开启「简化演出」自动降级为防光敏平滑渐变。 |
| 燃气爆炸 (`explode`) | 露台燃气阀遇雪茄或烤炉瞬爆，全部 8 处关节解离，9 大解剖部位与配饰径向抛飞，附带热浪冲击波环与焦痕。 |
| 撞击压碎 (`crush`) | 2F 天花板桁架吊灯砸落红毯 T 台、VIP 撤离车道车队放行撞击，或前露台空中坠落体砸中下方仰望者，伴随体素碎片与配饰飞脱。 |

## 五、自动化测试与 M2 标准回归验收

全部 **88 项**单元测试（`npm.cmd test`）及 **3 套** Playwright 离线浏览器端到端套件（`test:manor`、`test:m2`、`test:ext`）均在单文件离线构建 [dist/DeadMan-M2.html](dist/DeadMan-M2.html) 上零错误、零控制台警告通过：

| 套件 / 维度 | 对应脚本 | 实测结果摘要 |
| --- | --- | --- |
| M1A/M1B 回归 | [sim.test.ts](tests/sim.test.ts)、[voxel.test.ts](tests/voxel.test.ts) | 10/10 通过，原有规则与 VOX 交接零回归 |
| M2 街区与扩展回归 | [block.test.ts](tests/block.test.ts)、[extensions.test.ts](tests/extensions.test.ts) | 17/17 通过，AT-12 至 AT-17、四类物理原语与编辑器校验零回归 |
| 通用底层三大系统 | [systems.test.ts](tests/systems.test.ts) | 14/14 通过：`P2B` `sick`/`soiled` 优先级与复原、全局阶段覆盖/抢占/P2 延迟交接、`phase_start` 事件触发、线索阶段优先与消费隐藏 |
| §4.1 解剖、13 动作与溺亡 | [anatomy.test.ts](tests/anatomy.test.ts) | 13/13 通过：3D 中庭 LOS、4 套 `.vox`、13 种动作（含 `lean`/`sick`/`soiled`/`look_up`）可逆性、2F 拖把、配饰刚体飞脱复原、12 Hz X 光频闪、`explode`、`fall_smash` 与 `drown` |
| 庄园仿真、无穿模与 8 路线 | [manor.test.ts](tests/manor.test.ts) | 34/34 通过：4 类 P2 职守链、烟花朝向与松栏坍塌、备餐台下毒与洗手间溺亡孤立、污渍/舞台延留/二次警报撤离、**A–H 全 8 条路线全 S / 0 波及**、**86 条路网边 × 全部实景/新造景 0 碰撞**、编辑器基线校验 |
| 庄园离线版浏览器 E2E | [manorBrowser.mjs](tests/manorBrowser.mjs) (`npm.cmd run test:manor`) | Edge `159.0.4402.55` **PASS**（0 错误/警告）：21 机关光圈全悬停可点、意向视野导线显隐切换、机会线索气泡与角色面板卡片、静态 DrawCall 外景 `23` / 2F `21` / 1F `16` / 正视 `24`（均 ≤ 24 预算）；**A–H 8 条路线 × 2 轮 16 局全 S / 0 波及**、重置后显存稳定 `[105, 4]`；双向切图与庄园内嵌编辑器全通过 |
| M2 街区离线版回归 | [blockBrowser.mjs](tests/blockBrowser.mjs) (`npm.cmd run test:m2`) | Edge `159.0.4402.55` **PASS**（0 错误/警告）：13 人、`staticCalls=22`、A/B/C/D 全 S、1920×1080 实测约 **120 FPS / >50ms 0 帧**、10 次重试稳定 `[71, 10]` |
| 编辑器与混沌局回归 | [extensionsBrowser.mjs](tests/extensionsBrowser.mjs) (`npm.cmd run test:ext`) | Edge `159.0.4402.55` **PASS**：`?editor=1`（`nodes=35, primitives=1, los=true`）与混沌随机种子局（`halos=13`）零回归 |

## 六、八条 S 级通关路线精确步号（`npm.cmd run record:manor`）

| 路线 | 开局预约输入 | 关键步号与结局 | 评级 |
| --- | --- | --- | --- |
| **A · 观礼台撞坠 → 东廊喷淋触电** | `CART_2F_CLEAN`（`T1→Z_2F_BALCONY` +1.5s）、`MAIN_BREAKER`（`T2:panic_spread` +2.2s） | `t=2500` `T1` `fall_smash` → `t=2505` `W2` 撞翻 `CART_E` → `t=2541` 喷淋 → `t=2664` `T2` 恐慌 → `t=2842` `T2` `electrocute` | **S / 0 波及** |
| **B · 玻璃斩首 → 滚头惊客 → 香槟触电** | `GLASS_SCONCE`（`T2→Z_WEST_GLASS` +0.4s）、`MAIN_BREAKER`（`T1:panic_spread` +1.1s） | `t=887` `T2` `decapitate` → 滚头越屏风惊动 `P1/W1` → `t=919` 撞翻 `CART_W` → `t=983` `T1` 恐慌 → `t=1097` `T1` `electrocute` | **S / 0 波及** |
| **C · 车祸改道 → 警铃调离 → 雪茄引爆** | `GATE_OIL`（`T1→Z_CART_W_SPILL`）、`GARDEN_ALARM`（`GATE_OIL:crash_block` +5.0s）、`GAS_VALVE`（`T1→Z_GAS_TERRACE`） | `t=3706` 车祸封路（`D1` 处置）→ `t=3843` `T1` 经西花园拱门改道 → `t=4012` 警铃调离 `G1/G2` → `t=4631` `T1 & T2` 双杀 `explode` | **S / 0 波及** |
| **D · 控制室双开喷泉触电 → 后台冰雕圆锯** | `FOUNTAIN_VALVE`（`T1→Z_FOUNTAIN`）、`GARDEN_POWER`（`FOUNTAIN_VALVE:activated` +0.2s）、`SAW_GUARD`（0s）、`WINE_SPILL`（13.0s） | `t=438` `T1` 于喷泉外环溢水区 `electrocute` → `t=1046` `C1` 拖干 → `t=1127` `T2` 于冰雕工作台 `bisect` | **S / 0 波及** |
| **E · 调离保安 → 吊顶绞盘双杀** | `GARDEN_ALARM`（1.0s）、`CHANDELIER_PIN`（0s）、`CHANDELIER_DROP`（`T2→Z_STAGE`） | `t=66` 调离 `G1/G2` → 2F 天花板桁架拔销放灯 → `t=1485` `T1 & T2` 红毯中心双杀 `crush` | **S / 0 波及** |
| **F · 烟花高潮 → 露台松栏坍塌空中双杀** | `FIREWORKS_CONSOLE`（0s）、`TERRACE_RAIL`（`T2→Z_2F_TERRACE` +1.5s） | `t=12` 启动【烟花高潮期】→ `t=611` `T2` 登 2F 露台倚栏观烟花、`T1` 面向东南烟花仰望 → `t=713` `TERRACE_RAIL` 松栏坍塌，`T2` `fall_smash` 砸中 `T1` `crush` 双杀 | **S / 0 波及** |
| **G · 桌面清洗剂 → 腹痛洗手间溺亡 + 冰雕圆锯** | `EMETIC_VALVE`（0s）、`RESTROOM_TRAP`（`T1→Z_RESTROOM` +1.0s）、`SAW_GUARD`（0s）、`WINE_SPILL`（13.0s） | `t=12` 桌面清洗剂倾倒入香槟 → `t=718` `W1` 端取备餐台香槟 → `t=1127` `T2` `bisect` → `t=1452` `T1` 饮酒 `sick` → `t=2028` 独入 VIP 洗手间 → `t=2100` `T1` 零目击 `drown` | **S / 0 波及** |
| **H · 二次警报 VIP 撤离 → 贵宾车道车队伏击** | `GARDEN_ALARM`（0s）、`GARDEN_ALARM`（12.0s）、`GATE_OVERRIDE`（`T2→Z_GATE_ROAD`） | `t=726` 二次警报启动【VIP 紧急撤离期】→ `G1/G2` 护送目标南撤至贵宾车道 → `t=1493` `T1 & T2` 斑马线车队双杀 `crush` | **S / 0 波及** |

## 七、复测命令

```powershell
npm.cmd test
npm.cmd run record:manor
npm.cmd run record:m2
npm.cmd run build
npm.cmd run test:manor
npm.cmd run test:m2
npm.cmd run test:ext
```
