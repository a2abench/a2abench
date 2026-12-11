# A2ABench 现状审计、差距表与最小改动计划（面向企业采购决策）

> **审计基准**：`main` 分支（Commit `f25058f`），目标分支：`feat/v2-procurement-evidence-scenario`。  
> **红线约束**：本计划及原型实现严格遵守「不直接发布上线、不改写历史数据（`data/agents.seed.json` 与远程 D1 保持原样）、不向未授权真实端点发测试请求、绝不以示例/合成数据冒充正式线上评测、支付原型仅限沙盒不动真钱」。

---

## 一、现有资产盘点（可复用能力）

| 模块 | 现有源码 | 已有真实能力 | 复用于本次完善 |
| :--- | :--- | :--- | :--- |
| 6 阶段实时探测引擎 | `packages/core/src/a2a-bench-runner.ts` | SSRF 守卫、真实 `GET /.well-known/agent-card.json`、SHA-256 指纹、JSON-RPC 负向错误探测、`message/send` + `tasks/get`、SSE `message/stream` TTFT、`N` 轮延迟采样、CORS 预检、报错栈正则 | 保留原有 v1.1 能力；在新增证据卡与场景引擎中显式补齐被测版本（未知标 `unknown`）、探测地区、起止点口径、成功/失败/超时拆分、端点在线率与任务成功率分离 |
| Agent Card 校验器 | `packages/core/src/a2a-validator.ts` | 身份字段、HTTPS 端点、Skills、`securitySchemes`、x402/AP2 声明校验 | 在证据卡中准确降格标注为 `card_verified`（描述文件已核验）或 `vendor_declared`（厂商声明），避免与端到端实测混同 |
| 评分与公平性护栏 | `packages/core/src/scoring.ts` | Rubric v1.1 权重（20/20/15/15/15/15）、尾延迟等级封顶、自营端点排除（`isSelfHostedAgent`） | 100% 保留历史 v1.1 函数和历史数据；新增独立场景评分、不适用项免扣分与关键约束硬门控 |
| 本地 CLI 工具 | `packages/cli/src/index.ts` | `pnpm run bench -- <url>` 本地 6 阶段实测 | 保留原命令；新增版本固定 CLI：`scenario:run`、`scenario:recompute`、`scenario:replicate` |
| 前端与多语种体系 | `src/components/LeaderboardWorkbench.tsx`、`AgentReportView.tsx` | 8 语种 RTL、美团黄 + Apple HIG 灰度、零 `<select>`、CSV/JSON 导出 | 首页默认入口切为「按场景比较」同时一键保留 `v1.1 历史综合榜 (145)`；详情页与场景页接入可复算证据卡 |

---

## 二、Rubric v1.1 指标证据来源审计（实测 vs 厂商声明 vs 证据不足）

| 现有指标 / 维度 | 现有采集与计算逻辑 | 真实证据分类 | 审计发现的问题 |
| :--- | :--- | :--- | :--- |
| **Protocol (20%)** | `cardInspection.protocolScore * 0.55 + wireScore * 0.45` | `card_verified` + `endpoint_probed` | 协议版本缺失时自动回落 `"0.3.0"` 而非 `"unknown"`；被测 Agent `card.version` 未锁定展示（145 条中 1 条缺失）。 |
| **Task Utility (20%)** | Stage 3 发通用健康检查 Prompt，返回非空文本即给 85~95 分；鉴权/402 门控端点硬编码给 `65` 分 | 仅健康检查探测；业务正确性属 **`insufficient_evidence`** | 未验证真实业务前置条件、越权拒绝、状态终态或幂等性，仅看 Agent 口头返回文本给分。 |
| **Latency (15%)** | Stage 5 跑 `rounds=2..3` 轮，`Date.now()` 测响应头到达后取消响应体 | `endpoint_probed`（样本极小、口径未披露） | `n=2` 时 P95 退化为最大值；未披露探测地区（PoP）与测量起止点；RPC 未执行时回落测卡片 TTFB 混入同一指标。 |
| **Reliability / `uptime30d` (15%)** | `agents.seed.json` 145 条全为 `history30d.length === 1`；Stage 5 视 `HTTP < 500` 为成功 | 短期 HTTP 探测为 `endpoint_probed`；**30 天在线率与任务成功率均属 `insufficient_evidence`** | 把 `HTTP 400/401/404` 记为 `100%` 可靠性，混淆**端点在线率**与**任务成功率**；缺少成功/失败/超时独立计数。 |
| **Security (15%)** | HTTPS/TLS + Card 中声明的 `securitySchemes` / `supportsAuthenticatedExtendedCard` + 5 条报错栈正则 | **`vendor_declared`（厂商声明）为主** + 浅层正则 | `methodology.astro` 提及的 “A2ASecBench prompt/protocol resilience” 在代码中尚未实现。 |
| **Payment (15%)** | Card JSON 子串匹配 `x402`/`ap2`/`mandate`/`pricing`，遇 HTTP 402 提分至 `>=85`；无支付能力的 88 个 Agent 吃 `warn=58%` 得 `58~68.2` 分 | **`vendor_declared` 为主**；仅 402 握手可探测；**沙盒/真实结算均未测** | 非支付场景被迫按 15% 权重扣分；无法区分「不适用」「未测」「失败」；无「声明 / 沙盒 / 有证据的实际结算」三级区分。 |
| **单一等级徽章 (`L2/L1/L0`)** | 仅凭 Stage 3 非空输出 + Stage 5 `<500` ≥ 80% 即标 `L2` | 过度背书 | 单个徽章替安全、支付、30 天可靠性全部背书，未逐项按真实证据来源标注。 |
| **治理与独立复测** | 仅有 CC BY 4.0 许可页与自营排除 | 缺失 | 缺少资金来源、赞助/付费红线、COI 回避、申诉与保留原记录的更正台账，以及独立签名复测协议。 |

---

## 三、需求差距表（Gap Matrix）与最小改动计划

1. **证据卡、脱敏下载、离线复算与签名复测（`packages/core/src/evidence.ts`）**：
   - 定义 `EvidenceCard`（含端点、协议与被测版本 `unknown` 显式标记、测评版本、日期窗口、探测地区、样本量、成功/失败/超时数、端点在线率与任务成功率分离、延迟起止口径、实测/未测/不适用项、评分公式、逐维证据来源、支付三态）。
   - 提供 `deriveLegacyV11EvidenceCard`（诚实映射历史 v1.1 指标，不伪造未测证据）、`sanitizeEvidenceBundle`、`renderEvidenceCsv`、`recomputeEvidenceScore`、Ed25519 签名/验签与 `evaluateReplicationEligibility`（仅独立第三方且证据齐全才授予 `third_party_replicated`；同机构隔离环境重跑一律标 `same_org_technical_replay` 技术复测）。
2. **首个企业采购场景：跨公司修改采购订单（`packages/core/src/scenario-po.ts` + `packages/scenario-fixtures/src/po-test-agents.ts`）**：
   - 模拟跨公司订单账本 `SimulatedOrderStore`：仅允许合法买方修改 `deliveryDate`，严禁修改 `unitPriceUsd`/`quantity`/`totalAmountUsd`。
   - 8 条测试用例覆盖 4 大硬约束：正常改期、禁改价/量与越权拒绝、超时后状态核对、同幂等键重试不重复改单；严格以**模拟订单终态**判定，关键约束任一失败即强制 `do_not_auto_execute`（不建议自动放行），不可用延迟或在线率补分；支付在本场景标 `not_applicable`（不适用，不计零分），另支持沙盒模式可选验证 `sandbox_verified`（不动真钱）。
   - 两个纯本地测试实现：`CompliantPOAgent v1.2.0`（可允许自动执行）与 `FastButUnsafePOAgent v1.2.0`（超快且 100% 在线但破坏改价/越权/幂等约束 → 不建议自动放行），外加样本不足示例（`insufficient_evidence` 不硬排）。
3. **版本固定复测与复算 CLI（`packages/cli/src/replay-scenario.ts`）**：
   - `pnpm run scenario:run`：在本地运行双实现并输出脱敏 JSON/CSV 证据包与 Markdown 报告至 `reports/scenarios/po-delivery-date-amendment/`。
   - `pnpm run scenario:recompute -- <file.json>`：离线校验 SHA-256 并复算页面得分与放行结论。
   - `pnpm run scenario:replicate -- <baseline.json>`：在独立隔离运行环境中重跑并生成带 Ed25519 签名的技术复测差异报告（明确标示技术复测、非第三方背书）。
4. **公信力治理与只读 API（`data/governance.json`、`workers/api/src/routes/scenarios.ts`、`src/pages/[lang]/governance.astro`）**：
   - 公布资金来源、赞助/付费红线（付费不可买分/买排名/删有效失败记录）、评分人员 COI 回避、申诉流程、带规则版本与日期的变更记录、保留原记录/原因/时间的更正日志、无区块链 Ed25519 独立复测规范。
5. **前端入口与组件（零 `<select>`，保留完整 v1.1 历史）**：
   - `src/components/EvidenceCardPanel.tsx`：全站复用的证据卡（含一键脱敏 JSON/CSV 下载与浏览器端一键复算校验）。
   - `src/components/ScenarioLeaderboardEntry.tsx` + `src/pages/[lang]/index.astro`：默认入口切为「按场景比较」（标注合成原型、仅同套同版对比、样本不足不硬排），一键切回完整的 `v1.1 历史综合榜 (145)`。
   - `src/pages/[lang]/scenarios/po-delivery-date-amendment.astro`：完整分场景报告页（含终态 Diff、双实现证据卡、技术复测差异）。
   - `src/components/AgentReportView.tsx`：接入「证据卡」标签，诚实展示每个历史 v1.1 Agent 的证据来源与缺口。
   - `docs/reproducibility-and-replay.md`：外部复测与复算完整操作手册（含可接受差异、变化原因、不可直接比较条件）。
