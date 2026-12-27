# 在线联机三国杀 — 模块架构与文件结构规划书

> 本文档对应已确认的 **V1 方案**：Web 端（PC + 手机横屏）、前后端一体化 Node.js + WebSocket 单服务公网部署、2~8 人可扩展底层引擎、V1 首发 **1v1 单将快速对决** + **军争篇完整牌堆（~160 张）** + **18 名手杀高爆明星混搭武将** + **实用规则 AI / 托管** + **手杀风极简纯牌桌 & 本地自定义素材覆盖**。

---

## 1. 总体架构与核心原则

### 1.1 技术选型（低开发成本 + 零重构扩展）

| 层级 | 推荐选型 | 选型理由 |
| :--- | :--- | :--- |
| **工程组织** | `pnpm workspaces`（单仓四包） | 前后端共享 TypeScript 类型与协议，一套脚本构建成单进程产物 |
| **规则引擎** | 纯 TypeScript（零外部运行时依赖） | 无 DOM / 无 Socket 耦合，Vitest 可 1 秒跑完数百场模拟与回归测试 |
| **服务端** | Node.js 20 + `Fastify`（或 `Express`）+ `ws` / `Socket.IO` | 单端口同时托管静态网页与 WebSocket，纯内存房间零数据库，易上云 |
| **前端** | React 19 + Vite + TypeScript + Tailwind CSS + Zustand | 开发效率最高，CSS Grid/Flex + 轻量动效即可还原手杀横屏牌桌 |
| **音效与素材** | Web Audio API 合成基础音效 + 服务端静态目录自动扫描 | 开箱即有视听反馈，放入本地立绘/配音文件无需改代码自动替换 |
| **测试与部署** | Vitest（引擎单测）+ Multi-stage `Dockerfile` | 单镜像直推 Render / Zeabur / Railway / 轻量云服务器，网址点开即玩 |

### 1.2 系统分层与数据流

```mermaid
flowchart LR
    subgraph Client["前端 Client (React + Tailwind + Zustand)"]
        Lobby["极简大厅 (昵称/建房/链接直进)"]
        Table["手杀横屏牌桌 (座位环/手牌/技能/动画)"]
        Asset["资源加载器 (自定义立绘配音 + 默认回退)"]
    end

    subgraph Server["一体服务端 Server (Node.js + WebSocket)"]
        Static["静态资源 + 自定义素材清单 /assets/manifest.json"]
        RoomMgr["房间与会话管理 (房间号/断线重连/心跳)"]
        Adapter["SocketAdapter / AiAdapter (统一交互桥接)"]
    end

    subgraph Engine["纯规则引擎 Engine (Headless TS)"]
        Loop["异步协程主循环 (Turn/Phase/Event)"]
        Trig["无名杀式 Trigger + Modifier 注册表"]
        Modes["2~8人模式插件 (V1: 1v1 / 后续: 斗地主/2v2/身份)"]
        Cards["军争160张牌库 + 18武将插件"]
        Projector["视野脱敏 Projector (防作弊裁剪)"]
        AI["规则启发式 AI (练手/补位/托管)"]
    end

    Client <-->|"WSS JSON 消息 (动作/询问/脱敏快照)"| RoomMgr
    Client -->|"HTTP 加载 SPA 与素材"| Static
    RoomMgr --> Adapter
    Adapter <-->|"ask(playerId, prompt)"| Loop
    Loop <--> Trig
    Loop <--> Modes
    Loop <--> Cards
    Loop --> Projector
    Projector -->|"按玩家裁剪后的视图"| RoomMgr
    Adapter <--> AI
```

> [!IMPORTANT]
> **最关键的一条架构红线**：`packages/engine` 严禁依赖 React、浏览器 API 或 WebSocket。引擎只通过抽象接口 `InteractionPort.ask(playerId, request)` 向外部索要决策——真人走 WebSocket，AI / 托管走启发式求解器，自动化测试走脚本桩。这让「单人打 AI」「超时托管」「断线重连」「18 武将复杂结算回归测试」天然共享同一套代码路径。

---

## 2. 完整目录与文件结构规划

```text
sanguosha-online/
├── package.json                        # 根脚本: dev / build / test / start
├── pnpm-workspace.yaml                 # workspaces: ["packages/*"]
├── tsconfig.base.json                  # 共享 TS 编译配置 (strict: true)
├── Dockerfile                          # 多阶段构建：前端+服务端打入单镜像
├── render.yaml                         # 云平台一键部署配置示例（端口/健康检查）
├── README.md                           # 本地启动、公网部署、自定义立绘/配音放置指南
│
├── assets/                             # 运行时外部素材目录（不强耦合打包，支持热放）
│   └── custom/
│       ├── generals/                   # 放入 <generalId>.png/.jpg/.webp 自动替换立绘
│       │   └── README.txt              # 列出 18 武将 ID 命名对照表
│       └── audio/                      # 放入 <generalId>_<skillId>_1.mp3 等自动替换语音
│           └── README.txt
│
└── packages/
    ├── shared/                         # 【包 1】前后端共享协议、枚举与静态元数据
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       ├── index.ts
    │       ├── types/
    │       │   ├── card.ts             # 花色、点数、类别、属性(火/雷)、CardDef、CardInstance
    │       │   ├── general.ts          # 势力、武将元信息(GeneralMeta)、技能展示文本
    │       │   ├── room.ts             # 房间配置(选将方式/手气卡/倒计时/模式)、座位状态
    │       │   ├── game-view.ts        # 脱敏后的客户端渲染视图(ClientGameState / PublicPlayerView)
    │       │   ├── interaction.ts      # 引擎向玩家发出的所有询问类型(Prompt)与回包(Response)
    │       │   └── fx-event.ts         # 动画与播报事件(飞牌/出杀连线/扣血/铁索/技能语音触发)
    │       └── protocol/
    │           └── ws-messages.ts      # C2S / S2C 全量 WebSocket 消息联合类型
    │
    ├── engine/                         # 【包 2】纯 TypeScript 核心规则引擎 + 武将 + 模式 + AI
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       ├── index.ts
    │       ├── core/
    │       │   ├── GameEngine.ts       # 对局总控：开局、主循环、胜负判定、AbortController
    │       │   ├── GameState.ts        # 服务端权威状态(牌堆/弃牌堆/结算区/玩家/标记/历史)
    │       │   ├── SeatRing.ts         # 2~8人环形座位、顺逆时针遍历、距离公式(含+-1马/马术)
    │       │   ├── CardPile.ts         # 牌堆洗牌、顶/底摸牌(寸目)、置顶(恃才)、统一移牌事件
    │       │   ├── EventBus.ts         # Trigger 注册与按座位顺位调度器
    │       │   ├── ModifierEngine.ts   # 无名杀式规则修饰器(攻击范围/出杀次数/手牌上限/不可响应/封技)
    │       │   ├── InteractionPort.ts  # 异步询问抽象层 + requestId 幂等锁(防并发双发)
    │       │   ├── StateProjector.ts   # 按观察者裁剪隐藏信息(防作弊核心)
    │       │   └── GameError.ts        # GameAbortedError / IllegalActionError
    │       │
    │       ├── actions/                # 原子结算管线（所有牌与技能共同调用）
    │       │   ├── turn.ts             # 准备->判定->摸牌->出牌->弃牌->结束完整回合流
    │       │   ├── card-use.ts         # 声明用牌 -> 选目标 -> 触发技 -> 无懈链 -> 结算 -> 置弃牌
    │       │   ├── card-response.ts    # 打出牌(闪/杀/改判)与转化技(ViewAs)合法性校验
    │       │   ├── nullification.ts    # 无懈可击递归嵌套询问（仅当有人有可用无懈时触发）
    │       │   ├── damage.ts           # 伤害修正管线 + 属性伤害 + 铁索连环顺位传导
    │       │   ├── hp.ts               # 体力流失、回复、濒死求桃循环、阵亡清理与奖惩
    │       │   ├── judge.ts            # 判定翻牌 -> 顺位询问改判(鬼才) -> 生效 -> 天妒收牌
    │       │   └── card-move.ts        # 统一移牌(摸/弃/交/夺/装备/武将牌上扣置)并触发失牌时机
    │       │
    │       ├── cards/                  # 军争篇完整牌堆（~160 张）
    │       │   ├── deck-junzheng.ts    # 160 张完整花色点数清单 + 牌堆工厂
    │       │   ├── basic.ts            # 杀(普/火/雷)、闪、桃、酒
    │       │   ├── tricks-normal.ts    # 过河拆桥、顺手牵羊、无中生有、决斗、借刀杀人、
    │       │   │                       # 南蛮入侵、万箭齐发、桃园结义、五谷丰登、火攻、铁索连环、无懈可击
    │       │   ├── tricks-delayed.ts   # 乐不思蜀、兵粮寸断、闪电
    │       │   ├── equips-weapon.ts    # 诸葛连弩、雌雄双股剑、青釭剑、青龙偃月刀、丈八蛇矛、
    │       │   │                       # 贯石斧、方天画戟、麒麟弓、古锭刀、朱雀羽扇、寒冰剑
    │       │   ├── equips-armor.ts     # 八卦阵、仁王盾、藤甲、白银狮子
    │       │   └── equips-horse.ts     # +1 防御马、-1 进攻马
    │       │
    │       ├── skills/                 # 无名杀式插件化技能框架
    │       │   ├── types.ts            # SkillDef (active / trigger / viewAs / modifier / locked)
    │       │   ├── registry.ts         # 全局技能与武将自动注册表
    │       │   └── helpers.ts          # 常用组合工具(摸牌/弃牌/拼点/二选一/扣置牌/标记读写)
    │       │
    │       ├── generals/               # V1 首发 18 名手杀高爆明星将（1 将 1 文件）
    │       │   ├── index.ts            # 汇总注册 18 武将
    │       │   ├── star/               # 高爆明星组（6 名）
    │       │   │   ├── jie_xusheng.ts  # 界徐盛：破军（扣置盖牌 + 增伤）
    │       │   │   ├── mou_huangzhong.ts # 谋黄忠：烈弓（花色记录 + 增伤/封闪）
    │       │   │   ├── shen_zhaoyun.ts # 神赵云：绝境 + 龙魂（4花色强化转化）
    │       │   │   ├── shen_ganning.ts # 神甘宁：魄袭（窥牌4花色弃置）+ 劫营（标记转移掠夺）
    │       │   │   ├── xuyou.ts        # 许攸：成略（阴阳切态）+ 恃才（置顶摸牌）+ 寸目（底摸）
    │       │   │   └── liuzan.ts       # 留赞：奋音（异色连摸）
    │       │   └── classic/            # 核心界/SP 组（12 名）
    │       │       ├── jie_sunquan.ts  # 界孙权：制衡
    │       │       ├── jie_huanggai.ts # 界黄盖：苦肉 + 诈降
    │       │       ├── jie_machao.ts   # 界马超：马术 + 铁骑（封非锁定技 + 判花色）
    │       │       ├── sp_zhaoyun.ts   # SP赵云：龙胆 + 冲阵
    │       │       ├── jie_caocao.ts   # 界曹操：奸雄
    │       │       ├── jie_zhangliao.ts# 界张辽：突袭
    │       │       ├── jie_guojia.ts   # 界郭嘉：天妒 + 遗计
    │       │       ├── jie_simayi.ts   # 界司马懿：反馈 + 鬼才
    │       │       ├── jie_lvbu.ts     # 界吕布：无双 + 利驭
    │       │       ├── jie_guanyu.ts   # 界关羽：武圣 + 义绝
    │       │       ├── jie_zhouyu.ts   # 界周瑜：英姿 + 反间
    │       │       └── jie_sunshangxiang.ts # 界孙尚香：结姻 + 枭姬
    │       │
    │       ├── modes/                  # 2~8 人模式插件目录
    │       │   ├── types.ts            # GameModePlugin 统一接口
    │       │   ├── registry.ts         # 模式注册表
    │       │   ├── duel-1v1.ts         # 【V1 首发】1v1 单将快速对决（含后手补偿与手气卡）
    │       │   └── _future/            # 【预留扩展位】doudizhu-3p / rank-2v2 / identity-5to8
    │       │
    │       ├── ai/                     # 规则启发式 AI（单人练手 + 补位 + 托管共用）
    │       │   ├── HeuristicAI.ts      # 统一决策入口：按 Prompt 类型分派
    │       │   ├── card-evaluator.ts   # 出牌优先级与目标收益打分（残血桃/装备/拆顺/酒杀/AOE）
    │       │   ├── skill-heuristics.ts # 18 武将专属触发/发动策略钩子
    │       │   └── response-policy.ts  # 闪/无懈/濒死救人/弃牌保留价值评分
    │       │
    │       └── __tests__/              # 引擎核心自动化测试（无 UI/网络极速跑通）
    │           ├── combat-chain.test.ts    # 铁索传导、属性伤害、藤甲、白银狮子、古锭刀
    │           ├── nullification.test.ts   # 无懈嵌套、改判、乐/兵判定
    │           ├── generals-star.test.ts   # 界徐盛/谋黄忠/神赵云/神甘宁/许攸/留赞专项测试
    │           └── ai-fuzz.test.ts         # AI vs AI 随机跑 100 局压力测试（验死循环/卡死）
    │
    ├── server/                         # 【包 3】轻量一体化 Node.js + WebSocket 服务端
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       ├── index.ts                # HTTP + WS 同端口启动、优雅退出、/healthz
    │       ├── room/
    │       │   ├── RoomManager.ts      # 内存房间表、4~6位房间号生成、空闲超时回收
    │       │   ├── GameRoom.ts         # 单房生命周期：选座/加AI/开局/倒计时/托管切换
    │       │   └── SessionStore.ts     # localStorage token 映射，支持刷新/切后台断线重连
    │       ├── bridge/
    │       │   └── RoomInteractionBridge.ts # 将引擎 ask() 桥接到 WS + 超时定时器 + AI 托管
    │       └── assets/
    │           └── CustomAssetScanner.ts    # 启动时扫描 assets/custom 生成 /assets/manifest.json
    │
    └── client/                         # 【包 4】React 手杀风横屏前端
        ├── package.json
        ├── vite.config.ts
        ├── tailwind.config.ts
        ├── index.html
        └── src/
            ├── main.tsx
            ├── App.tsx                 # 极简路由：首页大厅 <-> 房间准备 <-> 牌桌
            ├── net/
            │   └── wsClient.ts         # 自动重连 WebSocket 客户端 + sessionToken 持久化
            ├── store/
            │   └── useGameStore.ts     # Zustand：房间状态、脱敏牌局、当前询问、动画队列
            ├── assets/
            │   ├── assetManager.ts     # 读取 manifest.json：自定义立绘/语音优先，内置自动回退
            │   └── sfxSynth.ts         # Web Audio 程序化基础音效（出杀/闪/吃桃/火焰/雷电/铁索）
            ├── pages/
            │   ├── HomePage.tsx        # 极简入口：输昵称、一键建房、输房间号加入、单人练手(VS AI)
            │   ├── RoomWaitPage.tsx    # 房间配置：选将方式(随机5选1/自由点将)、手气卡、倒计时、邀请链接、加AI
            │   └── GameTablePage.tsx   # 手杀风暗金国风横屏牌桌主界面
            └── components/
                ├── layout/
                │   ├── SeatRing.tsx    # 2~8 人响应式座位坐标表（V1 顶部居中，后续自动排 3~8 席）
                │   └── OrientationGuard.tsx # 手机竖屏时友好提示横屏游玩
                ├── board/
                │   ├── OpponentSeat.tsx     # 对手席：立绘、勾玉血条、手牌数、装备、判定、连环、扣置牌(破军)
                │   ├── CenterStage.tsx      # 牌桌中央：出牌结算区、判定翻牌、牌堆余量、技能横幅播报
                │   ├── PlayerHud.tsx        # 底部主视角：装备/判定区、个人立绘血条、托管开关、主动/转化技能栏
                │   ├── HandCardRail.tsx     # 手牌扇形/自适应排布、可选高亮、花色点数角标、选中上浮
                │   └── ActionBar.tsx        # 确认/取消/结束出牌/倒计时进度条/当前询问提示语
                ├── modals/
                │   ├── GeneralDraftModal.tsx # 随机 5 选 1 / 自由点将弹窗（带技能悬浮详情）
                │   ├── MulliganBar.tsx       # 开局免费手气卡换牌条
                │   ├── CardPickerModal.tsx   # 拆顺选牌、五谷丰登、界徐盛破军、神甘宁魄袭窥牌选牌
                │   ├── ChoiceModal.tsx       # 通用选项弹窗（反间、二选一、弃牌/摸牌分支等）
                │   └── GameOverModal.tsx     # 胜负结算 + 一键再来一局
                └── fx/
                    └── FxOverlay.tsx         # 轻量 SVG/CSS 特效层：出杀指向连线、火/雷/扣血飘字、技能台词条
```

---

## 3. 核心引擎关键设计蓝图

### 3.1 协程化交互询问与并发防重（`InteractionPort`）

三国杀的结算经常深度嵌套（例如：**A 对 B 出火杀 → 界徐盛破军扣牌 → B 出闪失败 → 触发古锭刀 + 藤甲 + 破军增伤 → B 濒死求桃 → 铁索传导给 C → C 濒死**）。用传统状态机写会迅速失控，而用 `async/await` 挂起当前调用栈会极其干净：

```ts
// packages/engine/src/core/InteractionPort.ts
export interface InteractionPort {
  ask<T extends InteractionResponse>(
    playerId: string,
    request: InteractionRequest,
    signal: AbortSignal
  ): Promise<T>;
}
```

**服务端桥接防坑机制（`RoomInteractionBridge`）**：
1. 每次 `ask()` 递增分配唯一 `requestId`，存入该房间的 `pendingRequest` 槽位。
2. 客户端收到 `PROMPT_REQUEST` 后回传 `PROMPT_RESPONSE(requestId, payload)`；服务端校验 `playerId`、`requestId` 及**合法性校验器 `validate(payload)`**，非法操作拒绝并返回错误提示，绝不信任客户端。
3. 玩家断线、开启托管或倒计时归零时，通过同一个原子 `settleOnce()` 回调把控制权交给 `HeuristicAI` 生成合法响应，彻底杜绝「超时瞬间点击确认导致双重结算」的竞态 Bug。
4. 玩家刷新或手机切后台重连时，服务端立即下发当前 `ClientGameState` 快照 + 未完成的 `pendingRequest`，无缝恢复操作。

### 3.2 18 武将高频机制 → 6 个通用引擎原语映射

避免为单个武将写硬编码 `if (general === 'xxx')`，将 18 名高爆明星将拆解到 **6 套统一原语** 上（后续加 100 名新将也全部复用）：

| 引擎原语 | 数据挂载位置 | 覆盖的 V1 代表武将与卡牌 |
| :--- | :--- | :--- |
| **1. 武将牌上扣置区 (`exile`)** | `player.exiles: { tag, cards, visibleTo }[]` | **界徐盛「破军」**（扣置至多 X 张牌，回合结束自动归还）、后续扩展神将/存牌类技 |
| **2. 作用域状态标记 (`marks` / `turnFlags`)** | `player.marks`（跨回合）<br>`turn.flags`（回合结束自动清空） | **谋黄忠「烈弓」**（记录已出现花色）、**留赞「奋音」**（上张牌颜色）、**许攸「成略/恃才」**（阴阳态/花色/已用类别）、**神甘宁「劫营」**（可转移营标记）、**界黄盖「诈降」**（失血次数） |
| **3. 规则修饰器 (`ModifierEngine`)** | 动态计算，不直接改基础字段 | **界马超「马术/铁骑」**（距离-1、封非锁定技、不可闪避）、**界关羽「武圣/义绝」**（无距离、封技）、**许攸「寸目」**（摸牌来源改为 `bottom`）、**界黄盖「诈降」**（红杀无距/强命/多刀）、**界周瑜「英姿」/神赵云「绝境」**（手牌上限修正） |
| **4. 虚拟转化牌 (`ViewAsSkill`)** | 出牌/响应阶段统一把转化牌并入合法选项 | **神赵云「龙魂」**（1~2 张同花色转化桃/火杀/无懈/闪并附强化）、**SP赵云「龙胆」**、**界关羽「武圣」**、**丈八蛇矛**、**朱雀羽扇** |
| **5. 统一移牌事件 (`moveCards`)** | 所有摸/弃/交/夺/拆/装备/扣置走单一函数 | **界孙尚香「枭姬」**（失装备摸 2）、**SP赵云「冲阵」**、**界曹操「奸雄」**、**界张辽「突袭」**、**界司马懿「反馈」**、**白银狮子**（失去装备区时回 1 血） |
| **6. 复合交互面板 (`CardPicker` / `Choice`)** | 服务端下发脱敏候选区域 | **神甘宁「魄袭」**（临时展示目标手牌并多选 4 花色）、**界周瑜「反间」**、**界郭嘉「遗计」**（分牌）、**界孙权「制衡」**、**界吕布「无双/利驭」** |

### 3.3 2~8 人模式插件化接口（零重构演进）

```ts
// packages/engine/src/modes/types.ts
export interface GameModePlugin {
  id: 'duel-1v1' | 'doudizhu-3p' | 'rank-2v2' | 'identity';
  name: string;
  minPlayers: number;
  maxPlayers: number;

  assignRoles(playerIds: string[]): Record<string, RoleId>;
  getRelation(state: GameState, viewerId: string, targetId: string): 'self' | 'ally' | 'enemy' | 'unknown';
  canSeeHand?(state: GameState, viewerId: string, targetId: string): boolean; // 2v2 队友手牌可见直接一行开启
  setupInitialState(engine: GameEngine): Promise<void>; // 1v1后手补偿 / 主公+1血 / 地主发飞扬跋扈
  runDraft(engine: GameEngine): Promise<void>;          // 选将流程：随机5选1 / 点将 / 抢地主
  onPlayerDeath(engine: GameEngine, victimId: string, killerId?: string): Promise<void>;
  checkVictory(state: GameState): VictoryResult | null;
}
```

前端 `SeatRing.tsx` 同样预置 `SEAT_LAYOUTS[2..8]` 百分比坐标表：V1 两人时对手居中于顶部，未来切到 3 人斗地主、4 人 2v2 或 8 人身份场时，前端座位排布自动按人数展开，无需改写牌桌组件。

---

## 4. 核心边界坑点与规避方案

三国杀联机项目最容易返工的 5 个坑，在设计阶段就定好铁律：

1. **无懈可击嵌套链（`nullification.ts`）**
   - 必须采用递归调用 `await askNullification(targetEvent)`：每次有人打出无懈（含**神赵云红桃龙魂**转化无懈），翻转一次 `nullified` 状态并对该无懈本身再次发起询问。
   - 遵循已定节奏：每次发起前先调用 `hasUsableNullification(player)` 扫描所有存活玩家，**无人有可用无懈时 0ms 直接跳过**；只要有人可用，按当前回合者起顺时针依次询问。
2. **铁索连环属性传导顺序（`damage.ts`）**
   - 严格区分「首发伤害」与「传导伤害」：首发目标先走完整伤害增减管线（酒、古锭刀、界徐盛破军、谋黄忠烈弓、藤甲、白银狮子等）并结算完扣血、濒死与卖血技（奸雄/遗计/反馈），解除首发目标横置状态。
   - 随后按**当前回合角色起顺时针顺序**对剩余横置角色依次施加同等最终点数与属性的传导伤害；传导伤害**不再重复叠加**首发专属增伤（如酒、破军），但仍正常触发目标自身的藤甲/白银狮子/卖血技。
3. **濒死求桃闭环（`hp.ts`）**
   - 任何角色体力降至 `<= 0` 时立刻进入 `while (victim.hp <= 0)` 循环，从当前回合者顺时针依次询问（濒死角色自己可用「桃」或「酒」自救，他人可用「桃」或转化桃施救）。
   - 注意顺序：**先触发濒死技（如神赵云「绝境」进入濒死摸 1 牌，可能摸到桃/酒或红桃龙魂牌！）再询问求桃**，脱离濒死时再触发「绝境」离开濒死摸 1 牌。
4. **公网 WebSocket 保活与移动断线重连**
   - 免费云平台（Render / Zeabur / Nginx 反代）通常 30~60 秒无数据即切断闲置 WS 连接：服务端固定每 **25 秒发送 Ping 心跳**。
   - 客户端用 `localStorage` 持久化 `{ playerId, sessionToken, nickname }`，断线后指数退避自动重连并发送 `REJOIN_ROOM`，服务端校验令牌后推送全量脱敏快照与当前待办 Prompt。
5. **视野脱敏单入口（防 F12 窥牌）**
   - 任何时候服务端绝不直接把 `GameState` 序列化发给前端；所有状态推送必须经过 `StateProjector.project(state, viewerId)`，把牌堆压成数量、隐藏非授权手牌、屏蔽不可见扣置牌牌面。

---

## 5. 低成本自定义素材协议（`assets/custom/`）

服务端启动时由 `CustomAssetScanner.ts` 扫描 `assets/custom/` 并通过 `GET /assets/manifest.json` 暴露可用资源清单，前端优先加载自定义资源、缺失时自动回退到内置暗金国风矢量卡面与程序化音效：

- **武将立绘**：`assets/custom/generals/<generalId>.(png|jpg|webp)`（例：`jie_xusheng.jpg`、`mou_huangzhong.png`）
- **技能配音**：`assets/custom/audio/<generalId>_<skillId>_<1|2>.(mp3|ogg|wav)`（多条时随机轮播）
- **阵亡配音**：`assets/custom/audio/<generalId>_die.(mp3|ogg|wav)`

---

## 6. 建议分阶段开发路线图（M0 → M5）

每个里程碑都对应可独立验证的交付物，方便建好新项目后稳步推进：

| 阶段 | 目标与核心产物 | 验收标准 |
| :--- | :--- | :--- |
| **M0 骨架搭建** | 初始化 `pnpm workspaces`、四包配置、`shared` 类型、`server` 同源静态托管 + WS 心跳与房间/断线重连骨架 | 两个浏览器标签页通过房间号/链接进入同一房间，刷新可自动重连 |
| **M1 核心规则与军争牌堆** | 实现 `SeatRing`、`CardPile`、`EventBus`、`ModifierEngine`、`actions/*` 全管线、军争 160 张牌、1v1 模式插件（先用白板武将） | Vitest 跑通伤害、铁索传导、无懈嵌套、判定、濒死求桃、全部武器防具单测 |
| **M2 手杀风横屏牌桌联机闭环** | 完成 `HomePage` / `RoomWaitPage` / `GameTablePage`、暗金国风默认卡面、选将/手气卡弹窗、基础动画与音效、自定义素材扫描 | 两个好友打开网页即可用白板武将完整打完一局军争 1v1 |
| **M3 实用规则 AI 与托管** | 实现 `HeuristicAI`（出牌评估、响应策略、弃牌评分），接入「单人打 AI」与「倒计时超时/手动托管」 | 单人可随时开局打 AI；AI vs AI 连续跑 100 局零崩溃、零死循环 |
| **M4 分批接入 18 明星武将** | 先接 12 名核心界/SP 将，再接 6 名高爆明星将（界徐盛、谋黄忠、神赵云、神甘宁、许攸、留赞），同步补全技能 AI 与单测 | 18 名武将全部通过专项自动化测试 + 手动实盘验证 |
| **M5 体验打磨与一键上云** | 手机横屏触摸交互调优、出杀/火雷/技能台词轻量特效、`Dockerfile` + 云平台一键部署文档 | 部署至公网 HTTPS 网址，手机与电脑发链接即可和好友开黑 |
