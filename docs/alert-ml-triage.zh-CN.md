# 告警真实性预测（Alert ML Triage）设计说明

> 模块：`backend/alert_ml`（可选模块，key = `alert_ml`）
> 目标：利用历史已研判（True/False Positive）的告警/工单数据，结合 risk object 的历史行为，预测新告警为真实告警（True Positive）的概率，辅助分析师排序与研判。

## 1. 数据与标签

| 来源 | 字段 | 用途 |
| --- | --- | --- |
| `alerts.Alert` | `timestamp`、`rule_id`、`severity`、`risk_objects`、`ticket_number` | 样本与特征 |
| `tickets.EventTicket` | `event_result`、`ticket_closed_time` / `ticket_resolved_time` / `event_analysis_time` / `updated_time` | 标签与“标签可见时间” |

- 告警通过 `Alert.ticket_number` 关联工单，工单的 `event_result` 作为标签：
  - `true_positive` → 1
  - `false_positive` → 0
  - `true_positive_benign`（真实但无害）→ 默认 0，可通过 `benign_policy` 改为 `positive` 或 `exclude`
- 没有关联工单或未研判的告警不参与训练，但仍作为“历史上下文”参与特征计算（例如实体告警量）。
- 只读取特征所需的列，不读取 `source_data` / `message` 等原始告警内容。

## 2. 特征（防数据泄露的时点特征）

告警按时间顺序回放（`features.HistoryIndex`），每条告警的特征**只使用它之前发生的告警**，并且历史标签只在其**标签可见时间**（工单关闭/解决时间）之后才可用。训练与推理共用同一套回放代码，保证特征一致（有测试覆盖）。

| 类别 | 特征 |
| --- | --- |
| 告警本身 | `severity_level`、`hour_of_day`、`day_of_week`、`n_risk_objects`、`has_type_{ip,user,host,hash,domain}` |
| 规则历史 | `rule_prior_labeled`、`rule_prior_tp_rate`（Beta(1,1) 平滑）、`rule_alerts_24h`、`rule_alerts_7d` |
| Risk object 历史（核心） | `entity_prior_labeled_max`、`entity_prior_tp_rate_max/mean`、`entity_prior_tp_sum`、`entity_prior_fp_sum`、`entity_alerts_24h_max`、`entity_alerts_7d_max`、`entity_distinct_rules_7d_max`、`entity_seen_ratio` |

- 标签统计窗口 `label_window_days` 默认 90 天；告警量窗口为 24h / 7d。
- 单条告警最多取 20 个 risk object，单实体时间线最多保留 5000 条，防止异常数据拖垮内存。
- 特征 schema 有版本号（`FEATURE_SCHEMA_VERSION`），版本不一致的模型拒绝激活/推理。

## 3. 模型与评估

- 算法：scikit-learn `HistGradientBoostingClassifier`（原生支持缺失值，无需缩放，适合表格型数据）。
- 评估：**按时间切分**，最旧 80% 训练、最新 20% 作为 holdout，输出 ROC-AUC、PR-AUC、Brier、阈值下的 precision/recall/F1。
- 基线对比：仅用 `rule_prior_tp_rate`（规则历史真阳率）打分的结果一并存储，模型不优于基线时不应激活。
- 特征重要性：在 holdout 上做 permutation importance。
- 数据不足（< 50 个有标签样本、任一类别 < 10、或训练/holdout 段缺少某一类别）时拒绝训练，返回明确原因。
- 评估完成后使用全部样本重新拟合作为最终模型；指标来自 holdout。

## 4. 模型生命周期与安全

- 训练只生成**未激活**的版本；激活是单独的、需要单独权限的操作，且同一时刻只有一个激活版本（数据库约束保证）。
- 模型文件存储在数据库（`AlertTriageModel.artifact`），加载前校验 SHA-256；API 永不返回模型文件本身。
- 预测结果是**建议性**的：不会关闭、升级或修改任何告警、工单或资产。
- 写操作经过全局审计中间件记录，模型记录 `created_by` / `activated_by`。

## 5. API（前缀 `/api/v1/alert-ml/`）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `models/` | `alert_ml.view_alerttriagemodel` | 模型版本列表（含指标） |
| POST | `models/train/` | `alert_ml.add_alerttriagemodel` | 训练新版本；参数 `window_days`、`label_window_days`、`benign_policy`、`threshold` |
| POST | `models/<id>/activate/` | `alert_ml.change_alerttriagemodel` | 激活版本 |
| POST | `predict/` | `alert_ml.add_alerttriageprediction` | `{"alert_ids": [...]}`（≤ 500），用激活模型打分并保存 |
| GET | `predictions/?alert_id=` | `alert_ml.view_alerttriageprediction` | 查询某告警的打分记录 |

预测结果包含 `score`（0–1）、`threshold`、`verdict`（`likely_true_positive` / `likely_false_positive`）以及用于打分的数值特征（便于解释）。

## 6. 运维命令

```bash
# 训练（默认不激活；--activate 需操作者显式指定）
python manage.py train_alert_model --window-days 180 --benign-policy negative
# 用激活模型为最近 24 小时的告警打分（每次最多 500 条）
python manage.py score_alerts --since-hours 24
```

## 7. 部署说明

- 新增依赖：`scikit-learn>=1.6,<2`（会引入 numpy / scipy / joblib，镜像体积增加约 100 MB）。
- 新增迁移：`alert_ml/0001_initial`（仅新建两张表，不修改已有表）。
- 关闭模块：在模块管理页面禁用，或设置 `ARGUS_DISABLED_MODULES=alert_ml`；不会删除数据。
- 回滚：禁用模块即可；如需彻底移除，执行 `migrate alert_ml zero` 后删除该 app。

## 8. 已知限制与后续工作

- 尚未接入告警摄取流程自动打分，目前通过 API 或 `score_alerts` 命令触发。
- 前端尚未展示分数（告警列表/详情、模型管理页面）。
- 实体匹配为精确匹配（去除首尾空格），大小写不同的同一实体会被视为不同实体。
- pickle 序列化依赖相同的 scikit-learn 版本；升级依赖后应重新训练。可考虑改用 `skops` 等更安全的格式。
- 标签可见时间在工单无关闭/解决时间时回退到 `updated_time`（偏保守）。
- 后续可加入：概率校准、阈值按精度目标自动选择、漂移监控、资产重要性（CMDB）特征、定时重训练。
