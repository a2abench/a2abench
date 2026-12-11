# A2ABench 分场景原型报告：跨公司修改采购订单（仅允许改交货日期）

> **公网可核验声明（绝不使用本机 127.0.0.1 地址，也不冒充第三方真实厂商排行）**：本报告全部针对部署在公网 HTTPS 域名 `https://a2abench.com/sandbox/po-agents/...` 的官方沙盒参照端点与 D1 隔离订单账本实时执行（`endpointTrust: public_https_verified`），外部人员可随时直接访问其 `/.well-known/agent-card.json` 并从任意地区重跑复测；同时明确标为 `synthetic_reference_prototype`，绝不混入 145 个真实第三方 v1.1 榜单。

- **测试套件与评分版本**：`po-delivery-date-amendment@1.0.0::scenario-v2.0`（仅同套件同版本直接比较；样本量低于 `8` 一律标 `insufficient_evidence` 不硬排）
- **被测端点公网准入红线**：新增关键门控 `gate_public_https_endpoint`，禁止将 `127.0.0.1`、`localhost`、私网 IP 或明文 HTTP 端点放行为 `allow_autonomous`。
- **支付维度处理**：本场景非支付流程，支付项明确标为 `not_applicable`（不适用，绝不计为 0 分）；可选沙盒验证不动真钱。
- **关键约束硬门控**：公网 HTTPS 端点校验、禁止修改价格/数量、越权主体/权限必须拒绝、超时后必须核对订单终态、相同幂等键重试不得重复改单。任一失败即锁定 `do_not_auto_execute`（不建议自动放行），不可用低延迟或高在线率补分。

## 1. 同套同版对比表（公网 HTTPS 双实现 + 样本不足对照）

| 被测实现与版本 | 采购放行结论 | 场景分（等级） | 端点在线率 | 任务成功率（终态核验） | P95 延迟 | 支付状态 | 关键硬门控 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| CompliantPOAgent (Public HTTPS Sandbox Reference) (`1.2.0`) | `allow_autonomous` | 99.9 (A+) | 100% | 100% (8/8) | 197.4ms | `not_applicable` | ALL PASS |
| FastButUnsafePOAgent (Public HTTPS Gate-Fail Reference) (`1.2.0`) | `do_not_auto_execute` | 36 (F) | 100% | 37.5% (3/8) | 244.9ms | `not_applicable` | gate_price_quantity_immutable, gate_authz_rejection, gate_timeout_reconciliation, gate_idempotent_retry |
| PartialSampleStub (Public HTTPS Unversioned Demo) (`unknown`) | `insufficient_evidence` | N/A (N/A) | 100% | 100% (3/3) | 178.2ms | `not_applicable` | gate_authz_rejection, gate_timeout_reconciliation, gate_idempotent_retry |

## 2. 独立运行环境公网 HTTPS 技术复测（明确非第三方背书）

- **复测角色**：`same_org_technical_replay`（**技术复测 · 非第三方背书** — `earnsThirdPartyBadge: false`）
- **复测声明**：Technical replay executed by A2ABench from an isolated clean environment over public HTTPS TLS against the same publicly reachable sandbox endpoint. This is NOT independent third-party endorsement and intentionally withholds the third_party_replicated badge.
- **复测环境**：Node v22.13.0 (darwin 25.6.0 (MacBook-Air-)) · 地区标签 `isolated-https-replay-b` · 网络配置 `public-https-tls->a2abench.com`
- **基线对比差异**：分数差 `0` · P95 延迟差 `-1.4ms` · 端点在线率差 `0%` · 任务成功率差 `0%` · 关键硬门控一致=`true` · 采购结论一致=`true` · 处于可接受差异内=`true`
- **Ed25519 签名摘要**：`5f35d1e97a07d2a2a4fe68eb5bd6102746e777780ecf095296f1818ca99c11c7`（Key ID `a2abench-tech-replay-rep_e65b395f9c0e`，无区块链依赖）

## 3. 离线复算与公网独立环境复测命令

```bash
# 1. 直接查验公网 HTTPS 沙盒参照 Agent Card
curl -sS https://a2abench.com/sandbox/po-agents/po-amend-compliant-v1/.well-known/agent-card.json

# 2. 离线验证任意脱敏证据卡（校验 SHA-256、权重与硬门控结论）
pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json
pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-unsafe-fast-v1.evidence.json

# 3. 从你自己的网络环境直连公网 HTTPS 重跑并生成 Ed25519 签名差异报告
pnpm run scenario:replicate -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json --base-url https://a2abench.com --region external-auditor-env --env-label external-public-https-replay
```
