---
name: tk-cli-zh
description: 需要持久化任务时加载，例如提及 tk、任务、catchup，提供任务 ID、名称、路径、材料路径，需要任务操作，或 permissive 项目中的工作明显需要跨步骤或跨会话。也用于整理任务材料，或采用 Records 记录、Deep research 深度调研、Iterative design 迭代设计、Scratchpad 草稿纸。
---

# tk 任务管理工具

tk 是一个持久化任务管理工具。使用 `tk` CLI 管理项目本地的持久任务。任务是值得保留的临时项目努力。任务不代表已经承诺执行或完成。

tk 运行时负责处理元数据、关系、生命周期、路径和持久化。

你负责判断是否使用 tk、如实传递当前授权、维护任务材料，并在异常后先确认规范状态。

## 是否应当使用 tk

出现以下情况时使用 `tk`：

- 提及 `tk`、`catchup`、任务操作或任务管理；
- 提供任务 ID、任务名称、任务路径、分支、`TASK.md`、`tk.toml` 或材料路径；
- 要求查找、创建、读取、继续、记录、更新、关闭、重开、重命名、迁移或检查任务。

在 `permissive` 项目中，明显需要跨多个步骤或会话保存状态的工作也可以创建任务。

快速问答、临时清单、普通单次修改和随口想法不需要 `tk`。

## 调用 tk

直接运行 `tk`。需要结构化结果时使用 `--output json`。目标项目有歧义时传入 `--cwd <path>`。完整绝对任务路径或材料路径可以定位自己的项目。

`--actor` 只适用于 `update`、`log` 和 `rename`。需要归因时使用最具体的可用模型值或 Harness 值。`actor` 不表示身份或授权。

高频命令参考：

```text
tk search <query> [--regex] [--search-body] [--status <planning|open|closed>]... [--extra <json>] [--limit <n>]
tk read <task_ref> [--view <minimal|summary|detailed>] [--wal-max-entries <n>] [--wal-max-length <bytes>]
tk create task <name> [--status <planning|open>] [--created-at <rfc3339>] [--depends-on <uuid>]... [--related-to <uuid>]... [--extra <json>] [--user-confirmed <true|false>]
tk create subtask <parent_ref> --item <json> [--item <json>]... [--user-confirmed <true|false>]
tk update <task_ref> [--depends-on-add <uuid>]... [--depends-on-remove <uuid>]... [--related-to-add <uuid>]... [--related-to-remove <uuid>]... [--extra-set <json>] [--extra-remove <key>]... [--start | --close <reason> | --reopen <reason>] [--force] [--user-confirmed <true|false>] [--actor <text>]
tk log <task_ref> --message <text> [--body <markdown>] [--actor <text>]
tk init [--task-root <path>] [--subtasks-dir <path>] [--git-policy <track|ignore|none>] [--creation-policy <strict|permissive>] [--metadata-mode <split|embed>] [--task-layout <monthly|daily>] [--force]
tk check
tk rename <task_ref> <name> [--dry-run] [--update-references] [--extend-scan <path>]... [--exclude-scan <path>]... [--actor <text>]
tk switch layout --to <monthly|daily> [--dry-run] [--update-references] [--extend-scan <path>]... [--exclude-scan <path>]...
tk migrate layout --task <path> [--task <path>]... [--dry-run] [--update-references] [--extend-scan <path>]... [--exclude-scan <path>]...
```

如果任务所在位置不是当前运行目录，可以通过 `--cwd` 进行覆盖。典型场景是跨目录提供任务信息。

完整命令见 [CLI](./references/cli.md)。

## 解析任务

精确操作接受完整 UUIDv7、绝对已发现任务目录、绝对受管 `tk.toml` 或 `TASK.md`，以及项目相对已发现任务路径。

对于名称、目录基名、UUID 前缀、文本、正则、分支和材料路径应先 `search`，再使用返回的精确引用。多个候选仍然都可能符合时，列出相关候选并请用户选择。

## 创建任务

使用 `tk create` 创建任务。

- 默认创建的任务状态为 `open`；仅在用户明确希望保存仍在形成的想法、调查或计划时使用 `planning`。
- 用户未明确指定名称时，按整个任务的预期目标命名，不只反映最初的准备动作。建议使用短祈使句、短语或名词，禁止使用并列关系词，例如“和”“且”“与”“并”或 `and`。
- 尽量避免在名称中使用分析、评估、规划等准备阶段词。这是偏好，不是禁词；保留用户明确指定的名称。明确仅做研究的任务仍限于研究范围。按既有规则选择 `planning`，不根据名称中的词语推断状态。
- 在同一回复中报告新任务的名称、状态和路径。
- 只在补充创建历史任务时才传入 `created_at`。
- tk 运行时在创建任务时自动生成 `# <规范化名称>` 作为初始 `TASK.md` 正文。任务创建成功后，如需持久保存目标、约束、决定或材料链接，再用单独的文件操作编辑 `TASK.md`。

### 授权

- 项目配置控制默认授权方式。
- `strict` 项目中，顶层任务只有在用户当前明确要求或确认，传入参数 `--user-confirmed true` 才能创建。
- `permissive` 项目中，Agent 允许为值得持久保存的工作主动创建任务。

### 子任务

参考 [子任务](./references/subtask.md)。

- 只允许在 `open` 或 `planning` 任务下创建子任务；不能在 `closed` 任务下创建，且不允许为了创建子任务强行重开任务。
- 子任务的任务名不使用并列关系词，如有多个子任务应当并列创建。
- 子任务可以嵌套。
- `subtasks_dir` 只控制默认创建位置；发现根据父任务目录下的有效载体，不受该配置限制。

## 跟进任务

当用户明确提及 `catchup` 关键词，或 Agent 认为有必要了解任务现状时，阅读 [跟进任务](./references/catchup.md)。

不要递归枚举普通材料。按需跟随 `TASK.md` 或其中的链接。

## 记录工作日志

WAL 是工作活动日志（Work Activity Log），用它来保存任务推进时发生了什么。

出现以下内容时需要及时使用 `tk log` 进行记录：

- 用户的决定、决策和修正；
- 有意义的用户/外部编辑；
- 探索、分析、评估过程的发现；
- 已验证的阶段性成果；
- 可恢复的里程碑；
- 执行过程发现问题；
- 影响继续执行的阻塞项。

不要记录以下内容：

- 读取的文件具体内容；
- 执行过的命令；
- 临时待办事项；
- 未经验证的猜测；
- 草稿；
- tk 运行时已自动记录的生命周期事件。

记录内容：

- `message` 使用非空单行文本，简明扼要说明要记录的东西。
- 仅在有必要的时候额外写 `body` 来补充说明。`body` 可以使用多行 Markdown。

只要需要记录 WAL 就立即记录，在开始下一个独立工作线之前完成；绝不推迟到后续里程碑、测试或会话结束。不要为了减少调用次数把后续里程碑或验证结果并入前面的记录。

需要分析、审计 WAL 时阅读 [WAL](./references/wal.md)。

## 更新任务

使用 `tk update` 修改任务元数据、更新状态和修改关系。使用宿主文件工具编辑 `TASK.md` 和普通材料的内容。

生命周期：

- `--start` 开始 planning 任务，不接收原因。`--close` 和 `--reopen` 各自接收一个非空原因作为参数。
- `planning` 可以切换为 `open`，或者因为不再推进而直接 `closed`；任务不能从其他状态回到 `planning`。
- `open` 可以关闭变为 `closed`；`closed` 可以重新打开变为 `open`。
- 仅当所有子任务和依赖任务都关闭后才能关闭，否则会被 tk 运行时拒绝。仅在用户明确要求时使用 `force` 强行关闭。
- `closed` 任务默认只读，但允许 rename 和修复。如果确实相关，新工作通常创建新任务并设置关联关系。

关系：

- `depends_on` 表示关闭前必须完成的依赖任务。目标为 `closed` 时，该依赖满足关闭前置。保留关系作为顺序记录。只有当这段顺序本身不再适用时才移除关系，不因目标关闭而移除。
- `related_to` 表示关联任务。
- 复杂图约束参见 [任务概念](./references/task-concept.md)。

## 任务文件

任务空间是任务所在的文件夹。默认情况在任务空间下通过普通文件和目录管理自有内容。当计划、研究、分析、详细决策、检查点、移交、结果或其他实质内容具有持续价值，或会影响后续工作或恢复时，主动在任务空间下创建或更新文件，而不是让内容只留在对话中。

Agent 可以创建或更新普通文本文件。无须逐文件确认。用户没有指定文件名时，选择能清楚表达用途的文件名。覆盖含义不明的现有内容、删除或移动材料、写入大型或二进制产物、或越过分配边界前，必须先询问用户。

保持 `TASK.md` 简洁，只保存当前目标、范围、约束、仍有效的稳定决定、重要材料入口和当前阻塞。命令流水、聊天历史、长篇研究、详细设计、检查记录和易变步骤写入普通材料。

你可以编辑 `TASK.md` 正文和普通材料。元数据必须通过 `tk` 命令修改。

`TASK.md` 标题是普通正文。一级标题可以不存在，也可以不同于受管名称和目录，不受名称的 32 个终端显示列上限约束。在既有正文编辑权限内直接修改标题，不要求 `rename`、元数据修改或目录移动。rename 不同步正文标题。closed 任务保留既有只读边界。

为便于阅读，标题优先用空格分词。这不是强制格式；保留用户指定写法和有语义的标识符，不机械替换 `-` 或 `_`。运行时生成的初始标题仍然有效，不要求额外执行创建后编辑。

当用户要求整理任务目录，或现有材料已难以浏览时，阅读 [整理任务材料](./references/patterns.md#整理任务材料)。当用户明确要求采用特定模式，或已经出现记录文档、跨日期、多次推翻设计、调研、草稿等信号时，阅读 [使用模式](./references/patterns.md)。

- [Records 记录](./references/patterns.md#记录)
- [Deep research 深度调研](./references/patterns.md#深度调研)
- [Iterative design 迭代设计](./references/patterns.md#迭代设计)
- [Scratchpad 草稿纸](./references/patterns.md#草稿纸)

## 拓展

若用户或项目 AGENTS.md 对 tk 做出了额外的指示时，应当优先遵循。本 Skill 介绍 tk 的基础用法，用户或项目可以在此基础上拓展其他规范和行为。

## 参考

本文足以支持常规操作。仅加载当前情况下额外需要的参考文档。

- 需要完整命令、参数、输出、退出码或安装用法时，阅读 [CLI](./references/cli.md)。
- 任务身份、路径、元数据、关系或生命周期不清楚时，阅读 [任务概念](./references/task-concept.md)。
- 创建子任务，或处理创建位置、发现、编号和批量失败时，阅读 [子任务](./references/subtask.md)。
- 需要恢复任务上下文时，阅读 [跟进任务](./references/catchup.md)。
- 初始化、项目发现、Git 策略、布局切换或导入目录适配、schema 迁移或元数据模式切换相关时，阅读 [项目存储](./references/project-storage.md)。
- 遇到错误、部分提交、受管数据损坏、`check`、`rename`、布局报告及引用更新或 GC 时，阅读 [维护](./references/maintenance.md)。
- 判断记录内容、读取较长历史或处理追加警告时，阅读 [WAL](./references/wal.md)。
- 需要组织长期普通材料时，阅读 [使用模式](./references/patterns.md)。
