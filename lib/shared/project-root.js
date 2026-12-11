/**
 * 项目根目录探测——skills 域的基础工具。
 *
 * 能力配置统一落在项目根的 `.agents` 目录：skill 在 `.agents/skills`。
 * 向上查找"项目根"是定位这个路径的前提，因此把这段逻辑收拢在这里。
 *
 * ## 多租户下的两条硬约束
 *
 * 本函数决定"技能写到哪个目录"，而这个目录是在**宿主进程里以 operator
 * 权限**直接读写的（不经过隔离会话），所以它的返回值必须受调用者的工作区
 * 约束。历史实现有两处可越界：
 *
 *   1. **软链冒充项目标记**。原先用 `existsSync` 判断 `.agents` / `.git` /
 *      `dsh.json` 是否存在，而 `existsSync` 会跟随软链。租户只要在自己项目里
 *      `ln -s /别人的/.agents .agents`，就会被判定为"项目根"，随后
 *      `projectSkillsDir()` 拼出的 `.agents/skills` 实际指向别人的目录。
 *      Linux 上普通用户即可创建软链，因此这不是理论风险。
 *      → 现在改用 `lstatSync`：**软链不算项目标记**。
 *
 *   2. **上溯越过租户树**。原先一路走到文件系统根，若共享祖先（例如
 *      `workspaceParent` 本身）恰好带项目标记，技能根就落到所有租户共享的
 *      位置，写进去的技能会对所有人生效。
 *      → 现在接受 `stopAt`：最多上溯到调用者自己的根目录。
 *
 * @module dsh-workspace-skill-mcp/shared/project-root
 */
import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
/** 判定一个目录属于"项目根"的标记（命中其一即算）。 */
const PROJECT_MARKERS = [".git", ".agents", "dsh.json"];
/**
 * 判断 `child` 是否位于 `parent` 之内（含相等）。
 *
 * 用 `path.relative` 而不是字符串前缀：前缀比较会把 `/a/bc` 误判为
 * `/a/b` 的子路径。判断越界时只看**真正的 `..` 段**——`startsWith("..")`
 * 会把合法目录 `..foo` 误判为越界。
 *
 * 纯字面比较，不做 realpath：调用方传入的两个路径都应当是已经规范化过的
 * 绝对路径。这里刻意不跟随软链，因为软链本身就是本模块要防的东西。
 */
export function isWithin(child, parent) {
    const target = resolve(child);
    const base = resolve(parent);
    if (target === base)
        return true;
    const rel = relative(base, target);
    if (rel === "")
        return true;
    // 只有独立的 `..` 段表示越界；`..foo` 是普通目录名。
    return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
/**
 * 从 `cwd` 向上逐级查找项目根。
 *
 * 向上走到第一个含项目标记的祖先目录即停。护栏：
 *
 *   - **软链不算标记**（见 {@link hasProjectMarker}）；
 *   - **用户主目录永远不被当作祖先级项目根**——主目录下常带 `.agents` /
 *     `dsh.json` 等工具目录，若放行，主目录下任意无标记的子目录都会被误判；
 *   - **`stopAt` 是上溯的硬边界**：它只负责"阻止继续上溯"，一旦走到它还没
 *     命中标记，就回退到**原始 cwd**（不是 `stopAt`）。多租户部署必须传这个
 *     参数，否则共享祖先上的标记会把技能根带出租户树；
 *   - 找不到任何标记时回退到**原始 cwd**，而不是向上走到文件系统根。
 *
 * 为什么回退到 `cwd` 而不是 `stopAt`：`stopAt` 通常是租户根
 * （`<parent>/<工号>`），把无标记项目的技能都放到那里会让**所有无标记项目
 * 共享同一份技能**，而且面板在"当前项目"下看不到刚创建的内容——宿主发现
 * 技能的路径是 `<cwd>/.agents/skills`。
 *
 * @param cwd 起始目录（工作区路径），须为绝对路径
 * @param options.stopAt 上溯不得越过的目录；传了它，返回值保证在其之内
 * @returns 项目根绝对路径
 */
export function findProjectRoot(cwd, options = {}) {
    const start = resolve(cwd);
    const home = resolve(homedir());
    const stopAt = typeof options.stopAt === "string" && options.stopAt.length > 0 ? resolve(options.stopAt) : undefined;
    // cwd 必须在边界内，否则任何"向上找"都只会离它更远。直接拒绝比回退到
    // cwd 更安全：走到这一步说明调用方的工作区校验已经出问题了。
    if (stopAt !== undefined && !isWithin(start, stopAt)) {
        throw new Error(`project root is outside the allowed workspace: ${start}`);
    }
    let current = start;
    while (true) {
        if (hasProjectMarker(current) && !(current === home && current !== start))
            return current;
        // 到达边界仍未命中：回退到原始 cwd，而不是边界本身。
        if (stopAt !== undefined && current === stopAt)
            return start;
        const parent = dirname(current);
        if (parent === current)
            return start;
        // 防御：dirname 不会跳出 stopAt，但显式断言让不变量可读。
        if (stopAt !== undefined && !isWithin(parent, stopAt))
            return start;
        current = parent;
    }
}
/**
 * 判断一个目录下是否存在任一项目标记。
 *
 * 用 `lstatSync` 而非 `existsSync`：**软链不算标记**。否则租户在自己项目里
 * 放一个指向他人 `.agents` 的软链，就能把技能根引到别人的目录去。
 * 任何 stat 错误（不存在、无权限）都视为"没有标记"。
 */
function hasProjectMarker(dir) {
    for (const marker of PROJECT_MARKERS) {
        try {
            const stat = lstatSync(join(dir, marker));
            if (stat.isSymbolicLink())
                continue;
        }
        catch {
            continue;
        }
        return true;
    }
    return false;
}
