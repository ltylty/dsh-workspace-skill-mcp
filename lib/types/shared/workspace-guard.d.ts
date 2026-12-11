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
/** 拒绝原因；调用方据此决定返回 401/403/503 还是业务错误。 */
export type GuardDenial = {
    kind: "no-identity-service";
} | {
    kind: "unauthenticated";
} | {
    kind: "identity-unavailable";
    message: string;
} | {
    kind: "no-workspace";
} | {
    kind: "bad-path";
    path: string;
} | {
    kind: "unsafe-entry";
} | {
    kind: "out-of-workspace";
    path: string;
    roots: string[];
};
/** 通过校验后返回被规范化的绝对路径。 */
export type GuardResult = {
    ok: true;
    path: string;
} | {
    ok: false;
    denial: GuardDenial;
};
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
export declare class IdentityServiceUnavailable extends Error {
    constructor(message: string);
}
/** 该路径是否为 `parent` 本身或其后代（两者都已 resolve）。 */
export declare function isInside(child: string, parent: string): boolean;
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
export declare function canonicalizeLenient(path: string): Promise<string | undefined>;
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
export declare function resolveIdentity(connection: any, request: any): Promise<{
    ok: true;
    user: {
        username: string;
        isAdmin?: boolean;
    };
    roots: string[];
} | {
    ok: false;
    denial: GuardDenial;
}>;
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
export declare function guardPath(path: unknown, identity: GuardedIdentity, options?: {
    allowMissing?: boolean;
}): Promise<GuardResult>;
/**
 * 校验一个**已经派生出来**的路径（技能根、技能条目、导出目标）仍落在
 * 调用者的某个根之内。
 *
 * 与 {@link guardPath} 的区别：这里要求目标**必须存在**，并且用它的
 * `realpath` 判定。这正是修复"根通过校验但内容在别处"的关键——
 * `.agents/skills` 或 `<name>.md` 本身可以是软链，字面路径在树内、
 * 真实目标在树外。
 */
export declare function guardExistingPath(path: string, identity: GuardedIdentity): Promise<GuardResult>;
/**
 * 校验一个技能条目的真实目标落在技能根之内。
 *
 * 条目可以是 `<name>.md`（flat）或 `<name>/`（directory），两者都可能是
 * 指向别处的软链。`read`/`export` 若直接跟随，就会把链接目标的内容交出去。
 *
 * @param entryPath 条目的字面路径
 * @param skillsRootReal **已经 realpath 过**的技能根
 */
export declare function guardSkillEntry(entryPath: string, skillsRootReal: string): Promise<{
    ok: true;
    path: string;
} | {
    ok: false;
    denial: GuardDenial;
}>;
/**
 * 把拒绝原因渲染成面板可展示的错误文案。
 *
 * 刻意不把 root 列表以外的东西暴露给调用方：`out-of-workspace` 只回传
 * 一个泛化说法，避免把其他租户的目录名当作探测反馈。
 */
export declare function denialMessage(denial: GuardDenial): string;
/** 校验函数抛出的拒绝异常，携带结构化的拒绝原因。 */
export declare class WorkspaceDeniedError extends Error {
    readonly denial: GuardDenial;
    constructor(denial: GuardDenial);
}
/** 校验 + 拒绝时抛错的便捷封装，供必须拿到路径的调用点使用。 */
export declare function requireOwnedPath(path: unknown, identity: GuardedIdentity): Promise<string>;
