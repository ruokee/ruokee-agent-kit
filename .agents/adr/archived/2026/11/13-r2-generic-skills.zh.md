# 通用 Skill

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [通用 Skill](./13-r1-generic-skills.zh.md)
Archived: 2026-11-29
Reversed by: [通用 Skill](../../../decision/2026/11/13-generic-skills.zh.md)

[English](./13-r2-generic-skills.md) | 中文

## 动机

从本仓库移除 `grill-me` 和 `msgspec`。

前一决定为本仓库的工作保留了这两个 Skill。本仓库沿用既有分工：独立维护通用指导的副本会增加重复工作，也可能导致安装的版本出现差异。

## 决定

本仓库不分发 `architect`、`code-quality`、`deep-research`、`well-said`、`grill-me` 或 `msgspec` 的中英文版本。`skills/` 与 `variants/zh/skills/` 保留与本仓库自身工作一起使用的 Skill。

通用 Skill 由 [rstack](https://github.com/ruokee/rstack) 维护，仓库 README 指引读者前往该仓库。文档清理规则改用 rstack 的 `wellsaid` Skill，替代已移除的 `well-said`。

`architect`、`deep-research`、`well-said` 和 [`grill-me`](../../../decision/2026/09/06-grill-me.zh.md) 的组件决定由各自后继反转。`code-quality` 和 `msgspec` 没有单独的组件决定。

## 考虑过的替代方案

无

## 结果

需要架构、代码审查、调研或写作指导的读者从 rstack 安装。本仓库的能力索引、安装示例和 Skill 检查只覆盖剩余 Skill。

这六项 Skill 退出本仓库的发布和验证范围。架构、代码审查、调研和写作指导的更新由 rstack 发布。

## 变更

### 2026-11-29 Python 工程

[rstack](https://github.com/ruokee/rstack) 在实验性 Skill 列表中维护 `python-engineering` 的中英文包。Kit 移除两份副本。Kit 的 `projects/` 下的组件保持原样。
