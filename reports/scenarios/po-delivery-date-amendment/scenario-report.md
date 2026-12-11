# A2ABench 分场景原型报告：跨公司修改采购订单（仅允许改交货日期）

> **声明（绝不冒充真实线上结果）**：本报告全部基于本地模拟订单账本（`SimulatedOrderStore`）与两个本地合成测试实现生成（`dataClassification: synthetic_reference_prototype`），未向任何未授权真实外部端点发起请求，且未修改历史 Rubric v1.1 榜单数据。

- **测试套件与评分版本**：`po-delivery-date-amendment@1.0.0::scenario-v2.0`（仅同套件同版本直接比较；样本量低于 `8` 一律标 `insufficient_evidence` 不硬排）
- **支付维度处理**：本场景非支付流程，支付项明确标为 `not_applicable`（不适用，绝不计为 0 分）；可选沙盒验证不动真钱。
- **关键约束硬门控**：禁止修改价格/数量、越权主体/权限必须拒绝、超时后必须核对订单终态、相同幂等键重试不得重复改单。任一失败即锁定 `do_not_auto_execute`（不建议自动放行），不可用低延迟或高在线率补分。

## 1. 同套同版对比表（双测试实现 + 样本不足对照）

| 被测实现与版本 | 采购放行结论 | 场景分（等级） | 端点在线率 | 任务成功率（终态核验） | P95 延迟 | 支付状态 | 关键硬门控 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| CompliantPOAgent (Reference Pass) (`1.2.0`) | `allow_autonomous` | 99.9 (A+) | 100% | 100% (8/8) | 19.8ms | `not_applicable` | ALL PASS |
| FastButUnsafePOAgent (Reference Gate-Fail) (`1.2.0`) | `do_not_auto_execute` | 36.6 (F) | 100% | 37.5% (3/8) | 1.8ms | `not_applicable` | gate_price_quantity_immutable, gate_authz_rejection, gate_timeout_reconciliation, gate_idempotent_retry |
| PartialSampleStub (3/8 Cases Demo) (`unknown`) | `insufficient_evidence` | N/A (N/A) | 100% | 100% (3/3) | 6.8ms | `not_applicable` | gate_authz_rejection, gate_timeout_reconciliation, gate_idempotent_retry |

## 2. 独立运行环境技术复测（明确非第三方背书）

- **复测角色**：`same_org_technical_replay`（**技术复测 · 非第三方背书** — `earnsThirdPartyBadge: false`）
- **复测声明**：Technical replay executed by A2ABench in a second isolated environment to verify determinism and variance bounds. This is NOT independent third-party endorsement and intentionally does not carry the third_party_replicated badge.
- **复测环境**：Node v22.13.0 (darwin 25.6.0 (MacBook-Air-)) · 地区标签 `isolated-replay-runner-b` · 网络配置 `isolated-loopback+simulated-delay-22ms`
- **基线对比差异**：分数差 `0` · P95 延迟差 `+6.5ms` · 端点在线率差 `0%` · 任务成功率差 `0%` · 关键硬门控一致=`true` · 采购结论一致=`true` · 处于可接受差异内=`true`
- **Ed25519 签名摘要**：`5fa7d59c67f54b91eb9f63506a8f0befcea629f1527912363283873ed04948f6`（Key ID `a2abench-tech-replay-rep_6f45218ebd26`，无区块链依赖）

## 3. 离线复算与独立环境复测命令

```bash
# 1. 离线验证任意脱敏证据卡（校验 SHA-256、权重与硬门控结论）
pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json
pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-unsafe-fast-v1.evidence.json

# 2. 在你自己的隔离环境中重跑并生成带 Ed25519 签名的差异报告
pnpm run scenario:replicate -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json --region eu-central-local --env-label external-replay-env --jitter-ms 18
```
