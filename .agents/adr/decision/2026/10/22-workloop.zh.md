# workloop

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [workloop](../../../archived/2026/10/22-r3-workloop.zh.md)

[English](./22-workloop.md) | 中文

## 动机

停止从 Kit 的现行入口分发 workloop。

Skill 和 OMP Prompt 组成一套指令组件。Fleet 可以完整保存它供查阅。Kit 的扩展及工具目录和本机 Harness 安装均与这份资料分开管理。

## 决定

Fleet 在 `plugins/workloop/` 保存双语 Skill 及配套的 OMP Prompt 供查阅。Kit 移除组件、安装入口和专属检查映射。Fleet 必须先收到完整副本，Kit 才移除源码。

迁移保留指令、语言身份和 Prompt 绑定。现有 Harness 安装和 Task 材料保持原样。此前的合同保存在本页链接的历史决定中。[Kit 的最后一个版本](https://github.com/ruokee/ruokee-agent-kit/tree/a8b3ccc8a4b4228f9059932076fe155e65641263/projects/workloop) 保留该版本的源码和安装说明。

## 考虑过的替代方案

Kit 保留活跃副本可以维持现有安装入口。Fleet 收录后，同一个组件也将有两个维护位置。

## 结果

Kit 读者不再从现行目录取得 workloop 的安装入口。Fleet 保存完整双语组件，不向 OMP 或其他 Harness 注册它。
