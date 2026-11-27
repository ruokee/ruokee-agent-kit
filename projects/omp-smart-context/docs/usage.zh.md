# 补齐压缩请求用量记录

[English](./usage.md)

部分 OMP 版本没有把压缩请求用量写入会话日志。Smart Context 可补记报告的 token 和提供方给出的费用，也可查看当前会话窗口的用量。

## 启用

`compactionUsageEnabled` 默认 `true`。通过[原生配置](../README.zh.md#配置)设置，修改后重启 OMP，无需单独配置遥测。

安装宿主提供原生 `compactionRequestUsage` 时，补记自动停止，状态为 `host-records-usage`，避免双记。检测依据是实际安装能力，不是版本号。

OMP `19.0.0` 和 `19.2.1` 通过另一条原生路径写入 soft 和 Handoff 用量。在这两个版本上保持 `compactionUsageEnabled=false`，避免重复记录。

## 记录范围

完成且报告 token 的请求向所属会话分支追加一条 `model_usage`。记录以下四种用途：

- `compaction:summary`：soft 摘要。
- `compaction:short-summary`：soft 短摘要。
- `compaction:turn-prefix`：soft 轮次前缀摘要。
- `compaction:handoff`：Handoff 文档生成。

条目保留实际 API、Provider、模型、报告的 token、停止原因及宿主提供的分项费用。关闭或移除补记后，已有记录保留。

## 查看结果

运行 `/smart-context` 查看用量补记状态和已写入的条目数。`activeUsage` 一行显示当前会话窗口的 token 总数和已记录的美元费用。统计包含活跃的助手消息、`task` 结果及归属当前窗口的 `model_usage`。迟到条目按请求发起时的父节点归属，包括普通轮次先完成的情况。窗口之前的用量和仅属于其他分支的用量不计入。

关闭补记后仍可查看这一行。它只读取当前会话，日志和 OMP 原生统计保持原样。OMP `19.0.0` 的原生统计会跳过活动路径之外的迟到条目，因此显示的总量可能更小。

- `host-records-usage`：宿主原生记账，补记已停用。
- `costMissing`：条目缺少提供方成本，按零记录，不自行估价。
- `unrecorded=api-unresolved`：无法可靠解析请求身份，未写入条目。

切换会话后跟随当前会话日志。仍指向旧会话的请求被跳过，不会记入新会话。

## 限制

零 token 请求不写入。失败但报告计费 token 的尝试仍记录。原生 V2 压缩、分支摘要、评估请求、Skill 描述、图片问答及其他用途不补记。宿主内部重试隐藏的尝试无法从最终用量事件恢复。

会话缺失、Provider 或模型身份有歧义、宿主接口缺失时可能无法记录。扩展不猜测身份、API 或价格，不保存请求正文、摘要、Handoff 文档或独立账本。

用户遥测及回调保留原有行为，包括子会话继承。未配置遥测时，补记通过不导出数据的 tracer 启用宿主请求埋点，会增加埋点处理，但不导出正文。普通轮次遥测不变。

要停止 Smart Context 补记新条目，将 `compactionUsageEnabled` 设为 `false` 后重启 OMP。原生记账、其他能力和历史用量不受影响。

## 原生替代

[PR #15034](https://github.com/can1357/oh-my-pi/pull/15034) 跟踪最初的原生记账提案。自动停用依据前述原生导出。受支持的宿主经核验均可原生记账后，可移除补记功能。只读统计和已有记录独立于补记功能。
