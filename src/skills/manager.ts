/**
 * 传输无关的 skills 域服务（挂载为 `ctx.capabilityPanel.skills`）。
 *
 * 只管理**项目级** skill：根目录固定为 `<项目根>/.agents/skills`，直接读盘
 * 拿到 path/format 等管理列表需要的信息。
 *
 * 写入一律经由 `crud.ts`。启停与调用方向只写 frontmatter 的扁平调用键
 * （`disable-model-invocation` / `user-invocable`）——宿主的目录注入 /
 * `skill` 工具 / `/name` 注入三条链路都原生读这两个键（文件 watcher 使改动
 * 下一步即生效），本插件不维护任何平行的禁用状态。
 *
 * ## 多租户：每个入口都先过工作区归属校验
 *
 * 本服务运行在宿主进程内、以 operator 权限直接操作 `node:fs`，**不经过**
 * 隔离会话，所以容器的每用户 uid 隔离在这里不起作用。`cwd` 是调用方提供的
 * 普通 RPC 字段，前端下拉框的过滤只是渲染层约束，不能当作安全边界。
 *
 * 因此每个方法都先调用 {@link resolveIdentity} + {@link guardPath}：身份来自
 * dsh-mu-sandbox 发布的 `connection.currentUser`，路径必须落在该身份自己的
 * `<workspaceParent>/<用户名>` 内。拿不到身份即拒绝（fail closed）。
 *
 * 校验放在**这一层**而不是 `remote.ts` 的路由表里：所有入口和将来新增的
 * endpoint 都必然经过这些方法，路由表的 switch 则容易漏。
 *
 * @module dsh-workspace-skill-mcp/skills/manager
 */

import { projectSkillsDir } from "./roots.js";
import { inspectSkillEntry, readSkill, resourceDirectory, skillFilePath } from "./disk.js";
import {
  createSkill,
  listSkillEntries,
  readSkillDetail,
  removeSkill,
  setSkillEnabled,
  setSkillInvocation,
  updateSkill,
} from "./crud.js";
import { installFromUrl } from "./download.js";
import { exportSkillFiles, exportToPath, installFromFiles, installFromPath } from "./transfer.js";
import type { TransferFile } from "./transfer.js";
import { listSkillLibrary, resolveLibraryDir, resolveLibraryEntry } from "./library.js";
import type { SkillLibraryView } from "./library.js";
import { invocationPolicy } from "./types.js";
import type { InvocationPolicy, SkillFormat, SkillSource, SkillSummaryView } from "./types.js";
import {
  canonicalizeLenient,
  denialMessage,
  guardPath,
  guardSkillEntry,
  resolveIdentity,
  WorkspaceDeniedError,
} from "../shared/workspace-guard.js";
import type { GuardDenial, GuardedIdentity } from "../shared/workspace-guard.js";
import { isWithin } from "../shared/project-root.js";
import { isSkillName } from "./validate.js";

/** 项目级 skill 的来源标记。 */
const SOURCE: SourceMarker = "project-agents";
type SourceMarker = SkillSource;

/** 校验失败时统一返回的业务错误文案。 */
function denied(denial: GuardDenial): string {
  return denialMessage(denial);
}

/** 授权结果：调用者、校验过的 cwd、以及**派生并再次校验过**的技能根。 */
interface Authorized {
  identity: GuardedIdentity;
  /** realpath 之后的 cwd。 */
  cwd: string;
  /** 已确认落在调用者树内的技能根（`<项目根>/.agents/skills`）。 */
  skillsRoot: string;
  /** 技能根的 realpath；条目级校验以它为准。 */
  skillsRootReal: string;
}

/**
 * 每个域方法共享的校验前置。
 *
 * 分三步，缺一不可：
 *
 *   1. 解析身份（拿不到即拒绝）；
 *   2. 校验 `cwd` 归属（realpath 之后必须落在调用者自己的树内）；
 *   3. **校验由 cwd 派生出的技能根**——这是关键。`cwd` 合法不代表
 *      `projectSkillsDir(cwd)` 合法：项目根是向上找到的，可以经由软链或
 *      共享祖先的标记跑到租户树之外。校验对象必须是最终要操作的那个路径，
 *      而不是它的输入。
 *
 * 第 3 步做两件事：先用 `stopAt` 把上溯限制在调用者自己的根内（软链不算
 * 项目标记，见 `project-root.ts`），再对结果做一次归属校验兜底。
 */
async function authorize(
  connection: unknown,
  request: unknown,
  cwd: unknown,
): Promise<{ ok: true } & Authorized | { ok: false; error: string }> {
  const identityResult = await resolveIdentity(connection, request);
  if (!identityResult.ok) return { ok: false, error: denied(identityResult.denial) };

  if (typeof cwd !== "string" || cwd.trim().length === 0) {
    return { ok: false, error: denied({ kind: "no-workspace" }) };
  }

  // roots 由身份提供方给出（dsh-mu-sandbox 从 workspaceParents 计算），
  // 本服务不保留第二份布局。空列表表示"该账号没有可操作的工作区"。
  //
  // 这里**再规范化一次**：提供方可能下发词法路径（旧版本、或 parent 位于
  // 符号链接之后），而 cwd 是 realpath 过的。两侧口径不一致会让整个部署
  // 全部拒绝。提供方也做同样的事，这里是纵深防御。
  const normalizedRoots: string[] = [];
  for (const root of identityResult.roots) {
    normalizedRoots.push((await canonicalizeLenient(root)) ?? root);
  }
  const identity: GuardedIdentity = {
    username: identityResult.user.username,
    isAdmin: identityResult.user.isAdmin === true,
    roots: normalizedRoots,
  };
  if (identity.roots.length === 0) {
    return { ok: false, error: denied({ kind: "out-of-workspace", path: String(cwd), roots: [] }) };
  }

  const guarded = await guardPath(cwd, identity);
  if (!guarded.ok) return { ok: false, error: denied(guarded.denial) };

  // 用**校验过的** cwd 去找项目根，并把它限制在这个 cwd 所属的树内。
  // roots 已规范化，因此这里与 realpath 过的 cwd 同口径。
  const stopAt = identity.roots.find((root) => isWithin(guarded.path, root));
  if (stopAt === undefined) {
    // guardPath 已保证它在某个 root 内；走到这里说明两者口径不一致，拒绝。
    return { ok: false, error: denied({ kind: "out-of-workspace", path: guarded.path, roots: [...identity.roots] }) };
  }
  let skillsRoot: string;
  try {
    skillsRoot = projectSkillsDir(guarded.path, { stopAt });
  } catch (error) {
    return { ok: false, error: denied({ kind: "bad-path", path: guarded.path }) };
  }
  // 兜底：派生根必须仍在该树内。软链不算项目标记后这里通常恒成立，
  // 但任何新的派生逻辑都不能绕过它。
  if (!isWithin(skillsRoot, stopAt)) {
    return { ok: false, error: denied({ kind: "out-of-workspace", path: skillsRoot, roots: [...identity.roots] }) };
  }
  // 字面通过还不够：`.agents/skills` 本身可以是软链，字面在树内、真实目标
  // 在树外。存在时必须再校验 realpath。
  // stopAt 已规范化，直接比较即可。
  const realRoot = await canonicalizeLenient(skillsRoot);
  if (realRoot === undefined) {
    return { ok: false, error: denied({ kind: "bad-path", path: skillsRoot }) };
  }
  if (!isWithin(realRoot, stopAt)) {
    return { ok: false, error: denied({ kind: "out-of-workspace", path: realRoot, roots: [...identity.roots] }) };
  }
  return { ok: true, identity, cwd: guarded.path, skillsRoot, skillsRootReal: realRoot };
}

/**
 * 逐个校验技能条目的真实目标。
 *
 * 条目本身（`<name>.md` / `<name>/`）可以是软链，`read` 和 `export` 若直接
 * 跟随就会把链接目标的内容交出去。这里在触盘之前把整批名字过滤掉，
 * 被拒的条目**不会**出现在列表里，也读不到。
 */
async function filterOwnedEntries(
  rootReal: string,
  entries: Array<{ name: string; format: SkillFormat }>,
): Promise<Array<{ name: string; format: SkillFormat }>> {
  const kept: Array<{ name: string; format: SkillFormat }> = [];
  for (const entry of entries) {
    const inspection = await inspectSkillEntry(rootReal, entry.name);
    if (inspection.hasSymlink) continue;
    const literal = skillFilePath(rootReal, entry.name, entry.format);
    const guarded = await guardSkillEntry(literal, rootReal);
    if (guarded.ok) kept.push(entry);
  }
  return kept;
}

/**
 * 校验单个技能条目（flat 的 `<name>.md` 或 directory 的 `<name>/`）。
 *
 * 两种布局都试：名字非法或两种布局都不存在时由后续逻辑给出"未找到"，
 * 这里只负责拒绝"存在但真实目标在根外"的条目。
 */
type EntryGuard =
  | { ok: true; format?: SkillFormat }
  | { ok: false; error: string };

async function guardEntryOf(rootReal: string, name: unknown): Promise<EntryGuard> {
  if (!isSkillName(name)) return { ok: true };
  const entry = await inspectSkillEntry(rootReal, name);
  if (entry.hasSymlink) {
    return { ok: false, error: denied({ kind: "unsafe-entry" }) };
  }
  if (entry.format !== undefined) {
    const literal = entry.format === "flat" ? entry.flatPath : entry.skillPath;
    const guarded = await guardSkillEntry(literal, rootReal);
    if (!guarded.ok) return { ok: false, error: denied(guarded.denial) };
  }
  return { ok: true, format: entry.format };
}

/** 构建 `ctx.capabilityPanel.skills` 服务。 */
export function createService(
  config: { skillLibrary?: string; connection?: unknown; getConnection?: () => unknown } = {},
) {
  /** 供「从技能库安装」使用的预置目录；未配置时为 undefined。 */
  const libraryDir = resolveLibraryDir(config.skillLibrary);
  /**
   * 宿主 connection 服务（提供 currentUser 身份交接）。
   *
   * **按请求解析**，不在创建时固定：本插件可能比 connection 先加载，
   * 那时 `ctx.get('connection')` 还是 undefined，若把它捕获下来，之后
   * 服务就位也不会更新，所有需要身份的操作会永久失败直到重启。
   * 传了 `getConnection` 时每次都重新读取，否则退回静态引用（测试用）。
   */
  const resolveConnection = (): unknown =>
    typeof config.getConnection === "function" ? config.getConnection() : config.connection;

  /** 项目级 skill 的只读磁盘视图（按名称排序）。 */
  async function list(cwd?: string, request?: unknown) {
    const auth = await authorize(resolveConnection(), request, cwd);
    if (!auth.ok) return { ok: false as const, errors: [auth.error] };
    const root = auth.skillsRootReal;
    // 条目本身可能是软链；只保留真实目标仍在根内的那些。
    const entries = await filterOwnedEntries(root, await listSkillEntries(root));
    const loaded = await Promise.all(
      entries.map(async ({ name, format }) => {
        const parsed = await readSkill(root, name, format);
        if (parsed === undefined) return undefined;
        return summaryView({
          name: parsed.spec.name,
          description: parsed.spec.description,
          whenToUse: parsed.spec.whenToUse,
          invocation: invocationPolicy(parsed.spec.invocation),
          format,
          filePath: skillFilePath(root, name, format),
          resourceDirectory: format === "directory" ? resourceDirectory(root, name) : undefined,
        });
      }),
    );
    return loaded.filter((view): view is SkillSummaryView => view !== undefined).sort((a, b) => a.name.localeCompare(b.name));
  }

  return {
    list,
    /** 创建 skill；目标根固定 `<项目根>/.agents/skills`。 */
    async create(
      input: { cwd?: string; format: SkillFormat; spec: unknown; body: string; overwrite?: boolean },
      request?: unknown,
    ) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      return createSkill({
        root: auth.skillsRootReal,
        format: input.format,
        spec: input.spec as never,
        body: input.body,
        overwrite: input.overwrite,
      });
    },
    /** 更新 skill。 */
    async update(input: { cwd?: string; name: string; spec: unknown; body: string }, request?: unknown) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      return updateSkill({
        root: auth.skillsRootReal,
        name: input.name,
        format: entry.format,
        spec: input.spec as never,
        body: input.body,
      });
    },
    /** 删除 skill。 */
    async remove(input: { cwd?: string; name: string }, request?: unknown) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      return removeSkill(auth.skillsRootReal, input.name, entry.format);
    },
    /** 一键启用/禁用 skill；只写 frontmatter 调用键，宿主原生生效。 */
    async setEnabled(input: { cwd?: string; name: string; enabled: boolean }, request?: unknown) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      return setSkillEnabled({
        root: auth.skillsRootReal,
        name: input.name,
        format: entry.format,
        enabled: input.enabled,
      });
    },
    /** 细粒度调节调用方式：模型/用户两个方向分别启用或禁用。 */
    async setInvocation(
      input: { cwd?: string; name: string; modelInvocable: boolean; userInvocable: boolean },
      request?: unknown,
    ) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      return setSkillInvocation({
        root: auth.skillsRootReal,
        name: input.name,
        format: entry.format,
        modelInvocable: input.modelInvocable,
        userInvocable: input.userInvocable,
      });
    },
    /** 读取 skill 详情。 */
    async read(input: { cwd?: string; name: string }, request?: unknown) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      // 先确认条目真实目标在根内，再读——软链条目不能按名字读出去。
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      return readSkillDetail(auth.skillsRootReal, input.name, entry.format);
    },
    /** 技能库目录下的可安装条目（供安装对话框下拉框使用）。 */
    async sources(): Promise<SkillLibraryView> {
      return listSkillLibrary(libraryDir);
    },
    /**
     * 安装 skill：`entry` 从预置技能库选择，`url` 走 HTTP 下载
     * （GitHub 仓库 / .zip / raw .md），`files` 走客户端上传落盘。
     */
    async install(
      input: {
        cwd?: string;
        entry?: string;
        url?: string;
        files?: TransferFile[];
        overwrite?: boolean;
      },
      request?: unknown,
    ) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      const root = auth.skillsRootReal;
      if (typeof input.entry === "string" && input.entry.length > 0) {
        if (libraryDir === undefined) {
          return { ok: false, errors: ["skill library is not configured (set skillLibrary or DSH_SKILL_LIBRARY)"] };
        }
        const sourcePath = resolveLibraryEntry(libraryDir, input.entry);
        if (sourcePath === undefined) {
          return { ok: false, errors: [`invalid skill library entry "${input.entry}"`] };
        }
        return installFromPath({ root, sourcePath, overwrite: input.overwrite });
      }
      if (typeof input.url === "string" && input.url.length > 0) {
        return installFromUrl({ root, url: input.url, overwrite: input.overwrite });
      }
      if (Array.isArray(input.files)) {
        return installFromFiles({ root, files: input.files, overwrite: input.overwrite });
      }
      return { ok: false, errors: ["install requires an entry, a url, or a files list"] };
    },
    /**
     * 导出 skill：给 `destDir` 复制到宿主目录；否则读成 base64 文件清单。
     *
     * `destDir` 是**第二个必须独立校验的路径**——`cwd` 合法不代表目标目录合法，
     * 不校验它等于给了任意路径写 + 覆盖前 `rm -rf` 的入口。
     */
    async export(
      input: { cwd?: string; name: string; destDir?: string; overwrite?: boolean },
      request?: unknown,
    ) {
      const auth = await authorize(resolveConnection(), request, input.cwd);
      if (!auth.ok) return { ok: false, errors: [auth.error] };
      // 条目级校验：flat 导出会直接把链接目标的内容读出来，因此必须先
      // 确认 `<name>.md` / `<name>/` 的真实目标仍在技能根内。
      const entry = await guardEntryOf(auth.skillsRootReal, input.name);
      if (!entry.ok) return { ok: false, errors: [entry.error] };
      const root = auth.skillsRootReal;
      if (typeof input.destDir === "string" && input.destDir.length > 0) {
        const dest = await guardPath(input.destDir, auth.identity, { allowMissing: true });
        if (!dest.ok) return { ok: false, errors: [denied(dest.denial)] };
        return exportToPath({
          root,
          name: input.name,
          destDir: dest.path,
          format: entry.format,
          overwrite: input.overwrite,
        });
      }
      return exportSkillFiles(root, input.name, entry.format);
    },
  };
}

/** 组装一行面板摘要（可选字段缺省时不输出，减少序列化噪音）。 */
function summaryView(input: {
  name: string;
  description: string;
  whenToUse: string | undefined;
  invocation: InvocationPolicy;
  format: SkillFormat;
  /** skill 文件的绝对路径（directory 为 SKILL.md，flat 为 <name>.md）。 */
  filePath: string;
  /** directory 布局时的资源基准目录（flat 为 undefined）。 */
  resourceDirectory: string | undefined;
}): SkillSummaryView {
  return {
    name: input.name,
    description: input.description,
    ...(input.whenToUse !== undefined ? { whenToUse: input.whenToUse } : {}),
    invocation: input.invocation,
    source: SOURCE,
    format: input.format,
    path: input.filePath,
    ...(input.resourceDirectory !== undefined ? { resourceDirectory: input.resourceDirectory } : {}),
  };
}

export { WorkspaceDeniedError };
