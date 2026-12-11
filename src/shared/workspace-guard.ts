/**
 * 工作区归属校验（多租户 fence）。
 *
 * ## 为什么必须在服务端做
 *
 * 面板所有 `cwd` 都来自客户端 `currentWorkspaceCwd()`，而它的数据源
 * `workspace.list` 是**服务端按身份过滤过**的，所以界面上只看得到自己的
 * 工作区。但那是**渲染层**的约束：`skills.*` 的 `cwd` 是一个普通的 RPC 字段，
 * 用 fetch 手工构造请求就能填任意路径。前端过滤得再好也不构成安全边界。
 *
 * ## 为什么容器隔离兜不住这一条
 *
 * 本插件的 RPC 通道挂在宿主 `webServer` 的前缀路由上，处理函数运行在 **dsh
 * 宿主进程内、以 operator 身份**，直接走 `node:fs`，**不经过**隔离会话。因此
 * OpenSandbox/bwrap 那套「每租户一个 uid、POSIX 拒绝跨用户目录」的保护在这里
 * 完全不生效——root 身份能写任何目录。
 *
 * ## 身份从哪来
 *
 * `dsh-client-connection` 只在它自己的 `/api` 前缀路由里触发
 * `connection/request` waterfall，本插件的 `/capability-panel` **不在其中**；
 * 而 `requestRejection` 只回答「是否已登录」，返回的 peer 还是全进程共享的
 * 同一个 `browserPeer`，拿不到「是谁」。
 *
 * 所以身份由 dsh-mu-sandbox 通过 `connection.currentUser(request)` 提供，背后
 * 就是它 `/api` 墙上用的同一个 identity service——认证逻辑只有一份。
 * 该属性不存在时一律**拒绝**（fail closed），绝不退化成"无校验放行"。
 *
 * 可操作的宿主目录（roots）也**随身份一起下发**，而不是由本插件按
 * `workspaceParents` 重新推导。同一个部署事实只应有一个来源：让本插件自己
 * 再存一份父目录配置，就回到了"两层配置必须手工对齐"的老问题，而它不一致时
 * 只会表现为"所有操作都被拒绝"，极难定位。
 *
 * @module dsh-workspace-skill-mcp/shared/workspace-guard
 */

import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, basename, dirname, join, relative, resolve, sep } from "node:path";

/** 拒绝原因；调用方据此决定返回 401/403/503 还是业务错误。 */
export type GuardDenial =
  | { kind: "no-identity-service" }
  | { kind: "unauthenticated" }
  | { kind: "identity-unavailable"; message: string }
  | { kind: "no-workspace" }
  | { kind: "bad-path"; path: string }
  | { kind: "unsafe-entry" }
  | { kind: "out-of-workspace"; path: string; roots: string[] };

/** 通过校验后返回被规范化的绝对路径。 */
export type GuardResult = { ok: true; path: string } | { ok: false; denial: GuardDenial };

/**
 * 校验通过时附带的身份信息。
 *
 * `roots` 是调用者可以操作的宿主目录，由身份提供方（dsh-mu-sandbox）随
 * `currentUser` 一起下发，通常就是每个 workspace parent 下的
 * `<parent>/<username>`。本插件**不**自行推导这个布局。
 */
export interface GuardedIdentity {
  username: string;
  isAdmin: boolean;
  roots: string[];
}

/** 身份解析失败（区别于"未登录"）。 */
export class IdentityServiceUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityServiceUnavailable";
  }
}

/** 该路径是否为 `parent` 本身或其后代（两者都已 resolve）。 */
export function isInside(child: string, parent: string): boolean {
  if (typeof child !== "string" || typeof parent !== "string") return false;
  const target = resolve(child);
  const base = resolve(parent);
  if (target === base) return true;
  const rel = relative(base, target);
  if (rel === "") return true;
  // 只有独立的 `..` 段表示越界；`..foo` 是普通目录名，不是上溯。
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

/**
 * 把路径规范化到真实位置；**不存在的路径直接判失败**。
 *
 * 不存在就拒绝是刻意的：允许"尚不存在的路径"通过，等于给
 * `mkdir`/`writeFile` 留了一个可以把文件创建在任意位置的入口，
 * 而且让符号链接校验失去意义（链接目标存在与否会改变判定）。
 */
async function canonical(path: string): Promise<string | undefined> {
  if (typeof path !== "string" || path.trim().length === 0) return undefined;
  if (!isAbsolute(path)) return undefined;
  try {
    return await realpath(resolve(path));
  } catch {
    return undefined;
  }
}

/**
 * 规范化**可能尚不存在**的路径：对最长的现存前缀做 realpath，再拼回
 * 剩余的字面组件。
 *
 * 为什么需要它：身份提供方下发的 roots 是 `<parent>/<用户名>`，而用户目录
 * 在首次登录前并不存在，`realpath` 会直接失败。若因此退化成"字面比较"，
 * 一个经过符号链接的部署（`/alias/ws -> /real/ws`）就会出现：
 *
 *   下发 root  = /alias/ws/alice      （词法）
 *   cwd 真实路径 = /real/ws/alice/proj （realpath 之后）
 *   isInside → false → **整个部署全部拒绝**
 *
 * 对现存前缀做 realpath 之后两者口径一致；对尚不存在的尾部保持字面拼接，
 * 因为那部分还不可能是指向别处的链接。
 */
export async function canonicalizeLenient(path: string): Promise<string | undefined> {
  if (typeof path !== "string" || path.trim().length === 0) return undefined;
  if (!isAbsolute(path)) return undefined;
  const absolute = resolve(path);
  const missing: string[] = [];
  let current = absolute;
  for (;;) {
    let info;
    try {
      // 用 lstat 而不是“realpath 失败就当不存在”：broken symlink 也必须
      // 显式拒绝，否则它会被误当成尚未创建的普通目录。
      info = await lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return undefined;
      const parent = dirname(current);
      if (parent === current) return undefined;
      missing.push(basename(current));
      current = parent;
      continue;
    }

    try {
      const real = await realpath(current);
      if (missing.length > 0 && !info.isSymbolicLink() && !info.isDirectory()) return undefined;
      return missing.length === 0 ? real : join(real, ...missing.reverse());
    } catch {
      // 存在但 realpath 失败（例如 broken symlink）不能按“缺失尾部”继续上溯。
      return undefined;
    }
  }
}

/**
 * 解析调用者的身份。
 *
 * 依次尝试两条来源：
 *
 *   1. `connection.currentUser(request)` —— 由 dsh-mu-sandbox 发布，权威且
 *      与 `/api` 墙同源；
 *   2. `connection.currentUserOf()` —— 仅当请求**恰好**运行在
 *      `connection/request` 的 ALS frame 里时有效（`/api` 路由）。
 *
 * 两条都拿不到时返回 `{ kind: 'unauthenticated' }`；属性完全不存在时返回
 * `{ kind: 'no-identity-service' }`——这两种都必须导致拒绝，区别只在日志与
 * HTTP 语义（前者 401，后者 503 更利于运维定位"插件没装/版本不匹配"）。
 */
export async function resolveIdentity(
  connection: any,
  request: any,
): Promise<
  | { ok: true; user: { username: string; isAdmin?: boolean }; roots: string[] }
  | { ok: false; denial: GuardDenial }
> {
  if (connection === undefined || connection === null) {
    return { ok: false, denial: { kind: "no-identity-service" } };
  }
  const hasCurrentUser = typeof connection.currentUser === "function";
  const hasCurrentUserOf = typeof connection.currentUserOf === "function";
  if (!hasCurrentUser && !hasCurrentUserOf) {
    return { ok: false, denial: { kind: "no-identity-service" } };
  }

  let resolved: any;
  try {
    if (hasCurrentUser) {
      resolved = await connection.currentUser(request);
    } else {
      resolved = connection.currentUserOf();
    }
  } catch (error) {
    // 身份库故障必须可与"未登录"区分：让调用方回答 503 而不是把用户踢去重新登录。
    return {
      ok: false,
      denial: {
        kind: "identity-unavailable",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  const user = resolved?.user ?? resolved;
  if (user === undefined || user === null || typeof user.username !== "string" || user.username.trim().length === 0) {
    return { ok: false, denial: { kind: "unauthenticated" } };
  }
  // roots 必须由身份提供方给出。缺失就是"没有可操作的工作区"，而不是
  // "不限制"——多租户部署里一个没有根目录的账号什么也不该能写。
  const roots = Array.isArray(resolved?.workspaceRoots)
    ? resolved.workspaceRoots.filter((entry: unknown): entry is string => typeof entry === "string" && entry.length > 0)
    : [];
  return { ok: true, user: { username: user.username.trim(), isAdmin: user.isAdmin === true }, roots };
}

/**
 * 校验一个调用方提供的路径落在身份自己的根目录内。
 *
 * 判定顺序（任一步失败即拒绝）：
 *
 *   1. 身份已解析（由 {@link resolveIdentity} 保证）；
 *   2. 路径非空、绝对、且**已存在于磁盘**；
 *   3. 真实路径（realpath 之后）落在某个根目录内。
 *
 * 第 3 步用 realpath 而不是字符串前缀比较，是为了挡住 symlink 逃逸：租户
 * 可以在自己的目录里放一个指向别人目录的软链，`resolve()` 看不出来，只有
 * 真实路径能。
 */
export async function guardPath(
  path: unknown,
  identity: GuardedIdentity,
  options: { allowMissing?: boolean } = {},
): Promise<GuardResult> {
  if (typeof path !== "string" || path.trim().length === 0) {
    return { ok: false, denial: { kind: "bad-path", path: String(path) } };
  }
  const real = options.allowMissing === true
    ? await canonicalizeLenient(path)
    : await canonical(path);
  if (real === undefined) {
    return { ok: false, denial: { kind: "bad-path", path } };
  }
  // roots 可能尚未存在（首登用户的目录），也可能位于符号链接之后
  // （`/alias/ws -> /real/ws`）。两侧都用"最长现存前缀"规范化，口径才一致；
  // 否则 realpath 过的 cwd 永远无法与词法 root 匹配，整个部署全部拒绝。
  for (const root of identity.roots) {
    const normalizedRoot = (await canonicalizeLenient(root)) ?? root;
    if (isInside(real, normalizedRoot)) return { ok: true, path: real };
  }
  return { ok: false, denial: { kind: "out-of-workspace", path: real, roots: [...identity.roots] } };
}

/**
 * 校验一个**已经派生出来**的路径（技能根、技能条目、导出目标）仍落在
 * 调用者的某个根之内。
 *
 * 与 {@link guardPath} 的区别：这里要求目标**必须存在**，并且用它的
 * `realpath` 判定。这正是修复"根通过校验但内容在别处"的关键——
 * `.agents/skills` 或 `<name>.md` 本身可以是软链，字面路径在树内、
 * 真实目标在树外。
 */
export async function guardExistingPath(path: string, identity: GuardedIdentity): Promise<GuardResult> {
  return guardPath(path, identity);
}

/**
 * 校验一个技能条目的真实目标落在技能根之内。
 *
 * 条目可以是 `<name>.md`（flat）或 `<name>/`（directory），两者都可能是
 * 指向别处的软链。`read`/`export` 若直接跟随，就会把链接目标的内容交出去。
 *
 * @param entryPath 条目的字面路径
 * @param skillsRootReal **已经 realpath 过**的技能根
 */
export async function guardSkillEntry(
  entryPath: string,
  skillsRootReal: string,
): Promise<{ ok: true; path: string } | { ok: false; denial: GuardDenial }> {
  const real = await canonical(entryPath);
  if (real === undefined) return { ok: false, denial: { kind: "bad-path", path: entryPath } };
  if (!isInside(real, skillsRootReal)) {
    return { ok: false, denial: { kind: "out-of-workspace", path: real, roots: [skillsRootReal] } };
  }
  return { ok: true, path: real };
}

/**
 * 把拒绝原因渲染成面板可展示的错误文案。
 *
 * 刻意不把 root 列表以外的东西暴露给调用方：`out-of-workspace` 只回传
 * 一个泛化说法，避免把其他租户的目录名当作探测反馈。
 */
export function denialMessage(denial: GuardDenial): string {
  switch (denial.kind) {
    case "no-identity-service":
      return "工作区校验不可用：宿主未提供身份服务（dsh-mu-sandbox 版本过低或未启用），已拒绝对工作区的访问";
    case "unauthenticated":
      return "未登录或会话已失效，已拒绝对工作区的访问";
    case "identity-unavailable":
      return "身份服务暂时不可用，已拒绝对工作区的访问：" + denial.message;
    case "no-workspace":
      return "当前会话没有可操作的工作区";
    case "bad-path":
      return "工作区路径无效或不存在：" + denial.path;
    case "unsafe-entry":
      return "技能目录包含不允许的符号链接或异常条目，已拒绝";
    case "out-of-workspace":
      return "该路径不在当前用户的工作区内，已拒绝";
    default:
      return "工作区校验失败";
  }
}

/** 校验函数抛出的拒绝异常，携带结构化的拒绝原因。 */
export class WorkspaceDeniedError extends Error {
  readonly denial: GuardDenial;
  constructor(denial: GuardDenial) {
    super(denialMessage(denial));
    this.name = "WorkspaceDeniedError";
    this.denial = denial;
  }
}

/** 校验 + 拒绝时抛错的便捷封装，供必须拿到路径的调用点使用。 */
export async function requireOwnedPath(path: unknown, identity: GuardedIdentity): Promise<string> {
  const result = await guardPath(path, identity);
  if (result.ok) return result.path;
  throw new WorkspaceDeniedError(result.denial);
}
