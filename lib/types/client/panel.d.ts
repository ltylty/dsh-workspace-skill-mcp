/**
 * Capability Panel 的 React 视图（侧栏底部按钮弹出的浮层面板）。
 *
 * 面板当前只有一个能力域：
 *   - Skills：当前工作区项目级技能（`<项目根>/.agents/skills`）。
 *
 * 项目级 MCP 管理已整体移除（stdio 条目会在宿主进程内以 operator 身份执行，
 * 与多租户模型冲突），见 `remote.ts` 的说明。
 *
 * 工作区在左侧平铺为导航列表（不用下拉），默认高亮当前会话的工作区；
 * 点击任一行即把面板切换到该工作区。
 *
 * @module dsh-workspace-skill-mcp/client/panel
 */
import type { CapabilityPanelApi } from "./api.js";
/** 面板根组件：头部（标题 + 当前工作区 + 关闭按钮 + 域 Tab）+ 当前域视图。 */
export declare function CapabilityPanel({ api }: {
    api: CapabilityPanelApi;
}): import("react").JSX.Element;
/**
 * 主面板整页：侧栏「工作区技能」导航行选中后渲染在主内容区。
 */
export declare function WorkspaceSkillsPage({ api }: {
    api: CapabilityPanelApi;
}): import("react").JSX.Element;
/**
 * 侧栏导航行图标（由宿主传入尺寸；currentColor 跟随选中/悬停色）。
 */
export declare function WorkspaceSkillsIcon({ size }: {
    size: number;
}): import("react").JSX.Element;
