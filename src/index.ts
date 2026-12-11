/**
 * dsh-workspace-skill-mcp 插件的宿主端入口。
 *
 * 职责：
 *
 *   - 暴露 `ctx.capabilityPanel` 服务（Cordis `ctx.provide`），内含
 *     `skills`：项目级技能（`<项目根>/.agents/skills`）的磁盘 CRUD。
 *   - 当存在 Web 端 `connection` 服务时，挂载插件自有的 RPC 通道
 *     `/capability-panel`，让 GUI 客户端调用该域（见 `remote.ts`）。
 *
 * 本插件**不会**重复注册 skills provider：文件系统 provider 已经拥有
 * 项目 skill 目录，所以技能读取复用直接磁盘列举，而不是注册第二个 provider。
 *
 * ## 已移除：项目级 MCP
 *
 * 原先这里还会构造 MCP 管理器并在 `agent/created` 时把 `<项目根>/.mcp.json`
 * 里的 server 挂载进每个 agent。stdio 条目会被 `dsh-mcp-client` 以
 * `StdioClientTransport` 在宿主进程内**以 operator 身份执行任意命令**，而该
 * 配置文件位于租户可写的项目目录中——与多租户模型根本冲突。
 *
 * 现在整条链路（endpoint、管理器、自动挂载器、客户端面板）全部移除。不再
 * 监听 `agent/created` 是关键：只要那个监听还在，磁盘上既有的 `.mcp.json`
 * 依然会被执行。
 *
 * ## 多租户守卫
 *
 * `/capability-panel` 路由运行在宿主进程内、以 operator 权限直接操作
 * `node:fs`，**不经过**容器隔离会话，所以 `skills.*` 的 `cwd` 必须由服务端
 * 自行校验归属。身份与「该账号拥有哪些宿主目录」都由 dsh-mu-sandbox 通过
 * `connection.currentUser(request)` 一起下发；拿不到身份时一律拒绝。
 *
 * 本插件**不**配置 workspaceParents：同一个部署事实只有一个来源，否则两边
 * 不一致时只会表现为"全部操作被拒绝"，难以定位。
 *
 * @module dsh-workspace-skill-mcp
 */

import type {} from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-skill";

import { createService } from "./skills/manager.js";
import { mountRpcChannel } from "./remote.js";

/** Cordis 插件名（对应 cordis.patch.yml 里的插件 id）。 */
export const name = "dsh-workspace-skill-mcp";

/** 宿主插件强依赖的服务（connection/webServer 是惰性解析的，不在这里声明）。 */
export const inject = ["skills"];

/** 宿主插件配置项。 */
export interface Config {
  /** 为 false 时不挂载 Web RPC 通道（headless 场景）。缺省 true。 */
  mountRpc?: boolean;
  /**
   * 预置技能库目录：面板「安装技能 → 技能库」从该目录列出可选 skill。
   * 未配置时回退环境变量 `DSH_SKILL_LIBRARY`。
   */
  skillLibrary?: string;
}

/** 暴露给宿主调用方的传输无关服务：只有 skills 一个域。 */
export interface CapabilityPanelService {
  skills: ReturnType<typeof createService>;
}

/** 宿主上下文增强：`ctx.capabilityPanel`。 */
declare module "@deepseek-ai/cordis" {
  interface Context {
    capabilityPanel: CapabilityPanelService;
  }
}

/**
 * 在 `ctx` 上注册宿主插件。
 *
 * `connection` **按请求**解析（`getConnection`）：它可能比本插件晚就位，
 * 若在创建服务时捕获一次，之后就永远是 undefined，所有需要身份的操作会
 * 持续失败直到重启。解析不到时守卫会拒绝，不会退化成放行。
 */
export function apply(ctx: any, config: Config = {}) {
  const getter = (key: string) => {
    try {
      return typeof ctx.get === "function" ? ctx.get(key) : undefined;
    } catch {
      return undefined;
    }
  };
  // 按请求解析 connection，而不是在这里捕获一次：本插件可能比 connection
  // 先加载，捕获到的 undefined 会一直留到重启。
  const service: CapabilityPanelService = {
    skills: createService({
      skillLibrary: config.skillLibrary,
      getConnection: () => getter("connection"),
    }),
  };
  ctx.provide("capabilityPanel", () => service);
  const disposers: Array<() => void> = [];
  if (config.mountRpc !== false) {
    const dispose = mountRpcChannel(ctx, service);
    if (typeof dispose === "function") disposers.push(dispose);
  }
  if (disposers.length > 0) {
    ctx.effect(() => () => {
      for (const dispose of disposers) dispose();
    }, "dsh-workspace-skill-mcp: rpc channel");
  }
}

// ---------------------------------------------------------------------------
// 公开 API（re-export）：供宿主内其它插件按需引入，保持名字稳定。
// ---------------------------------------------------------------------------

export { createService } from "./skills/manager.js";
export { mountRpcChannel, handleEndpoint, CHANNEL } from "./remote.js";
export { findProjectRoot } from "./shared/project-root.js";
export { projectSkillsDir } from "./skills/roots.js";
export { createSkill, updateSkill, removeSkill, readSkillDetail, listSkillNames } from "./skills/crud.js";
export { installFromPath, installFromFiles, exportToPath, exportSkillFiles } from "./skills/transfer.js";
export { installFromUrl, fetchSkillFiles, classifySkillUrl } from "./skills/download.js";
export { unzipSync } from "./skills/unzip.js";
export { locateSkillRoot } from "./shared/skill-locate.js";
export { listSkillLibrary, resolveLibraryDir, resolveLibraryEntry } from "./skills/library.js";
export type { LibrarySkill, SkillLibraryView } from "./skills/library.js";
export type { TransferFile, TransferResult } from "./skills/transfer.js";
export { isSkillName, validateSpec } from "./skills/validate.js";
export { invocationPolicy } from "./skills/types.js";
export type { SkillSummaryView, SkillSpec, SkillFormat, InvocationPolicy } from "./skills/types.js";

// 多租户守卫（供测试与宿主内其他插件复用）
export { guardPath, resolveIdentity, isInside, denialMessage, WorkspaceDeniedError } from "./shared/workspace-guard.js";
export type { GuardedIdentity, GuardDenial } from "./shared/workspace-guard.js";

/**
 * Cordis 以 `module.default || module` 解析插件包。这里提供默认导出
 * （{ name, inject, apply }），让 profile patch 能按包名挂载。
 */
export default { name, inject, apply };
