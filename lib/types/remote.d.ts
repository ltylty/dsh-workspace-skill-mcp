/**
 * 宿主端 ⇄ 客户端传输接线：走连接服务的泛型 RPC 通道。
 *
 *   - 宿主端：在 `webServer` 上挂 `/capability-panel` 前缀路由；
 *   - 客户端：`ctx.get("connection").rpc.call("/capability-panel", endpoint, payload, signal)`。
 *
 * handler 签名是 `(endpoint, payload, request) -> value`。endpoint 按域前缀
 * 命名，当前只有 `skills.*` 一个域（MCP 域已整体移除，见下方说明）。
 * 所有返回值统一包一层 {@link RpcResult} 信封。
 *
 * ## 为什么 MCP 域被移除
 *
 * 项目级 MCP 配置（`<项目根>/.mcp.json`）的 stdio 条目会被 `dsh-mcp-client`
 * 以 `StdioClientTransport` **在宿主进程里以 operator 身份执行任意命令**，
 * 而 `.mcp.json` 本身位于租户可写的项目目录内。这条链路与多租户模型天然
 * 冲突：任何能让租户写入该文件的路径，都等于让租户拿到宿主 root。
 *
 * 因此整件事从入口到执行全部移除：没有 `mcp.*` endpoint，不再构造 MCP
 * 管理器，也**不再监听 `agent/created` 去挂载**——后者是关键，只要 loader
 * 还在跑，磁盘上既有的 `.mcp.json` 依然会被读取并执行。
 *
 * ## 身份
 *
 * `/capability-panel` 是插件自有的 `webServer` 前缀路由，**不经过**
 * `connection/request` waterfall（那条只挂在 `dsh-client-connection` 自己的
 * `/api` 路由上）。所以这里把**原始 request** 传给各域服务，由它们在真正
 * 触盘之前用 `connection.currentUser(request)` 解析身份并校验工作区归属。
 *
 * @module dsh-workspace-skill-mcp/remote
 */
import { CHANNEL } from "./channel.js";
export { CHANNEL };
/**
 * RPC 通道的业务信封。
 *
 * 传输层**恒为 `{ ok: true }`**：连接通道对每个服务器响应做 zod 校验，
 * 插件的通用失败不属于宿主 RpcError 的判别联合，因此失败一律包成业务
 * 信封 `{ ok: true, value: { ok: false, errors } }`，由客户端适配器
 * （api-adapter）归一。
 */
export type RpcResult = {
    ok: true;
    value: unknown;
};
/** 业务失败信封（挂在 RpcResult.value 上）。 */
export interface BusinessFailure {
    ok: false;
    errors: string[];
}
/** 被路由的服务形状（当前只有 skills 域）。 */
export interface PanelRpcService {
    skills: {
        list(cwd?: string, request?: unknown): Promise<unknown>;
        read(input: unknown, request?: unknown): Promise<unknown>;
        create(input: unknown, request?: unknown): Promise<unknown>;
        update(input: unknown, request?: unknown): Promise<unknown>;
        remove(input: unknown, request?: unknown): Promise<unknown>;
        setEnabled(input: unknown, request?: unknown): Promise<unknown>;
        setInvocation(input: unknown, request?: unknown): Promise<unknown>;
        sources(): Promise<unknown>;
        install(input: unknown, request?: unknown): Promise<unknown>;
        export(input: unknown, request?: unknown): Promise<unknown>;
    };
}
/**
 * 把 `(endpoint, payload)` 路由到服务并规范化结果。
 *
 * `request` 会原样透传给域服务，用于解析调用者身份。域服务在入口处做工作区
 * 归属校验——**校验不在这里**，因为路由表是个 switch，新增 endpoint 容易漏，
 * 而每个 endpoint 最终都要经过域方法。
 */
export declare function handleEndpoint(service: PanelRpcService, endpoint: string, payload: unknown, request?: unknown, _signal?: AbortSignal): Promise<RpcResult>;
/**
 * 挂载插件自有的 HTTP RPC 通道。
 *
 * 不用 `connection.rpc.handle(...)`（当前宿主实现里它的 owner 解析成
 * connection 自己的 ctx，缺 `webServer` inject，会恒定抛错），改用三个
 * 公开 API：
 *
 *   - `ctx.inject(["connection", "webServer"], ...)`：等两端服务就位再挂；
 *   - `connection.requestRejection(req)`：Host/Origin 信任 + 会话认证；
 *   - `webServer.register({ kind: "prefix", path: CHANNEL, handler })`：前缀路由。
 *
 * 线上信封与 `dsh-client-connection` 客户端一致：请求
 * `{ type: "client-request", rpcId, method, payload }`，响应
 * `{ type: "server-response", rpcId, result }`。
 *
 * 注意 `requestRejection` 只回答"是否已登录"，**不提供身份**：它返回的 peer
 * 是全进程共享的同一个 `browserPeer`。租户隔离由各域服务在入口处完成。
 */
export declare function mountRpcChannel(ctx: any, service: PanelRpcService): () => void;
