# 通用 Skill

Decision owner: Ruokee
Decision writer: OMP GPT-6.2 Sol
Reverses: [通用 Skill](../../../archived/2026/11/13-r2-generic-skills.zh.md)

[English](./13-generic-skills.md) | 中文

## 动机

停止由 Kit 仓库分发独立 Skill。

旧安装器只服务早期检出版本。[rstack](https://github.com/ruokee/rstack) 提供独立 Skill。在 Kit 保留安装器，会为当前仓库不再提供的包留下一个安装入口。

## 决定

Kit 的双语首页将查找独立 Skill 的读者引向 [rstack](https://github.com/ruokee/rstack)。移除 Kit 仓库级 Skill 安装器、对应说明和生命周期检查。文档规则继续使用 rstack 的 `wellsaid`。

Kit 组件仍可通过自身接口分发自带的 Skill。`tk` 保留内嵌的英文和中文 CLI Skill，由 `tk install` 和 `tk uninstall` 管理。内部维护 Skill 继续按仓库内部维护规则放在 `.agents/skills/`。

## 考虑过的替代方案

保留安装器可让用户通过当前 Kit 检出版本管理从旧版取得的包。这个方案需要继续维护和检查一套缺少当前独立 Skill 源码的分发机制。

## 结果

独立 Skill 通过 rstack 更新。Kit 停止维护仓库级生命周期工具。使用旧版 Kit 的读者可以查阅该版本的[安装指南](https://github.com/ruokee/ruokee-agent-kit/blob/a8b3ccc8a4b4228f9059932076fe155e65641263/docs/installation.zh.md)。各组件继续记录自己的安装和卸载接口。
