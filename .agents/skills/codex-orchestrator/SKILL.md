---
name: codex-orchestrator
description: 当遇到复杂算法实现、疑难 Bug 根因排查、独立代码审查或批量重构任务时，将子任务委派给 codex-worker MCP（基于 codex app-server）执行并负责验收。
---

# Gemini 指挥 Codex 协作规范

## 角色分工
- **你（Gemini）**：负责需求拆解、全仓库上下文分析、制定接口契约、派发任务及最终测试验收。
- **Codex（GPT）**：作为独立执行工程师，负责高难度逻辑编码、单测补全与独立 Code Review。

## MCP 工具映射（`codex-worker` / `codex app-server`）
- **`codex_run`**：发起新任务（必须传入绝对路径 `cwd`）或在同一线程内续聊纠偏（传入上次返回的 `thread_id`，等价于原 `codex-reply()`）。
- **`codex_wait` / `codex_status`**：当返回 `status: "inProgress"` 时继续等待或查看实时进度。
- **`codex_respond`**：当返回 `status: "waitingForInput"` 且存在 `pending_requests`（命令审批或反问）时，按风险评估回复决策或先向用户确认。
- **`codex_steer` / `codex_interrupt`**：向运行中的回合补充指令或中止异常任务。
- **`codex_review`**：调用 Codex 原生只读代码审查（支持 `uncommitted` / `base` / `commit` 与 `focus` / `adversarial`）。

## 派活 SOP
1. **明确任务书**：调用 `codex_run` 派发任务时，必须写清工作目录 `cwd`、目标文件路径、输入输出约定、禁止修改的范围及验证命令，禁止发送模糊指令。
2. **保持上下文连续**：如果 Codex 首次输出未通过检查，必须带着原 `thread_id` 再次调用 `codex_run`（或在运行中使用 `codex_steer`）在原会话中指出具体报错让其修正，不要反复重开新会话；遇到 `waitingForInput` 时使用 `codex_respond` 响应后继续推进。
3. **禁止并发写冲突**：在等待 Codex 修改文件的期间，你不得修改同一批文件（如需并行开发互不干扰的子任务，可在 `codex_run` 中显式启用 `worktree: true`）。
4. **强制验收闭环**：Codex 返回完成后，你必须运行 `git diff` 审查变更并执行本地测试/构建命令，确认无误后方可向用户汇报完成。
