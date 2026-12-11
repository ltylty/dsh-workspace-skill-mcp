/**
 * 解析 skills 域的物理根目录。
 *
 * 目录布局与文件系统 provider（`dsh-skill-filesystem`）扫描的布局严格对齐：
 * 项目级 skill 固定在 `<项目根>/.agents/skills`。
 *
 * `stopAt` 是**必传**的租户边界：它同时约束项目根的上溯范围（见
 * `findProjectRoot`），保证返回的技能根不会落到调用者工作区之外。
 * 本模块在宿主进程里以 operator 权限读写磁盘，不经过隔离会话，
 * 因此这条边界是唯一的防线。
 *
 * @module dsh-workspace-skill-mcp/skills/roots
 */

import { join } from "node:path";

import { findProjectRoot } from "../shared/project-root.js";

/** 项目 skills 目录：`<项目根>/.agents/skills`。 */
export function projectSkillsDir(cwd: string, options: { stopAt: string; projectRootOverride?: string }): string {
  const root = options.projectRootOverride ?? findProjectRoot(cwd, { stopAt: options.stopAt });
  return join(root, ".agents", "skills");
}
