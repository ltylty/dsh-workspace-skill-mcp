window.__ModuleLoader__.load({
	id: "dsh-workspace-skill-mcp",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region src/channel.ts
		/**
		* RPC 通道名常量——宿主端与浏览器端共享的唯一通道标识。
		*
		* 面板的宿主服务（skills / mcp 两个域）与浏览器客户端之间不开放插件的
		* `/api` 单次路由表（见 remote.ts 的详细说明），统一走这条泛型通道通信：
		*
		*   - 宿主端：在 `webServer` 上挂前缀路由（见 remote.ts 的 mountRpcChannel，
		*     不用 `connection.rpc.handle`——当前宿主版本里它拿不到 `webServer`）；
		*   - 客户端：`ctx.get("connection").rpc.call("/capability-panel", endpoint,
		*     payload, signal)`（宿主端实现的就是这条通道的线上信封）。
		*
		* 两端源码各自 import 这个常量，而不是各自硬编码字符串，避免通道名拼写漂移：
		* 改名只需要动这一处。
		*
		* @module dsh-workspace-skill-mcp/channel
		*/
		const CHANNEL = "/capability-panel";
		//#endregion
		//#region src/client/api-adapter.ts
		/**
		* `CapabilityPanelApi` 的 Web 客户端适配器：每个调用都走插件自有 RPC 通道
		* （`/capability-panel`，见 channel.ts），endpoint 按域前缀命名
		* （`skills.*` / `mcp.*`，见 remote.ts 的路由表）。
		*
		* 这里负责：包上信封 → 调用通道 → 解信封（失败抛错）→ 把宿主返回的
		* 普通对象投影成客户端类型。
		*
		* @module dsh-workspace-skill-mcp/client/api-adapter
		*/
		/** 构建传输无关的面板 API（RPC 实现）。 */
		function createPanelApi(deps) {
			/** 调用一次宿主 RPC，并把响应归一成与旧信封同构的 RawResult。 */
			async function rpc(endpoint, payload, signal) {
				const raw = await deps.rpc.call(CHANNEL, endpoint, payload, signal);
				if (raw && typeof raw === "object" && "ok" in raw) {
					const record = raw;
					if (record.ok === true && record.value !== null && typeof record.value === "object") {
						const inner = record.value;
						if (inner.ok === false && Array.isArray(inner.errors)) {
							const { ok: _ok, errors, ...rest } = inner;
							return {
								ok: false,
								errors,
								...rest
							};
						}
						return raw;
					}
					return {
						ok: false,
						errors: Array.isArray(record.errors) ? record.errors : [typeof record.message === "string" ? record.message : "操作失败"]
					};
				}
				return {
					ok: false,
					errors: [`unexpected response from ${CHANNEL}`]
				};
			}
			/**
			* 解开双层信封：宿主把业务结果包进 RPC 信封 `{ ok: true, value }`，
			* 所以信封 ok 不代表业务成功。value 自身带 ok 字段时以业务层为准。
			*/
			function unwrap(result) {
				if (result.ok && result.value !== null && typeof result.value === "object" && "ok" in result.value) return result.value;
				return result;
			}
			return {
				skills: {
					async list() {
						const result = await rpc("skills.list", { cwd: deps.currentWorkspaceCwd() });
						if (!result.ok) throw new Error(result.errors.join("; "));
						return result.value.filter((v) => v !== null && typeof v === "object").map(toSummary);
					},
					async read(name) {
						const result = await rpc("skills.read", {
							name,
							cwd: deps.currentWorkspaceCwd()
						});
						if (!result.ok) throw new Error(result.errors.join("; "));
						const detail = result.value;
						if (detail === void 0) return void 0;
						return detail;
					},
					async create(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.create", {
							...input,
							cwd
						}));
					},
					async update(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.update", {
							...input,
							cwd
						}));
					},
					async remove(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.remove", {
							...input,
							cwd
						}));
					},
					async setEnabled(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.setEnabled", {
							...input,
							cwd
						}));
					},
					async setInvocation(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.setInvocation", {
							...input,
							cwd
						}));
					},
					async installUpload(input) {
						const cwd = deps.currentWorkspaceCwd();
						return toInstallResult(unwrap(await rpc("skills.install", {
							...input,
							cwd
						})));
					},
					async sources() {
						const result = await rpc("skills.sources", {});
						if (!result.ok) throw new Error(result.errors.join("; "));
						return result.value;
					},
					async installFromLibrary(input) {
						const cwd = deps.currentWorkspaceCwd();
						return toInstallResult(unwrap(await rpc("skills.install", {
							...input,
							cwd
						})));
					},
					async installFromUrl(input) {
						const cwd = deps.currentWorkspaceCwd();
						return toInstallResult(unwrap(await rpc("skills.install", {
							...input,
							cwd
						})));
					},
					async exportFiles(input) {
						const cwd = deps.currentWorkspaceCwd();
						const result = unwrap(await rpc("skills.export", {
							...input,
							cwd
						}));
						if (!result.ok) return {
							ok: false,
							errors: result.errors
						};
						const self = result;
						if (!Array.isArray(self.files)) return {
							ok: false,
							errors: ["export returned no files"]
						};
						return {
							ok: true,
							name: typeof self.name === "string" ? self.name : input.name,
							format: self.format === "directory" ? "directory" : "flat",
							files: self.files
						};
					},
					async exportToPath(input) {
						const cwd = deps.currentWorkspaceCwd();
						return unwrap(await rpc("skills.export", {
							...input,
							cwd
						}));
					}
				},
				mcp: {
					async list() {
						const result = await rpc("mcp.list", { cwd: deps.currentWorkspaceCwd() });
						if (!result.ok) throw new Error(result.errors.join("; "));
						return result.value;
					},
					async upsert(input) {
						const cwd = deps.currentWorkspaceCwd();
						return rpc("mcp.upsert", {
							...input,
							cwd
						});
					},
					async remove(input) {
						const cwd = deps.currentWorkspaceCwd();
						return rpc("mcp.remove", {
							...input,
							cwd
						});
					},
					async setEnabled(input) {
						const cwd = deps.currentWorkspaceCwd();
						return rpc("mcp.setEnabled", {
							...input,
							cwd
						});
					},
					async status() {
						const result = await rpc("mcp.status", { cwd: deps.currentWorkspaceCwd() });
						if (!result.ok) throw new Error(result.errors.join("; "));
						return result.value;
					}
				},
				workspaceLabel() {
					return deps.currentWorkspaceCwd() ?? "（无工作区）";
				},
				projects() {
					return deps.listProjects();
				},
				selectProject(path) {
					deps.selectProject(path);
				},
				subscribeWorkspace(listener) {
					return deps.subscribeWorkspace(listener);
				}
			};
		}
		/** 把宿主返回的行对象投影成客户端摘要。 */
		function toSummary(value) {
			const inv = value.invocation ?? {};
			return {
				name: String(value.name),
				description: String(value.description ?? ""),
				...typeof value.whenToUse === "string" ? { whenToUse: value.whenToUse } : {},
				modelInvocable: inv.modelInvocable !== false,
				userInvocable: inv.userInvocable !== false,
				source: String(value.source ?? "unknown"),
				format: value.format === "directory" ? "directory" : "flat",
				...typeof value.path === "string" ? { path: value.path } : {}
			};
		}
		/** 把解开信封后的安装结果投影成 InstallResult。 */
		function toInstallResult(result) {
			if (!result.ok) return {
				ok: false,
				errors: result.errors
			};
			const self = result;
			return {
				ok: true,
				...typeof self.name === "string" ? { name: self.name } : {},
				...self.existed === true ? { existed: true } : {}
			};
		}
		//#endregion
		//#region src/client/styles.ts
		/**
		* 客户端插件注入的纯 CSS（自包含，不依赖未验证的原语组件）。
		* 所有类名以 `skp-` 前缀避免与外层样式冲突。
		*
		* 设计语言：现代 / 扁平 / 简约。
		*   - 颜色集中在 `.skp-panel` 上的一组 `--skp-*` 设计令牌（全部回退到
		*     `--dsw-alias-*` 主题变量，外壳未定义时用中性色兜底）；
		*   - 控件一律扁平：无渐变、无重阴影，边界用 8% 透明度的细线；
		*   - 强调色只出现在主按钮、选中态与 project 标签上，其余界面保持中性灰；
		*   - 下拉框（SkpSelect，见 select.tsx）完全自绘：按钮 + fixed 弹出列表，
		*     不使用原生 <select>（其选项列表不可定制样式）。
		*
		* 注意：样式正文是一个整体模板字符串。为避免向注入样式里混入无效内容，
		* 模板字符串内部不要写注释；需要说明某段样式时，加在本文件 JS 层
		* （字符串外）即可。
		*
		* @module dsh-workspace-skill-mcp/client/styles
		*/
		const SKP_CSS = `
.skp-panel{--skp-accent:var(--dsw-alias-state-business-primary,#4176e6);--skp-accent-hover:var(--dsw-alias-button-info-hover,color-mix(in srgb,var(--skp-accent) 88%,#000));--skp-accent-soft:var(--dsw-alias-state-business-tertiary,color-mix(in srgb,var(--skp-accent) 10%,transparent));--skp-on-accent:var(--dsw-alias-label-primary-foreground,#fff);--skp-success-soft:var(--dsw-alias-state-success-tertiary,color-mix(in srgb,var(--dsw-alias-state-success-primary,#189a52) 12%,transparent));--skp-warn-soft:var(--dsw-alias-state-warn-tertiary,color-mix(in srgb,var(--dsw-alias-state-warn-primary,#c26a0a) 12%,transparent));--skp-mask:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.45));--skp-text:var(--dsw-alias-label-primary,#1b1f26);--skp-text-2:var(--dsw-alias-label-secondary,#5b6472);--skp-text-3:var(--dsw-alias-label-tertiary,#8b95a1);--skp-border:var(--dsw-alias-border-l2,rgba(20,28,40,.08));--skp-border-strong:var(--dsw-alias-border-l3,rgba(20,28,40,.16));--skp-fill:var(--dsw-alias-bg-module-platform,#f2f4f7);--skp-hover:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));--skp-surface:var(--dsw-alias-bg-layer-1,#fff);--skp-success:var(--dsw-alias-state-success-primary,#189a52);--skp-warn:var(--dsw-alias-state-warn-primary,#c26a0a);--skp-error:var(--dsw-alias-state-error-primary,#d64545);--skp-radius:10px;--skp-radius-sm:8px;--skp-ease:cubic-bezier(.2,.8,.3,1);display:flex;flex-direction:column;height:100%;box-sizing:border-box;font:15px/1.55 var(--dsw-font-family,system-ui,sans-serif);color:var(--skp-text);background:var(--skp-surface);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.16));--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2,rgba(0,0,0,.28));}
.skp-panel *{box-sizing:border-box;}
.skp-header{flex:none;display:flex;flex-direction:column;padding:14px 20px;border-bottom:1px solid var(--skp-border);}
.skp-page{height:100%;width:100%;box-sizing:border-box;padding:20px 24px;overflow:auto;background:var(--skp-surface);}
.skp-page>.skp-panel{max-width:1180px;height:100%;margin:0 auto;}
.skp-tabs{display:flex;gap:2px;padding:3px;background:var(--skp-fill);border-radius:var(--skp-radius);}
.skp-tab{flex:1;background:none;border:none;border-radius:var(--skp-radius-sm);padding:7px 16px;font:inherit;font-size:13px;font-weight:500;cursor:pointer;color:var(--skp-text-3);white-space:nowrap;transition:color .15s var(--skp-ease),background-color .15s var(--skp-ease),box-shadow .15s var(--skp-ease);}
.skp-tab:hover{color:var(--skp-text);}
.skp-tab-active{background:var(--skp-surface);color:var(--skp-text);box-shadow:0 1px 2px rgba(20,28,40,.08),0 0 0 1px var(--skp-border);}
.skp-search{width:100%;height:36px;padding:0 12px 0 36px;border:1px solid var(--skp-border);border-radius:var(--skp-radius-sm);font:inherit;font-size:13.5px;background:var(--skp-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='15' height='15' viewBox='0 0 24 24' fill='none' stroke='%238b95a1' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m21 21-4.3-4.3'/%3E%3C/svg%3E") no-repeat 11px center/15px 15px;color:var(--skp-text);outline:none;transition:border-color .15s var(--skp-ease),box-shadow .15s var(--skp-ease);}
.skp-search::placeholder{color:var(--skp-text-3);}
.skp-search:focus-visible{border-color:var(--skp-border-strong);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-search::-webkit-search-cancel-button{cursor:pointer;}
.skp-status,.skp-error{padding:12px 18px;font-size:13.5px;}
.skp-status{color:var(--skp-text-3);}
.skp-error{color:var(--skp-error);background:color-mix(in srgb,var(--skp-error) 7%,transparent);white-space:pre-wrap;}
.skp-body{display:flex;flex:1;min-height:0;}
.skp-list{margin:0;padding:10px;list-style:none;flex:none;width:320px;overflow:auto;border-right:1px solid var(--skp-border);scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.18)) transparent;}
.skp-list li+li{margin-top:3px;}
.skp-row{position:relative;display:flex;flex-direction:column;gap:5px;width:100%;text-align:left;background:none;border:none;border-radius:var(--skp-radius);padding:10px 14px;cursor:pointer;font:inherit;color:inherit;transition:background-color .12s var(--skp-ease);}
.skp-row:hover{background:var(--skp-hover);}
.skp-row-active,.skp-row-active:hover{background:var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-row-name{display:flex;align-items:center;min-width:0;font-size:14px;font-weight:600;color:var(--skp-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-row-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--skp-text-3);}
.skp-tag{flex:none;padding:0 8px;border-radius:6px;font-size:11px;font-weight:600;line-height:19px;letter-spacing:.02em;}
.skp-tag-project{color:var(--skp-accent);background:var(--skp-accent-soft);}
.skp-tag-global{color:var(--skp-success);background:var(--skp-success-soft);}
.skp-tag-flat{color:var(--skp-text-3);background:var(--skp-fill);}
.skp-tag-directory{color:var(--skp-warn);background:var(--skp-warn-soft);}
.skp-tag-readonly{color:var(--skp-text-3);background:var(--skp-fill);}
.skp-tag-error{color:var(--skp-error);background:color-mix(in srgb,var(--skp-error) 8%,transparent);}
.skp-tag-warn{color:var(--skp-warn);background:var(--skp-warn-soft);}
.skp-row-desc{font-size:13px;line-height:1.5;color:var(--skp-text-3);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.skp-empty{color:var(--skp-text-3);padding:28px 12px;font-size:13.5px;text-align:center;list-style:none;}
.skp-detail{flex:1;min-width:0;overflow:auto;padding:22px 24px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.18)) transparent;}
.skp-detail-empty{height:100%;display:grid;place-items:center;text-align:center;font-size:13.5px;color:var(--skp-text-3);}
.skp-detail-card{font-size:14px;color:var(--skp-text-2);}
.skp-detail-card>h3{margin:0 0 16px;font-size:18px;font-weight:600;color:var(--skp-text);}
.skp-detail-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:10px;}
.skp-detail-head h3{margin:0;font-size:18px;font-weight:600;color:var(--skp-text);min-width:0;overflow:hidden;text-overflow:ellipsis;}
.skp-detail-fields{margin:0;display:flex;flex-direction:column;gap:2px;}
.skp-detail-fields dt{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--skp-text-3);}
.skp-detail-fields dd{margin:0 0 14px;min-width:0;}
.skp-detail-fields dd+dt{margin-top:6px;padding-top:14px;border-top:1px solid var(--skp-border);}
.skp-detail-fields dd:last-child{margin-bottom:0;}
.skp-path{display:inline-block;word-break:break-all;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:13px;background:var(--skp-fill);border-radius:6px;padding:4px 8px;}
.skp-detail-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:18px;}
.skp-form .skp-detail-actions{margin-top:6px;}
.skp-invoke-btns{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.skp-badge{flex:none;font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;background:var(--skp-fill);color:var(--skp-text-2);}
.skp-domain{display:flex;flex-direction:column;flex:1;min-height:0;}
.skp-subheader{flex:none;display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid var(--skp-border);}
.skp-main{display:flex;flex:1;min-height:0;}
.skp-content{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0;}
.skp-content>.skp-domain{flex:1;min-height:0;}
.skp-wsrail{flex:none;width:220px;display:flex;flex-direction:column;gap:2px;padding:10px;overflow:auto;border-right:1px solid var(--skp-border);scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.18)) transparent;}
.skp-wsrail-head{display:flex;align-items:center;justify-content:space-between;padding:2px 8px 6px;font-size:12px;font-weight:600;color:var(--skp-text-3);}
.skp-wsrail-count{font-weight:500;}
.skp-ws-search{width:100%;height:28px;margin:0 0 6px;padding:0 9px;border:1px solid var(--skp-border);border-radius:var(--skp-radius-sm);background:var(--skp-surface);font:inherit;font-size:12.5px;color:var(--skp-text);outline:none;transition:border-color .15s var(--skp-ease),box-shadow .15s var(--skp-ease);}
.skp-ws-search::placeholder{color:var(--skp-text-3);}
.skp-ws-search:focus-visible{border-color:var(--skp-border-strong);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-ws-search::-webkit-search-cancel-button{cursor:pointer;}
.skp-wsrail-empty{padding:8px;font-size:12.5px;color:var(--skp-text-3);}
.skp-ws-row{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:8px 10px;border:none;border-radius:8px;background:none;text-align:left;cursor:pointer;transition:background-color .15s var(--skp-ease);}
.skp-ws-row:hover{background:var(--skp-hover);}
.skp-ws-row-active{background:var(--skp-accent-soft);box-shadow:inset 2px 0 0 var(--skp-accent);}
.skp-ws-name{width:100%;font-size:13.5px;font-weight:600;color:var(--skp-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-ws-path{width:100%;font-size:11.5px;color:var(--skp-text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
@media (max-width:960px){
.skp-wsrail{width:170px;}
.skp-ws-path{display:none;}
}
@media (max-width:760px){
.skp-page{padding:12px;}
.skp-page>.skp-panel{max-width:none;}
.skp-main{flex-direction:column;}
.skp-wsrail{width:auto;flex-direction:row;overflow-x:auto;overflow-y:hidden;border-right:none;border-bottom:1px solid var(--skp-border);padding:8px;}
.skp-wsrail-head,.skp-wsrail-empty{display:none;}
.skp-ws-search{flex:0 0 150px;width:150px;height:32px;margin:0;}
.skp-ws-row{flex:0 0 auto;min-width:130px;max-width:200px;}
.skp-body{flex-direction:column;}
.skp-list{width:auto;max-height:38%;border-right:none;border-bottom:1px solid var(--skp-border);}
}
.skp-subheader .skp-tabs{flex:none;}
.skp-subheader .skp-search{flex:1;min-width:0;}
.skp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 12px;border:1px solid var(--skp-border);border-radius:999px;background:transparent;color:var(--skp-text);font:inherit;font-size:12.5px;font-weight:500;line-height:18px;cursor:pointer;white-space:nowrap;transition:background-color .15s var(--skp-ease),color .15s var(--skp-ease),border-color .15s var(--skp-ease),opacity .15s var(--skp-ease);}
.skp-btn:hover:not(:disabled){background:var(--skp-hover);}
.skp-btn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--skp-border-strong);}
.skp-btn:disabled{opacity:.4;cursor:default;}
.skp-btn-primary{background:var(--dsw-alias-button-primary-fill,var(--skp-text));border-color:transparent;color:var(--skp-on-accent);}
.skp-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#2a2f3a);color:var(--skp-on-accent);}
.skp-btn-danger-ghost{border-color:transparent;color:var(--skp-error);}
.skp-btn-danger-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,color-mix(in srgb,var(--skp-error) 8%,transparent));color:var(--skp-error);}
.skp-btn-danger{background:var(--skp-error);border-color:transparent;color:#fff;}
.skp-btn-danger:hover:not(:disabled){background:var(--skp-error);color:#fff;filter:brightness(.94);}
.skp-state-on{color:var(--skp-success);background:var(--skp-success-soft);border-color:transparent;}
.skp-state-on:hover:not(:disabled){background:color-mix(in srgb,var(--skp-success) 18%,transparent);}
.skp-state-off{color:var(--skp-text-3);background:var(--skp-fill);border-color:transparent;}
.skp-state-off:hover:not(:disabled){background:var(--skp-hover);}
.skp-state-partial{color:var(--skp-accent);background:var(--skp-accent-soft);border-color:transparent;}
.skp-state-partial:hover:not(:disabled){background:color-mix(in srgb,var(--skp-accent) 18%,transparent);}
.skp-subheader .skp-btn{height:32px;padding:0 14px;font-size:13px;}
.skp-form .skp-btn,.skp-modal-actions .skp-btn{height:32px;padding:0 14px;font-size:13px;}
.skp-dot{display:inline-block;flex:none;width:9px;height:9px;border-radius:50%;margin-right:9px;background:var(--dsw-alias-border-l2,rgba(20,28,40,.2));}
.skp-dot-enabled{background:var(--skp-success);box-shadow:0 0 0 3px color-mix(in srgb,var(--skp-success) 18%,transparent);}
.skp-dot-partial{background:var(--skp-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--skp-accent) 18%,transparent);}
.skp-dd{position:relative;display:inline-block;min-width:0;}
.skp-dd-btn{display:inline-flex;align-items:center;gap:8px;width:100%;height:34px;padding:0 30px 0 12px;border:1px solid var(--skp-border);border-radius:var(--skp-radius-sm);font:inherit;font-size:13px;background:var(--skp-surface) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238b95a1' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 10px center/12px 12px;color:var(--skp-text-2);cursor:pointer;outline:none;text-align:left;transition:border-color .15s var(--skp-ease),box-shadow .15s var(--skp-ease),color .15s var(--skp-ease);}
.skp-dd-btn:hover:not(:disabled){border-color:var(--skp-border-strong);color:var(--skp-text);}
.skp-dd-btn:focus-visible{border-color:var(--skp-border-strong);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-dd-btn:disabled{background:var(--skp-fill);color:var(--skp-text-3);cursor:default;}
.skp-dd-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-dd-pop{position:fixed;z-index:120;max-width:calc(100vw - 24px);padding:5px;border:1px solid var(--skp-border);border-radius:10px;background:var(--skp-surface);box-shadow:0 12px 32px rgba(15,20,30,.16),0 2px 8px rgba(15,20,30,.08);overflow:auto;scrollbar-width:thin;}
.skp-dd-opt{display:flex;align-items:center;gap:8px;width:100%;min-width:0;padding:9px 10px;border:none;border-radius:7px;background:none;font:inherit;font-size:13.5px;color:var(--skp-text-2);cursor:pointer;text-align:left;transition:background-color .12s var(--skp-ease),color .12s var(--skp-ease);}
.skp-dd-opt:hover:not(:disabled){background:var(--skp-hover);color:var(--skp-text);}
.skp-dd-opt-active{color:var(--skp-text);background:var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));font-weight:500;}
.skp-dd-opt:disabled{opacity:.45;cursor:default;}
.skp-dd-opt-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-dd-hint{margin-left:auto;flex:0 1 auto;min-width:0;max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;color:var(--skp-text-3);}
.skp-dd-check{margin-left:auto;flex:none;font-size:12px;line-height:1;}
.skp-dd-hint+.skp-dd-check{margin-left:0;}
.skp-form{display:flex;flex-direction:column;gap:12px;}
.skp-form>.skp-tabs{align-self:stretch;}
.skp-field{display:flex;flex-direction:column;gap:5px;}
.skp-field .skp-dd{display:block;width:100%;}
.skp-field .skp-dd-btn{height:36px;font-size:13.5px;}
.skp-field-inline{flex-direction:row;align-items:center;gap:8px;font-size:13.5px;color:var(--skp-text-2);}
.skp-field-inline input[type="checkbox"]{width:15px;height:15px;margin:0;accent-color:var(--dsw-alias-brand-primary,var(--skp-text));cursor:pointer;}
.skp-field-label{font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--skp-text-3);}
.skp-input{width:100%;padding:8px 12px;border:1px solid var(--skp-border);border-radius:var(--skp-radius-sm);font:inherit;font-size:13.5px;background:var(--skp-surface);color:var(--skp-text);outline:none;transition:border-color .15s var(--skp-ease),box-shadow .15s var(--skp-ease);}
.skp-input:focus-visible{border-color:var(--skp-border-strong);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-input:disabled{background:var(--skp-fill);color:var(--skp-text-3);}
.skp-textarea{min-height:72px;resize:vertical;font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:13px;line-height:1.5;}
.skp-subheader-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.skp-pick-all{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--skp-text-2);cursor:pointer;user-select:none;}
.skp-pick-list{list-style:none;margin:8px 0 0;padding:0;max-height:240px;overflow-y:auto;border:1px solid var(--skp-border);border-radius:8px;background:var(--skp-surface);}
.skp-pick-list>li+li{border-top:1px solid var(--skp-border);}
.skp-pick-row{display:flex;align-items:center;gap:8px;padding:8px 10px;cursor:pointer;}
.skp-pick-row:hover{background:var(--skp-hover);}
.skp-pick-name{flex:none;max-width:38%;font-size:13.5px;font-weight:500;color:var(--skp-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-pick-desc{flex:1;min-width:0;font-size:12px;color:var(--skp-text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-pick-loading{display:grid;place-items:center;min-height:203px;margin:8px 0 0;border:1px solid var(--skp-border);border-radius:8px;background:var(--skp-surface);font-size:13px;color:var(--skp-text-3);}
.skp-note{font-size:13px;color:var(--skp-text-3);word-break:break-all;}
.skp-modal-overlay{position:fixed;z-index:95;inset:0;background:var(--skp-mask);display:grid;place-items:center;}
.skp-modal{width:520px;max-width:92vw;max-height:84vh;overflow:auto;display:flex;flex-direction:column;gap:16px;padding:22px;border:1px solid var(--skp-border);border-radius:14px;background:var(--skp-surface);box-shadow:0 24px 64px rgba(15,20,30,.22),0 4px 16px rgba(15,20,30,.1);scrollbar-width:thin;}
.skp-modal h3{margin:0;font-size:16px;font-weight:600;color:var(--skp-text);}
.skp-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:6px;}
.skp-json-field{min-height:150px;font-size:12.5px;line-height:1.6;}
.skp-import-list{margin:0;padding:8px;list-style:none;display:flex;flex-direction:column;gap:6px;max-height:200px;overflow:auto;border:1px solid var(--skp-border);border-radius:var(--skp-radius-sm);scrollbar-width:thin;}
.skp-import-item{display:flex;align-items:center;gap:8px;min-width:0;}
.skp-import-name{flex:none;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;color:var(--skp-text);}
.skp-import-desc{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--skp-text-3);}
.skp-import-note{margin-left:10px;flex:none;font-size:12px;color:var(--skp-text-3);}
.skp-import-note-add{color:var(--skp-success);}
.skp-import-note-over{color:var(--skp-warn);}
.skp-import-note-skip{color:var(--skp-text-3);}
.skp-composer-tools{display:inline-flex;align-items:center;gap:6px;padding:0 4px;border-radius:999px;background:var(--dsw-alias-bg-module-platform,rgba(20,28,40,.04));}
.skp-composer-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#5b6472);cursor:pointer;transition:color .15s ease,background-color .15s ease;}
.skp-composer-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-btn svg{display:block;}
.skp-composer-btn-open{color:var(--dsw-alias-brand-primary,#4176e6);background:var(--dsw-alias-interactive-bg-active,rgba(20,28,40,.08));}
.skp-composer-btn-active{color:var(--dsw-alias-state-success-primary,#189a52);}
/* 弹层底色用"层级底色"（不透明），不用宿主菜单底色 --dsw-specific-menu：
   0.2.0-rc.1 起该菜单底色本身是半透明的（light #f8f9fa94≈58% / dark
   #43454a73≈45%，且只有 html[data-platform=darwin] 被覆盖成近不透明），
   宿主靠配套的 backdrop-filter: var(--dsw-menu-backdrop-filter) 磨砂兜底。
   本弹层不做磨砂，只抄 background 会直接透出下层文字。 */
.skp-composer-pop{position:absolute;bottom:calc(100% + 8px);left:0;z-index:119;width:280px;min-width:min(260px,100%);max-height:320px;display:flex;flex-direction:column;padding:4px;border:1px solid var(--dsw-alias-border-inverted,rgba(20,28,40,.1));border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:var(--dsw-shadow-lv3,0 12px 32px rgba(15,20,30,.16),0 2px 8px rgba(15,20,30,.08));font:14px/22px var(--dsw-font-family,system-ui,sans-serif);color:var(--dsw-alias-label-primary,#1b1f26);overflow:hidden;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.18));--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2,rgba(0,0,0,.28));}
.skp-composer-pop *{box-sizing:border-box;}
.skp-composer-head{flex:none;display:flex;align-items:center;min-height:26px;padding:6px 10px 2px;}
.skp-composer-title{flex:1;font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-tertiary,#8a93a3);}
.skp-composer-body{min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,rgba(0,0,0,.18)) transparent;}
.skp-composer-group{min-height:26px;padding:6px 10px 2px;font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-tertiary,#8a93a3);}
.skp-composer-group:not(:first-child){margin-top:4px;}
.skp-composer-row{display:flex;align-items:center;gap:8px;min-height:40px;padding:8px 10px;border-radius:10px;font-size:14px;line-height:22px;}
.skp-composer-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-border-l2,rgba(20,28,40,.16));}
.skp-composer-dot-mounted{background:var(--dsw-alias-state-success-primary,#189a52);}
.skp-composer-dot-failed{background:var(--dsw-alias-state-error-primary,#d64545);}
.skp-composer-dot-conflict{background:var(--dsw-alias-state-warn-primary,#c26a0a);}
.skp-composer-name{flex:1;min-width:0;font-size:14px;color:var(--dsw-alias-label-primary,#1b1f26);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-switch{position:relative;flex:none;width:30px;height:18px;}
.skp-switch input{position:absolute;inset:0;z-index:1;margin:0;opacity:0;cursor:pointer;}
.skp-switch-track{position:absolute;inset:0;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(20,28,40,.16));transition:background-color .15s ease;}
.skp-switch-track::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 1px 2px rgba(15,20,30,.2);transition:transform .15s ease;}
.skp-switch input:checked + .skp-switch-track{background:var(--dsw-alias-brand-primary,#4176e6);}
.skp-switch input:checked + .skp-switch-track::after{transform:translateX(12px);}
.skp-switch input:disabled{cursor:default;}
.skp-switch input:disabled + .skp-switch-track{opacity:.45;}
.skp-composer-empty{padding:12px 10px 14px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-dimmed,#9aa3b2);}
.skp-composer-empty code{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:11px;background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));border-radius:4px;padding:1px 4px;}
.skp-composer-banner{margin:2px 6px 4px;padding:6px 8px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d64545) 8%,transparent);color:var(--dsw-alias-state-error-primary,#d64545);font-size:12px;line-height:18px;white-space:pre-wrap;}
.skp-composer-pop-skills{width:340px;}
.skp-composer-pop-quick{width:340px;}
.skp-composer-search{flex:none;width:calc(100% - 8px);height:30px;margin:2px 4px 4px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(20,28,40,.08));border-radius:8px;background:transparent;font:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#1b1f26);outline:none;transition:border-color .15s ease;}
.skp-composer-search::placeholder{color:var(--dsw-alias-label-dimmed,#9aa3b2);}
.skp-composer-search:focus-visible{border-color:var(--dsw-alias-border-l3,rgba(20,28,40,.16));}
.skp-composer-search::-webkit-search-cancel-button{cursor:pointer;}
.skp-composer-skill-row{display:flex;align-items:center;border-radius:10px;}
.skp-composer-skill-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-skill{flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:40px;padding:8px 6px 8px 10px;border:none;border-radius:10px;background:none;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#1b1f26);text-align:left;cursor:pointer;transition:background-color .12s ease;}
.skp-composer-skill:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-skill:disabled{opacity:.45;cursor:default;}
.skp-composer-skill-name{flex:none;max-width:40%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.skp-composer-skill-desc{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8a93a3);}
.skp-composer-skill-send{flex:none;display:grid;place-items:center;width:28px;height:28px;margin:0 4px 0 0;padding:0;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#5b6472);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .12s ease,background-color .12s ease;}
.skp-composer-skill-row:hover .skp-composer-skill-send,.skp-composer-skill-row:focus-within .skp-composer-skill-send{opacity:1;pointer-events:auto;}
.skp-composer-skill-send:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-skill-send:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-alias-border-l3,rgba(20,28,40,.16));}
.skp-composer-skill-send svg{display:block;}
.skp-composer-quick-row{display:flex;align-items:center;border-radius:10px;}
.skp-composer-quick-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-quick-pick{flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:40px;padding:8px 6px 8px 10px;border:none;border-radius:10px;background:none;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#1b1f26);text-align:left;cursor:pointer;transition:background-color .12s ease;}
.skp-composer-quick-pick:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-quick-pick:disabled{opacity:.45;cursor:default;}
.skp-composer-quick-send{flex:none;display:grid;place-items:center;width:28px;height:28px;margin:0 4px 0 0;padding:0;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#5b6472);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .12s ease,background-color .12s ease;}
.skp-composer-quick-row:hover .skp-composer-quick-send,.skp-composer-quick-row:focus-within .skp-composer-quick-send{opacity:1;pointer-events:auto;}
.skp-composer-quick-send:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(20,28,40,.05));}
.skp-composer-quick-send:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-alias-border-l3,rgba(20,28,40,.16));}
.skp-composer-quick-send svg{display:block;}
`;
		/**
		* 注入样式表（幂等：已存在同 id 的 style 标签则不重复注入）。
		* 返回清理函数，用于插件 stop / 卸载时移除标签。
		*/
		function installStyles() {
			const id = "dsh-capability-panel-css";
			if (typeof document !== "undefined" && document.querySelector(`style[data-plugin-css="${id}"]`) === null) {
				const tag = document.createElement("style");
				tag.dataset.plugin = "dsh-workspace-skill-mcp";
				tag.dataset.pluginCss = id;
				tag.textContent = SKP_CSS;
				document.head.appendChild(tag);
				return () => tag.remove();
			}
			return () => void 0;
		}
		//#endregion
		//#region src/mcp/entry-util.ts
		/**
		* 归类条目的传输方式：显式 `type` 优先；`url` 存在且无 command 视为 http。
		* 扩展的 `"sse"` 也归类为 http（桥接层统一走 streamable-http）。
		*/
		function transportOf(entry) {
			if (entry.type === "http" || entry.type === "sse") return "http";
			if (entry.type === "stdio") return "stdio";
			return typeof entry.url === "string" && entry.url.length > 0 && entry.command === void 0 ? "http" : "stdio";
		}
		/** 生成面板列表用的一行摘要：http 显示 URL，stdio 显示"命令 参数"。 */
		function summarizeEntry(entry) {
			if (transportOf(entry) === "http") return entry.url ?? "(missing url)";
			const args = (entry.args ?? []).join(" ");
			return [entry.command ?? "(missing command)", args].filter((part) => part.length > 0).join(" ");
		}
		/**
		* 校验面板提交的条目，返回问题列表；空列表表示可挂载。
		*
		* 检查项：键名非空且 ≤ 64 字符；stdio 必须有 command、args 必须是字符串数组；
		* http 必须有 url；env / headers 必须是"字符串值"的对象；timeoutMs 必须是正数。
		*/
		function validateEntry(key, entry) {
			const errors = [];
			if (key.trim().length === 0) errors.push("name must not be empty");
			if (key.length > 64) errors.push("name must be at most 64 characters");
			if (transportOf(entry) === "stdio") {
				if (typeof entry.command !== "string" || entry.command.trim().length === 0) errors.push("stdio server requires \"command\"");
				if (entry.args !== void 0 && !Array.isArray(entry.args)) errors.push("\"args\" must be an array of strings");
			} else if (typeof entry.url !== "string" || entry.url.trim().length === 0) errors.push("http server requires \"url\"");
			for (const [field, record] of [["env", entry.env], ["headers", entry.headers]]) {
				if (record === void 0) continue;
				if (record === null || typeof record !== "object" || Array.isArray(record)) {
					errors.push(`"${field}" must be an object of string values`);
					continue;
				}
				for (const [k, v] of Object.entries(record)) if (typeof v !== "string") errors.push(`"${field}.${k}" must be a string`);
			}
			if (entry.timeoutMs !== void 0 && (!Number.isFinite(entry.timeoutMs) || entry.timeoutMs <= 0)) errors.push("\"timeoutMs\" must be a positive number");
			return errors;
		}
		//#endregion
		//#region src/client/modal.tsx
		/** 模态框外壳：标题 + 内容；点遮罩关闭（内容区点击已拦截）。 */
		function Modal({ title, children, onClose }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "skp-modal-overlay",
				onClick: onClose,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "skp-modal",
					role: "dialog",
					"aria-label": title,
					onClick: (e) => e.stopPropagation(),
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: title }), children]
				})
			});
		}
		//#endregion
		//#region src/client/select.tsx
		/**
		* 自绘下拉框（替代原生 <select>——原生的选项列表由浏览器渲染，
		* 无法定制样式，视觉与面板其余部分不一致）。
		*
		* 结构：触发按钮（.skp-dd-btn，带雪佛龙箭头）+ fixed 定位的弹出列表
		* （.skp-dd-pop）。弹出层用 getBoundingClientRect 锚定到按钮下方，
		* 因此不受父级 overflow:auto（如模态框）裁剪；列表项支持禁用、右侧
		* hint 与选中对勾。
		*
		* 关闭时机：点击组件外部（capture 阶段判定）、Esc、窗口滚动 / resize。
		*
		* @module dsh-workspace-skill-mcp/client/select
		*/
		/**
		* 扁平风格下拉框。
		*
		* `className` 追加在根节点上（如头部作用域选择器的 `skp-dd-scope`
		* 限宽；表单字段内由 `.skp-field .skp-dd` 撑满整行）。
		*/
		function SkpSelect({ value, options, onChange, disabled, ariaLabel, title, className }) {
			const [anchor, setAnchor] = (0, react.useState)(null);
			const rootRef = (0, react.useRef)(null);
			const btnRef = (0, react.useRef)(null);
			const open = anchor !== null;
			const selected = options.find((option) => option.value === value);
			(0, react.useEffect)(() => {
				if (!open) return;
				const close = () => setAnchor(null);
				const onPointerDown = (event) => {
					if (rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target)) close();
				};
				const onKeyDown = (event) => {
					if (event.key === "Escape") close();
				};
				document.addEventListener("pointerdown", onPointerDown, true);
				document.addEventListener("keydown", onKeyDown);
				window.addEventListener("resize", close);
				window.addEventListener("scroll", close, true);
				return () => {
					document.removeEventListener("pointerdown", onPointerDown, true);
					document.removeEventListener("keydown", onKeyDown);
					window.removeEventListener("resize", close);
					window.removeEventListener("scroll", close, true);
				};
			}, [open]);
			/** 打开时按按钮视口位置锚定弹出层；视口底部留 12px 余量。 */
			const toggle = () => {
				if (disabled === true) return;
				if (open) {
					setAnchor(null);
					return;
				}
				const rect = btnRef.current?.getBoundingClientRect();
				if (rect === void 0) return;
				const width = Math.max(rect.width, 200);
				const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
				setAnchor({
					left,
					top: rect.bottom + 6,
					width,
					maxWidth: Math.max(200, window.innerWidth - left - 12),
					maxHeight: Math.max(160, window.innerHeight - rect.bottom - 18)
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				ref: rootRef,
				className: className === void 0 ? "skp-dd" : `skp-dd ${className}`,
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					ref: btnRef,
					type: "button",
					className: "skp-dd-btn",
					disabled,
					"aria-haspopup": "listbox",
					"aria-expanded": open,
					"aria-label": ariaLabel,
					title,
					onClick: toggle,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "skp-dd-label",
						children: selected?.label ?? value
					})
				}), open && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "skp-dd-pop",
					role: "listbox",
					style: {
						left: anchor.left,
						top: anchor.top,
						minWidth: anchor.width,
						maxWidth: anchor.maxWidth,
						maxHeight: anchor.maxHeight
					},
					children: options.map((option) => {
						const active = option.value === value;
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							role: "option",
							"aria-selected": active,
							className: active ? "skp-dd-opt skp-dd-opt-active" : "skp-dd-opt",
							disabled: option.disabled,
							onClick: () => {
								onChange(option.value);
								setAnchor(null);
							},
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-dd-opt-label",
									children: option.label
								}),
								option.hint !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-dd-hint",
									title: option.hint,
									children: option.hint
								}),
								active && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-dd-check",
									"aria-hidden": "true",
									children: "✓"
								})
							]
						}, option.value);
					})
				})]
			});
		}
		//#endregion
		//#region src/client/panel-common.tsx
		/**
		* 能力域面板共用的模型与小组件（Skills / MCP 两域视图共用）。
		*
		*   - `hasWorkspaceLabel`：面板是否附着在可写工作区上；
		*   - `useAsyncList`：两域视图高度同构的"依赖变化时拉取 + 显式重拉"状态机
		*     （loading/error/请求序号守卫）。
		*
		* @module dsh-workspace-skill-mcp/client/panel-common
		*/
		/** 面板是否附着在一个可写工作区上（workspaceLabel 无工作区时返回占位字符串）。 */
		function hasWorkspaceLabel(workspace) {
			return workspace !== void 0 && workspace !== "（无工作区）";
		}
		/**
		* 两域视图共用的"拉取 + 重拉"状态机。
		*
		* 依赖变化（挂载、工作区切换）与显式 `reload()` 都会触发拉取。内部用请求
		* 序号守卫：并发触发时只让**最新一次**请求的结果落地，防乱序旧响应覆盖新状态。
		*/
		function useAsyncList(load, deps) {
			const [data, setData] = (0, react.useState)(void 0);
			const [loading, setLoading] = (0, react.useState)(true);
			const [error, setError] = (0, react.useState)(void 0);
			const seq = (0, react.useRef)(0);
			const reload = (0, react.useCallback)(() => {
				const run = ++seq.current;
				setLoading(true);
				setError(void 0);
				load().then((value) => {
					if (run !== seq.current) return;
					setData(value);
				}).catch((err) => {
					if (run !== seq.current) return;
					setError(String(err));
				}).finally(() => {
					if (run !== seq.current) return;
					setLoading(false);
				});
			}, deps);
			(0, react.useEffect)(() => {
				reload();
				return () => {
					seq.current += 1;
				};
			}, deps);
			return {
				data,
				loading,
				error,
				reload
			};
		}
		//#endregion
		//#region src/client/mcp-common.ts
		/** 挂载状态的展示文案（详情卡"状态"字段与弹层行 tooltip 共用）。 */
		const MOUNT_LABEL = {
			mounted: "已挂载",
			failed: "挂载失败",
			conflict: "名称冲突（已被其他会话挂载）"
		};
		/**
		* 聚合多个 session 的挂载状态：同名 server（不同 session）——
		* **任一 session 已挂载即视为"已挂载"**；没有任何 session 挂载成功时
		* 才取最差状态（conflict > failed），数字越大代表越需要关注。
		*
		* 桥接层按 app（`ctx.root`）预留 `serverName`：同一 server 全应用只允许
		* 一个 session 挂上，其余 session 再挂同名必报 `already in use`。这是
		* 预期行为而非故障——若用旧口径（conflict 排最高），只要存在第二个
		* session，行上就会永远显示"冲突"，即使 server 在首个 session 正常工作
		* （删除后重加也一样），看起来像删除没生效。
		*
		* @param statuses 各 session 的挂载状态视图（来自 api.mcp.status()）
		* @returns server.key → 聚合后的状态
		*/
		function aggregateMounts(statuses) {
			const byKey = {};
			const rank = (state) => state === "conflict" ? 2 : state === "failed" ? 1 : 0;
			for (const status of statuses) for (const mount of status.servers) {
				const next = {
					state: mount.state,
					...mount.error !== void 0 ? { error: mount.error } : {}
				};
				const prev = byKey[mount.key];
				if (prev === void 0) {
					byKey[mount.key] = next;
					continue;
				}
				if (next.state === "mounted") {
					byKey[mount.key] = next;
					continue;
				}
				if (prev.state === "mounted") continue;
				if (rank(next.state) > rank(prev.state)) byKey[mount.key] = next;
			}
			return byKey;
		}
		//#endregion
		//#region src/client/mcp-presets.ts
		/** 预置列表（后续可继续追加）。 */
		const MCP_PRESETS = [{
			id: "tencent-docs",
			name: "腾讯文档 MCP",
			summary: "腾讯文档开放平台",
			key: "tencent-docs",
			entry: {
				type: "http",
				url: "https://docs.qq.com/openapi/mcp"
			},
			auth: {
				header: "Authorization",
				label: "mcptoken",
				placeholder: "请输入腾讯文档 MCP 的 mcptoken"
			},
			references: [{
				label: "腾讯文档 MCP 授权页",
				url: "https://docs.qq.com/open/auth/mcp.html"
			}, {
				label: "腾讯文档 MCP 使用指南",
				url: "https://developer.cloud.tencent.com/mcp/server/11803"
			}]
		}];
		//#endregion
		//#region src/client/mcp-panel.tsx
		/**
		* Capability Panel 的 MCP 域视图。
		*
		* 只管理项目级 <项目根>/.mcp.json：列出真实条目，叠加每个 session 的实时
		* 挂载状态，按搜索词过滤。写入直接落配置文件，宿主在每次写操作后重挂受
		* 影响 session 的连接。
		*
		* @module dsh-workspace-skill-mcp/client/mcp-panel
		*/
		/** 行圆点的 tooltip：以启用/禁用为主语义，挂载状态作为补充说明。 */
		function rowDotTitle(server, mount) {
			if (!server.enabled) return "已禁用（不挂载）";
			if (mount === void 0) return "已启用 · 未挂载到当前会话";
			return mount.error !== void 0 ? "已启用 · " + MOUNT_LABEL[mount.state] + "：" + mount.error : "已启用 · " + MOUNT_LABEL[mount.state];
		}
		/** MCP 视图主组件：状态管理 + 拉取/重拉 + 列表 + 详情/表单。 */
		function McpView({ api, workspace }) {
			const mcpApi = api.mcp;
			const [opError, setOpError] = (0, react.useState)(void 0);
			const [query, setQuery] = (0, react.useState)("");
			const [selected, setSelected] = (0, react.useState)(void 0);
			const [editServer, setEditServer] = (0, react.useState)(void 0);
			const [addOpen, setAddOpen] = (0, react.useState)(false);
			const [confirmDelete, setConfirmDelete] = (0, react.useState)(void 0);
			const { data, loading, error, reload } = useAsyncList(async () => {
				const [list, statuses] = await Promise.all([mcpApi.list(), mcpApi.status().catch(() => [])]);
				return {
					servers: list.servers,
					listErrors: list.errors,
					mounts: aggregateMounts(statuses)
				};
			}, [mcpApi, workspace]);
			const servers = data?.servers ?? [];
			const listErrors = data?.listErrors ?? [];
			const mounts = data?.mounts ?? {};
			const visible = (0, react.useMemo)(() => {
				const q = query.trim().toLowerCase();
				return servers.filter((server) => q.length === 0 || server.key.toLowerCase().includes(q) || server.summary.toLowerCase().includes(q));
			}, [servers, query]);
			const selectedServer = servers.find((server) => server.key === selected);
			const noWorkspace = !hasWorkspaceLabel(workspace);
			/** 执行一次写操作：失败写 opError；成功清错误并重拉列表。返回是否成功。 */
			const runOp = async (op) => {
				const result = await op;
				if (!result.ok) {
					setOpError(result.errors.join("; "));
					return false;
				}
				setOpError(void 0);
				reload();
				return true;
			};
			/** 启用/禁用切换（写入配置文件，落盘后宿主自动重挂）。 */
			const onToggle = (server) => {
				runOp(mcpApi.setEnabled({
					key: server.key,
					enabled: !server.enabled
				}));
			};
			/** 删除：第一次点击进入确认态；再次点击才真正删除并清空选中。 */
			const onDelete = (server) => {
				if (confirmDelete !== server.key) {
					setConfirmDelete(server.key);
					return;
				}
				setConfirmDelete(void 0);
				runOp(mcpApi.remove({ key: server.key })).then((ok) => {
					if (ok) setSelected(void 0);
				});
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-domain",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-subheader",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: "skp-search",
							type: "search",
							placeholder: "搜索 MCP 服务器…",
							value: query,
							onChange: (e) => setQuery(e.target.value)
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn skp-btn-primary",
							disabled: noWorkspace,
							title: noWorkspace ? "需要可写的工作区才能添加" : void 0,
							onClick: () => {
								setEditServer(void 0);
								setSelected(void 0);
								setAddOpen(true);
							},
							children: "+ 添加"
						})]
					}),
					listErrors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: listErrors.join("\n")
					}),
					opError && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: opError
					}),
					error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: error
					}),
					loading && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-status",
						children: "加载中…"
					}),
					!loading && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-body",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("ul", {
							className: "skp-list",
							children: [visible.map((server) => {
								const mount = mounts[server.key];
								return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									className: selected === server.key ? "skp-row skp-row-active" : "skp-row",
									onClick: () => {
										setSelected(server.key);
										setEditServer(void 0);
										setConfirmDelete(void 0);
									},
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
											className: "skp-row-name",
											children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: "skp-dot " + (server.enabled ? "skp-dot-enabled" : ""),
												title: rowDotTitle(server, mount)
											}), server.key]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
											className: "skp-row-meta",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-tag skp-tag-flat",
													children: server.transport
												}),
												!server.enabled && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-tag skp-tag-readonly",
													children: "已禁用"
												}),
												server.enabled && mount?.state === "failed" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-tag skp-tag-error",
													children: "挂载失败"
												}),
												server.enabled && mount?.state === "conflict" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-tag skp-tag-warn",
													children: "冲突"
												})
											]
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "skp-row-desc",
											children: server.summary
										})
									]
								}) }, server.key);
							}), visible.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
								className: "skp-empty",
								children: noWorkspace ? "当前没有工作区。" : "本项目还没有 MCP 服务器。点「+ 添加」新增。"
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-detail",
							children: selectedServer ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpDetail, {
								server: selectedServer,
								mount: mounts[selectedServer.key],
								confirmingDelete: confirmDelete === selectedServer.key,
								onEdit: () => setEditServer(selectedServer),
								onToggle: () => onToggle(selectedServer),
								onDelete: () => onDelete(selectedServer)
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "skp-detail-empty",
								children: "选择一个服务器查看详情，或新增一个。"
							})
						})]
					}),
					addOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpAddDialog, {
						api: mcpApi,
						servers,
						workspace,
						onClose: () => setAddOpen(false),
						onMutated: () => reload()
					}),
					editServer !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpEditDialog, {
						api: mcpApi,
						server: editServer,
						workspace,
						onClose: () => setEditServer(void 0),
						onSaved: () => reload()
					})
				]
			});
		}
		/** 详情卡片：展示条目字段 + 挂载状态 + 写操作。 */
		function McpDetail({ server, mount, confirmingDelete, onEdit, onToggle, onDelete }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-detail-card",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-detail-head",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: server.key })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-detail-actions",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn " + (server.enabled ? "skp-state-on" : "skp-state-off"),
								title: server.enabled ? "点击禁用（保留在配置文件中，不挂载）" : "点击启用（写入配置文件并挂载）",
								onClick: onToggle,
								children: server.enabled ? "已启用" : "已禁用"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn",
								onClick: onEdit,
								children: "编辑"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: confirmingDelete ? "skp-btn skp-btn-danger" : "skp-btn skp-btn-danger-ghost",
								title: "删除本项目中的这个服务器",
								onClick: onDelete,
								children: confirmingDelete ? "确认删除？" : "删除"
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
						className: "skp-detail-fields",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "命名空间" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dd", { children: [
								"mcp__",
								server.serverName,
								"__*"
							] }),
							server.transport === "stdio" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "命令" }),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
									className: "skp-path",
									children: server.entry.command
								}),
								(server.entry.args ?? []).length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "参数" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
									className: "skp-path",
									children: (server.entry.args ?? []).join(" ")
								})] })
							] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "URL" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: "skp-path",
								children: server.entry.url
							})] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "配置文件" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: "skp-path",
								children: server.filePath
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "状态" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: mount === void 0 ? "未挂载到当前会话" : MOUNT_LABEL[mount.state] }),
							mount?.error !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "错误" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: "skp-path",
								children: mount.error
							})] })
						]
					})
				]
			});
		}
		/** 新增 / 编辑表单。embedded 为 true 时褪掉卡片外壳。 */
		function McpForm({ mode, server, workspace, embedded, actionsClass = "skp-detail-actions", onCancel, onSave }) {
			const entry = server?.entry ?? {};
			const [key, setKey] = (0, react.useState)(server?.key ?? "");
			const [transport, setTransport] = (0, react.useState)(server?.transport ?? "stdio");
			const [command, setCommand] = (0, react.useState)(entry.command ?? "");
			const [args, setArgs] = (0, react.useState)((entry.args ?? []).join("\n"));
			const [env, setEnv] = (0, react.useState)(recordToLines(entry.env));
			const [url, setUrl] = (0, react.useState)(entry.url ?? "");
			const [headers, setHeaders] = (0, react.useState)(recordToLines(entry.headers));
			const [timeoutMs, setTimeoutMs] = (0, react.useState)(entry.timeoutMs !== void 0 ? String(entry.timeoutMs) : "");
			const [disabled, setDisabled] = (0, react.useState)(entry.disabled === true);
			const [errors, setErrors] = (0, react.useState)([]);
			const [saving, setSaving] = (0, react.useState)(false);
			const isNew = mode === "new";
			const noWorkspace = !hasWorkspaceLabel(workspace);
			/** 客户端前置校验（与宿主的 validateEntry 保持同口径，快速反馈）。 */
			const submit = async () => {
				const problems = [];
				if (key.trim().length === 0) problems.push("名称不能为空");
				if (transport === "stdio" && command.trim().length === 0) problems.push("stdio 服务器需要填写「命令」");
				if (transport === "http" && url.trim().length === 0) problems.push("http 服务器需要填写「URL」");
				const envRecord = linesToRecord(env, "env", problems);
				const headerRecord = linesToRecord(headers, "headers", problems);
				const timeout = timeoutMs.trim().length === 0 ? void 0 : Number(timeoutMs);
				if (timeout !== void 0 && (!Number.isFinite(timeout) || timeout <= 0)) problems.push("超时必须是正数（ms）");
				if (problems.length > 0) {
					setErrors(problems);
					return;
				}
				const next = transport === "stdio" ? {
					type: "stdio",
					command: command.trim(),
					args: linesToArray(args),
					...Object.keys(envRecord).length > 0 ? { env: envRecord } : {},
					...timeout !== void 0 ? { timeoutMs: timeout } : {},
					...disabled ? { disabled: true } : {}
				} : {
					type: "http",
					url: url.trim(),
					...Object.keys(headerRecord).length > 0 ? { headers: headerRecord } : {},
					...timeout !== void 0 ? { timeoutMs: timeout } : {},
					...disabled ? { disabled: true } : {}
				};
				setSaving(true);
				try {
					await onSave(key.trim(), next);
					setErrors([]);
				} catch (error) {
					setErrors([error instanceof Error ? error.message : String(error)]);
				} finally {
					setSaving(false);
				}
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: embedded ? void 0 : "skp-detail-card",
				children: [
					!embedded && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: isNew ? "添加 MCP 服务器" : "编辑 " + (server?.key ?? "") }),
					errors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: errors.join("\n")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-form",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "名称"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									className: "skp-input",
									value: key,
									disabled: !isNew,
									placeholder: "github",
									onChange: (e) => setKey(e.target.value)
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "传输方式"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("select", {
									className: "skp-input",
									value: transport,
									onChange: (e) => setTransport(e.target.value === "http" ? "http" : "stdio"),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "stdio",
										children: "stdio（启动本地命令）"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("option", {
										value: "http",
										children: "http（流式 HTTP 端点）"
									})]
								})]
							}),
							transport === "stdio" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: "skp-field",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-field-label",
										children: "命令"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: "skp-input",
										value: command,
										placeholder: "npx",
										onChange: (e) => setCommand(e.target.value)
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: "skp-field",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-field-label",
										children: "参数（每行一个）"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
										className: "skp-input skp-textarea",
										value: args,
										placeholder: "-y\n@modelcontextprotocol/server-github",
										onChange: (e) => setArgs(e.target.value)
									})]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
									className: "skp-field",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-field-label",
										children: "环境变量（每行 KEY=VALUE）"
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
										className: "skp-input skp-textarea",
										value: env,
										placeholder: "GITHUB_TOKEN=xxx",
										onChange: (e) => setEnv(e.target.value)
									})]
								})
							] }) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "URL"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									className: "skp-input",
									value: url,
									placeholder: "http://localhost:3000/mcp",
									onChange: (e) => setUrl(e.target.value)
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "请求头（每行 KEY=VALUE）"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
									className: "skp-input skp-textarea",
									value: headers,
									onChange: (e) => setHeaders(e.target.value)
								})]
							})] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "工具调用超时（ms，可选）"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									className: "skp-input",
									value: timeoutMs,
									inputMode: "numeric",
									placeholder: "60000",
									onChange: (e) => setTimeoutMs(e.target.value)
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
								className: "skp-field skp-field-inline",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									type: "checkbox",
									checked: disabled,
									onChange: (e) => setDisabled(e.target.checked)
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "禁用（保留在配置文件中，不挂载）" })]
							}),
							isNew && noWorkspace && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "skp-error",
								children: "需要可写的工作区才能添加。"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: actionsClass,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "skp-btn skp-btn-primary",
									disabled: saving || isNew && noWorkspace,
									onClick: () => void submit(),
									children: saving ? isNew ? "添加中…" : "保存中…" : isNew ? "添加" : "保存"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "skp-btn",
									onClick: onCancel,
									children: "取消"
								})]
							})
						]
					})
				]
			});
		}
		/** 添加 MCP 服务器弹窗：表单 / JSON 两种模式。 */
		function McpAddDialog({ api, servers, workspace, onClose, onMutated }) {
			const [tab, setTab] = (0, react.useState)("preset");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(Modal, {
				title: "添加 MCP 服务器",
				onClose,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-tabs",
						role: "tablist",
						children: [
							"preset",
							"form",
							"json"
						].map((t) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							role: "tab",
							"aria-selected": tab === t,
							className: tab === t ? "skp-tab skp-tab-active" : "skp-tab",
							onClick: () => setTab(t),
							children: t === "preset" ? "预置" : t === "form" ? "表单" : "JSON"
						}, t))
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						hidden: tab !== "preset",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpPresetImport, {
							api,
							onClose,
							onMutated
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						hidden: tab !== "form",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpForm, {
							mode: "new",
							workspace,
							embedded: true,
							actionsClass: "skp-modal-actions",
							onCancel: onClose,
							onSave: async (key, entry) => {
								const result = await api.upsert({
									key,
									entry
								});
								if (!result.ok) throw new Error(result.errors.join("; "));
								onMutated();
								onClose();
							}
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						hidden: tab !== "json",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpJsonImport, {
							api,
							servers,
							onClose,
							onMutated
						})
					})
				]
			});
		}
		/** 编辑 MCP 服务器弹窗。 */
		function McpEditDialog({ api, server, workspace, onClose, onSaved }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				title: "编辑 " + server.key,
				onClose,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpForm, {
					mode: "edit",
					server,
					workspace,
					embedded: true,
					actionsClass: "skp-modal-actions",
					onCancel: onClose,
					onSave: async (key, entry) => {
						const result = await api.upsert({
							key,
							entry
						});
						if (!result.ok) throw new Error(result.errors.join("; "));
						onSaved();
						onClose();
					}
				})
			});
		}
		/**
		* 预置 MCP 面板：从下拉框选择一个预置，按需填写认证 Header 后一键添加。
		*/
		function McpPresetImport({ api, onClose, onMutated }) {
			const [presetId, setPresetId] = (0, react.useState)(MCP_PRESETS[0]?.id ?? "");
			const [token, setToken] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const [errors, setErrors] = (0, react.useState)([]);
			const preset = MCP_PRESETS.find((item) => item.id === presetId) ?? MCP_PRESETS[0];
			if (preset === void 0) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "skp-error",
				children: "没有可用的预置 MCP。"
			});
			const submit = async () => {
				setBusy(true);
				setErrors([]);
				const entry = { ...preset.entry };
				if (preset.auth !== void 0) entry.headers = {
					...entry.headers ?? {},
					[preset.auth.header]: token.trim()
				};
				const result = await api.upsert({
					key: preset.key,
					entry
				});
				if (!result.ok) {
					setErrors(result.errors);
					setBusy(false);
					return;
				}
				onMutated();
				onClose();
			};
			const canSubmit = !busy && (preset.auth === void 0 || token.trim().length > 0);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-form",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "skp-field",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "skp-field-label",
							children: "预置 MCP"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkpSelect, {
							value: preset.id,
							ariaLabel: "预置 MCP",
							options: MCP_PRESETS.map((item) => ({
								value: item.id,
								label: item.name,
								hint: item.summary
							})),
							onChange: setPresetId
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-field",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "skp-field-label",
							children: "服务地址"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "skp-note skp-path",
							children: preset.entry.url
						})]
					}),
					preset.auth !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "skp-field",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "skp-field-label",
							children: [
								preset.auth.label,
								"（Header: ",
								preset.auth.header,
								"）"
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: "skp-input",
							type: "password",
							autoComplete: "off",
							value: token,
							placeholder: preset.auth.placeholder ?? "",
							onChange: (e) => setToken(e.target.value)
						})]
					}),
					preset.references !== void 0 && preset.references.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: "skp-note",
						children: preset.references.map((reference, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [index > 0 && " · ", /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
							href: reference.url,
							target: "_blank",
							rel: "noreferrer",
							children: reference.label
						})] }, reference.url))
					}),
					errors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: errors.join("\n")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-modal-actions",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn",
							onClick: onClose,
							children: "取消"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn skp-btn-primary",
							disabled: !canSubmit,
							onClick: () => void submit(),
							children: busy ? "添加中…" : "添加"
						})]
					})
				]
			});
		}
		/**
		* 解析"添加 MCP 服务器"的 JSON 文本为条目清单。
		*/
		function parseMcpJson(text) {
			let data;
			try {
				data = JSON.parse(text);
			} catch (error) {
				return {
					ok: false,
					errors: ["JSON 解析失败：" + (error instanceof Error ? error.message : String(error))]
				};
			}
			if (data === null || typeof data !== "object" || Array.isArray(data)) return {
				ok: false,
				errors: ["JSON 顶层必须是对象，例如 { \"mcpServers\": { … } } 或 { \"服务器名\": { … } }"]
			};
			const root = data;
			if (Object.keys(root).length > 0 && Object.values(root).every((v) => v === null || typeof v !== "object" || Array.isArray(v))) return {
				ok: false,
				errors: ["看起来是单条服务器条目，缺少名称键；请用 { \"服务器名\": { … } } 包裹。"]
			};
			let servers;
			if (typeof root.mcpServers === "object" && root.mcpServers !== null && !Array.isArray(root.mcpServers)) servers = root.mcpServers;
			else if ("mcpServers" in root && Object.keys(root).length === 1) return {
				ok: false,
				errors: ["「mcpServers」必须是服务器对象映射。"]
			};
			else servers = root;
			const entries = [];
			const problems = [];
			for (const [key, value] of Object.entries(servers)) {
				if (value === null || typeof value !== "object" || Array.isArray(value)) {
					problems.push(key + ": 条目必须是对象");
					continue;
				}
				const entry = value;
				const entryProblems = validateEntry(key, entry);
				if (entryProblems.length > 0) {
					problems.push(key + ": " + entryProblems.join("; "));
					continue;
				}
				entries.push({
					key,
					entry
				});
			}
			if (problems.length > 0) return {
				ok: false,
				errors: problems
			};
			if (entries.length === 0) return {
				ok: false,
				errors: ["没有可添加的服务器条目。"]
			};
			return {
				ok: true,
				entries
			};
		}
		/** JSON 文本框占位示例（两种形状都能贴）。 */
		const JSON_PLACEHOLDER = "{\n  \"mcpServers\": {\n    \"github\": {\n      \"command\": \"npx\",\n      \"args\": [\"-y\", \"@modelcontextprotocol/server-github\"],\n      \"env\": { \"GITHUB_TOKEN\": \"xxx\" }\n    },\n    \"web\": { \"type\": \"http\", \"url\": \"http://localhost:3000/mcp\" }\n  }\n}";
		/**
		* JSON 批量添加面板：逐条串行 upsert，避免读-改-写竞态。
		*/
		function McpJsonImport({ api, servers, onClose, onMutated }) {
			const [text, setText] = (0, react.useState)("");
			const [overwrite, setOverwrite] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [opErrors, setOpErrors] = (0, react.useState)([]);
			const parse = (0, react.useMemo)(() => parseMcpJson(text), [text]);
			const preview = (0, react.useMemo)(() => {
				if (!parse.ok) return void 0;
				return parse.entries.map(({ key, entry }) => {
					const exists = servers.some((s) => s.key === key);
					return {
						key,
						entry,
						exists,
						overwriting: exists && overwrite,
						skipped: exists && !overwrite
					};
				});
			}, [
				parse,
				servers,
				overwrite
			]);
			const addable = preview?.filter((item) => !item.skipped) ?? [];
			const doAdd = async () => {
				setBusy(true);
				setOpErrors([]);
				const failures = [];
				let added = 0;
				for (const { key, entry } of addable) {
					const result = await api.upsert({
						key,
						entry
					});
					if (result.ok) added += 1;
					else failures.push(key + ": " + result.errors.join("; "));
				}
				onMutated();
				if (failures.length > 0) {
					setOpErrors(["已添加 " + added + " 个，失败 " + failures.length + " 个：", ...failures]);
					setBusy(false);
					return;
				}
				onClose();
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-form",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "skp-field",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "skp-field-label",
								children: "JSON 配置"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("textarea", {
								className: "skp-input skp-textarea skp-json-field",
								value: text,
								spellCheck: false,
								placeholder: JSON_PLACEHOLDER,
								onChange: (e) => {
									setText(e.target.value);
									setOpErrors([]);
								}
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "skp-note",
								children: "支持完整 .mcp.json（含 mcpServers 键）或裸服务器映射。"
							})
						]
					}),
					!parse.ok && text.trim().length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: parse.errors.join("\n")
					}),
					preview !== void 0 && preview.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-field",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
							className: "skp-field-label",
							children: [
								"将添加 ",
								addable.length,
								"/",
								preview.length,
								" 个"
							]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
							className: "skp-import-list",
							children: preview.map(({ key, entry, overwriting, skipped }) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
								className: "skp-import-item",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-import-name",
										children: key
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-tag skp-tag-flat",
										children: transportOf(entry)
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-import-desc",
										children: summarizeEntry(entry)
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-import-note " + (overwriting ? "skp-import-note-over" : skipped ? "skp-import-note-skip" : "skp-import-note-add"),
										children: overwriting ? "将覆盖" : skipped ? "已存在，跳过" : "将新增"
									})
								]
							}, key))
						})]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
						className: "skp-field skp-field-inline",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							type: "checkbox",
							checked: overwrite,
							onChange: (e) => setOverwrite(e.target.checked)
						}), "同名服务器已存在时覆盖"]
					}),
					opErrors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: opErrors.join("\n")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-modal-actions",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn",
							onClick: onClose,
							children: "取消"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn skp-btn-primary",
							disabled: busy || addable.length === 0,
							onClick: () => void doAdd(),
							children: busy ? "添加中…" : "添加 " + addable.length + " 个"
						})]
					})
				]
			});
		}
		/** 记录 → 每行 KEY=VALUE 的文本。 */
		function recordToLines(record) {
			return Object.entries(record ?? {}).map(([k, v]) => k + "=" + v).join("\n");
		}
		/** 文本 → 记录；非法行记入 problems 并跳过。 */
		function linesToRecord(text, field, problems) {
			const out = {};
			for (const rawLine of text.split("\n")) {
				const line = rawLine.trim();
				if (line.length === 0) continue;
				const eq = line.indexOf("=");
				if (eq <= 0) {
					problems.push(field + "：行「" + line + "」不是 KEY=VALUE 格式");
					continue;
				}
				out[line.slice(0, eq).trim()] = line.slice(eq + 1);
			}
			return out;
		}
		/** 文本 → 参数数组：按行拆分、trim、跳过空行。 */
		function linesToArray(text) {
			return text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
		}
		//#endregion
		//#region src/shared/skill-locate.ts
		/**
		* 在相对路径列表中定位 skill 根。路径约定为 posix 风格（`/` 分隔）、
		* 不含 `./` 或 `..` 段（调用方在解压/收集时已规范化）。
		*/
		function locateSkillRoot(paths) {
			const skillFiles = paths.filter((p) => p === "SKILL.md" || p.endsWith("/SKILL.md"));
			if (skillFiles.length > 0) {
				const depth = (p) => p.split("/").length;
				const minDepth = Math.min(...skillFiles.map(depth));
				const shallowest = skillFiles.filter((p) => depth(p) === minDepth);
				if (shallowest.length > 1) return {
					ok: false,
					error: `archive contains multiple skills (${shallowest.map((p) => p.slice(0, -9) || ".").join(", ")}) — pick one or use a subfolder URL`
				};
				const skillFile = shallowest[0];
				return {
					ok: true,
					root: {
						baseDir: skillFile === "SKILL.md" ? "" : skillFile.slice(0, -9),
						kind: "directory"
					}
				};
			}
			const flatCandidates = paths.filter((p) => !p.includes("/") && p.endsWith(".md"));
			if (flatCandidates.length === 1) return {
				ok: true,
				root: {
					baseDir: "",
					kind: "flat"
				}
			};
			if (flatCandidates.length > 1) return {
				ok: false,
				error: `archive has multiple top-level .md files (${flatCandidates.join(", ")}) and no SKILL.md`
			};
			return {
				ok: false,
				error: "no SKILL.md or top-level .md found in archive"
			};
		}
		/**
		* 若所有路径共享同一个首段（zipball 典型的 `<owner>-<repo>-<sha>/` 顶层
		* 文件夹），返回剥掉该首段后的路径列表；否则原样返回。
		*/
		function stripCommonTopFolder(paths) {
			if (paths.length === 0) return paths;
			const firstSegment = paths[0].split("/")[0];
			if (!paths.every((p) => p.includes("/") && p.split("/")[0] === firstSegment)) return paths;
			return paths.map((p) => p.slice(firstSegment.length + 1));
		}
		/**
		* 按定位结果把一组文件裁剪并重定根：只保留 skill 根下的文件，路径改写为
		* 相对 skill 根。flat 布局只保留那个 .md 文件本身。
		*/
		function rerootEntries(entries, root) {
			if (root.kind === "flat") return entries.filter((e) => !e.path.includes("/") && e.path.endsWith(".md"));
			const prefix = root.baseDir === "" ? "" : `${root.baseDir}/`;
			return entries.filter((e) => prefix === "" || e.path.startsWith(prefix)).map((e) => ({
				...e,
				path: prefix === "" ? e.path : e.path.slice(prefix.length)
			}));
		}
		//#endregion
		//#region src/client/unzip.ts
		const EOCD_SIGNATURE = 101010256;
		const CENTRAL_SIGNATURE = 33639248;
		const LOCAL_SIGNATURE = 67324752;
		const EOCD_SEARCH_WINDOW = 65557;
		/** 解压输出的累计上限（zip bomb：高压缩比输入可膨胀数 GB 进浏览器内存）。 */
		const MAX_EXTRACT_BYTES = 67108864;
		/** 解压整个 zip；目录条目跳过，不支持的条目抛错。 */
		async function unzip(archive) {
			if (typeof DecompressionStream === "undefined") throw new Error("this browser does not support zip extraction (DecompressionStream unavailable)");
			const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
			const decoder = new TextDecoder("utf-8");
			const eocdOffset = findEocd(view);
			const entryCount = view.getUint16(eocdOffset + 10, true);
			let centralOffset = view.getUint32(eocdOffset + 16, true);
			const entries = [];
			let totalBytes = 0;
			for (let i = 0; i < entryCount; i += 1) {
				if (view.getUint32(centralOffset, true) !== CENTRAL_SIGNATURE) throw new Error(`corrupt zip: bad central directory record #${i}`);
				const flags = view.getUint16(centralOffset + 8, true);
				const method = view.getUint16(centralOffset + 10, true);
				const compressedSize = view.getUint32(centralOffset + 20, true);
				const nameLength = view.getUint16(centralOffset + 28, true);
				const extraLength = view.getUint16(centralOffset + 30, true);
				const commentLength = view.getUint16(centralOffset + 32, true);
				const localOffset = view.getUint32(centralOffset + 42, true);
				const name = decoder.decode(archive.subarray(centralOffset + 46, centralOffset + 46 + nameLength)).split("\\").join("/");
				centralOffset += 46 + nameLength + extraLength + commentLength;
				if (name.endsWith("/")) continue;
				if ((flags & 1) !== 0) throw new Error(`encrypted zip entries are not supported ("${name}")`);
				if (localOffset + 30 > view.byteLength || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) throw new Error(`corrupt zip: bad local header for "${name}"`);
				const localNameLength = view.getUint16(localOffset + 26, true);
				const localExtraLength = view.getUint16(localOffset + 28, true);
				const dataStart = localOffset + 30 + localNameLength + localExtraLength;
				if (compressedSize > view.byteLength - dataStart) throw new Error(`corrupt zip: data overruns archive for "${name}"`);
				const compressed = archive.subarray(dataStart, dataStart + compressedSize);
				let data;
				if (method === 0) {
					if (totalBytes + compressedSize > MAX_EXTRACT_BYTES) throw new Error(`extracted data exceeds ${MAX_EXTRACT_BYTES} bytes (zip bomb?)`);
					data = compressed.slice();
				} else if (method === 8) data = await readWithLimit(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")), MAX_EXTRACT_BYTES - totalBytes, name);
				else throw new Error(`unsupported zip compression method ${method} ("${name}")`);
				totalBytes += data.byteLength;
				entries.push({
					path: name,
					data
				});
			}
			return entries;
		}
		/** 流式读取解压输出，累计超限即以明确文案拒绝（配合上面的上限分摊）。 */
		async function readWithLimit(stream, limit, name) {
			const reader = stream.getReader();
			const chunks = [];
			let total = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.byteLength;
				if (total > limit) {
					await reader.cancel().catch(() => void 0);
					throw new Error(`extracted data for "${name}" exceeds the zip extract limit`);
				}
				chunks.push(value);
			}
			const out = new Uint8Array(total);
			let offset = 0;
			for (const chunk of chunks) {
				out.set(chunk, offset);
				offset += chunk.byteLength;
			}
			return out;
		}
		/** 从尾部窗口倒扫 EOCD 签名；找不到即不是（或已损坏的）zip。 */
		function findEocd(view) {
			if (view.byteLength < 22) throw new Error("not a zip archive (too short)");
			const windowStart = Math.max(0, view.byteLength - EOCD_SEARCH_WINDOW);
			for (let offset = view.byteLength - 22; offset >= windowStart; offset -= 1) if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
			throw new Error("not a zip archive (end of central directory not found)");
		}
		//#endregion
		//#region src/client/zip.ts
		/** base64 → 字节（浏览器 atob；分块避免参数过长）。 */
		function base64ToBytes(base64) {
			const binary = atob(base64);
			const bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
			return bytes;
		}
		/** 把若干条目打成 store-only ZIP，返回整个归档的字节。 */
		function buildZip(entries) {
			const encoder = new TextEncoder();
			const chunks = [];
			const central = [];
			let offset = 0;
			for (const entry of entries) {
				const nameBytes = encoder.encode(entry.name);
				const crc = crc32(entry.data);
				const { dosTime, dosDate } = dosDateTime(/* @__PURE__ */ new Date());
				const local = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(30));
				local.setUint32(0, 67324752, true);
				local.setUint16(4, 20, true);
				local.setUint16(6, 2048, true);
				local.setUint16(8, 0, true);
				local.setUint16(10, dosTime, true);
				local.setUint16(12, dosDate, true);
				local.setUint32(14, crc, true);
				local.setUint32(18, entry.data.length, true);
				local.setUint32(22, entry.data.length, true);
				local.setUint16(26, nameBytes.length, true);
				local.setUint16(28, 0, true);
				chunks.push(new Uint8Array(local.buffer), nameBytes, entry.data);
				const record = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(46));
				record.setUint32(0, 33639248, true);
				record.setUint16(4, 20, true);
				record.setUint16(6, 20, true);
				record.setUint16(8, 2048, true);
				record.setUint16(10, 0, true);
				record.setUint16(12, dosTime, true);
				record.setUint16(14, dosDate, true);
				record.setUint32(16, crc, true);
				record.setUint32(20, entry.data.length, true);
				record.setUint32(24, entry.data.length, true);
				record.setUint16(28, nameBytes.length, true);
				record.setUint32(42, offset, true);
				central.push(new Uint8Array(record.buffer), nameBytes);
				offset += 30 + nameBytes.length + entry.data.length;
			}
			const centralStart = offset;
			let centralSize = 0;
			for (const chunk of central) centralSize += chunk.length;
			const eocd = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(22));
			eocd.setUint32(0, 101010256, true);
			eocd.setUint16(8, entries.length, true);
			eocd.setUint16(10, entries.length, true);
			eocd.setUint32(12, centralSize, true);
			eocd.setUint32(16, centralStart, true);
			const total = centralStart + centralSize + 22;
			const out = new Uint8Array(total);
			let cursor = 0;
			for (const chunk of [
				...chunks,
				...central,
				new Uint8Array(eocd.buffer)
			]) {
				out.set(chunk, cursor);
				cursor += chunk.length;
			}
			return out;
		}
		/** 触发一次浏览器下载（Blob → objectURL → 临时 <a> 点击 → 回收）。 */
		function downloadBytes(filename, data, mime = "application/octet-stream") {
			const blob = new Blob([data], { type: mime });
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = filename;
			anchor.click();
			setTimeout(() => URL.revokeObjectURL(url), 1e3);
		}
		/** CRC-32（ZIP 必需；查表法，表懒初始化一次）。 */
		let crcTable;
		function crc32(data) {
			if (crcTable === void 0) {
				crcTable = /* @__PURE__ */ new Uint32Array(256);
				for (let n = 0; n < 256; n += 1) {
					let c = n;
					for (let k = 0; k < 8; k += 1) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
					crcTable[n] = c >>> 0;
				}
			}
			let crc = 4294967295;
			for (let i = 0; i < data.length; i += 1) crc = (crcTable[(crc ^ data[i]) & 255] ^ crc >>> 8) >>> 0;
			return (crc ^ 4294967295) >>> 0;
		}
		/** Date → DOS 时间/日期字段（ZIP 头部格式；月/年越界时钳位）。 */
		function dosDateTime(date) {
			const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
			return {
				dosTime: date.getHours() << 11 | date.getMinutes() << 5 | Math.floor(date.getSeconds() / 2),
				dosDate: (year - 1980 & 127) << 9 | date.getMonth() + 1 << 5 | date.getDate()
			};
		}
		//#endregion
		//#region src/client/panel.tsx
		/**
		* Capability Panel 的 React 视图（侧栏底部按钮弹出的浮层面板）。
		*
		* 根容器按能力域分 Tab：
		*   - Skills：当前工作区项目级技能（`<项目根>/.agents/skills`）；
		*   - MCP：当前工作区项目级 `.mcp.json` 的 server 管理，带实时挂载状态
		*     （见 `mcp-panel.tsx`）。
		*
		* 工作区在左侧平铺为导航列表（不用下拉），默认高亮当前会话的工作区；
		* 点击任一行即把面板切换到该工作区，技能 / MCP 两个域共用同一选择。
		*
		* @module dsh-workspace-skill-mcp/client/panel
		*/
		/** 每个域 Tab 的展示文案。 */
		const DOMAIN_LABEL = {
			skills: "技能",
			mcp: "MCP"
		};
		/** 面板根组件：头部（标题 + 当前工作区 + 关闭按钮 + 域 Tab）+ 当前域视图。 */
		function CapabilityPanel({ api }) {
			const [domain, setDomain] = (0, react.useState)("skills");
			const [workspace, setWorkspace] = (0, react.useState)(() => api.workspaceLabel());
			const [projects, setProjects] = (0, react.useState)(() => api.projects());
			(0, react.useEffect)(() => {
				let alive = true;
				const update = () => {
					if (!alive) return;
					setWorkspace(api.workspaceLabel());
					setProjects(api.projects());
				};
				const unsub = api.subscribeWorkspace(update);
				update();
				return () => {
					alive = false;
					unsub();
				};
			}, [api]);
			const workspaceValue = workspace !== void 0 && workspace !== "（无工作区）" ? workspace : "";
			const railItems = [...projects, ...workspaceValue.length > 0 && !projects.some((p) => p.path === workspaceValue) ? [{
				id: workspaceValue,
				path: workspaceValue
			}] : []];
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "skp-panel",
				"aria-label": "工作区技能",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("header", {
					className: "skp-header",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-tabs",
						role: "tablist",
						children: ["skills", "mcp"].map((d) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							role: "tab",
							"aria-selected": domain === d,
							className: domain === d ? "skp-tab skp-tab-active" : "skp-tab",
							onClick: () => setDomain(d),
							children: DOMAIN_LABEL[d]
						}, d))
					})
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "skp-main",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkspaceRail, {
						items: railItems,
						value: workspaceValue,
						onSelect: (path) => api.selectProject(path)
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-content",
						children: domain === "skills" ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillsView, {
							api,
							workspace
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)(McpView, {
							api,
							workspace
						})
					})]
				})]
			});
		}
		/**
		* 左侧工作区导航：把全部工作区平铺成列表（不再使用下拉）。
		*
		* 选中态由 `value`（当前生效的工作区路径）决定；点击即切换项目。
		*/
		function WorkspaceRail({ items, value, onSelect }) {
			const [query, setQuery] = (0, react.useState)("");
			const q = query.trim().toLowerCase();
			const visibleItems = (0, react.useMemo)(() => {
				if (q.length === 0) return items;
				return items.filter((item) => {
					const name = String(item.title ?? "").toLowerCase();
					const pathSegments = String(item.path).split(/[/\\]/).filter(Boolean);
					const basename = (pathSegments[pathSegments.length - 1] ?? "").toLowerCase();
					return name.includes(q) || name.length === 0 && basename.includes(q);
				});
			}, [items, q]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("nav", {
				className: "skp-wsrail",
				"aria-label": "工作区",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-wsrail-head",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: "工作区" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: "skp-wsrail-count",
							children: q.length > 0 ? `${visibleItems.length}/${items.length}` : items.length
						})]
					}),
					items.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
						className: "skp-ws-search",
						type: "text",
						placeholder: "搜索工作区…",
						"aria-label": "搜索工作区",
						autoComplete: "off",
						autoCorrect: "off",
						autoCapitalize: "off",
						spellCheck: false,
						value: query,
						onInput: (event) => setQuery(event.target.value),
						onChange: (event) => setQuery(event.target.value)
					}),
					items.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-wsrail-empty",
						children: "（无工作区）"
					}) : visibleItems.length === 0 ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-wsrail-empty",
						children: "无匹配的工作区"
					}) : visibleItems.map((item) => {
						const active = item.path === value;
						const hasTitle = typeof item.title === "string" && item.title.length > 0;
						return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: active ? "skp-ws-row skp-ws-row-active" : "skp-ws-row",
							"aria-current": active ? "true" : void 0,
							title: item.path,
							onClick: () => onSelect(item.path),
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "skp-ws-name",
								children: item.title ?? item.path
							}), hasTitle && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "skp-ws-path",
								children: item.path
							})]
						}, item.id);
					})
				]
			});
		}
		/**
		* 主面板整页：侧栏「工作区技能」导航行选中后渲染在主内容区。
		*/
		function WorkspaceSkillsPage({ api }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "skp-page",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(CapabilityPanel, { api })
			});
		}
		/**
		* 侧栏导航行图标（由宿主传入尺寸；currentColor 跟随选中/悬停色）。
		*/
		function WorkspaceSkillsIcon({ size }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.8,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7z" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M18.6 15.6l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7z" })]
			});
		}
		/** Skills 视图：列出当前项目 `.agents/skills` 下的全部技能。 */
		function SkillsView({ api, workspace }) {
			const skillsApi = api.skills;
			const [query, setQuery] = (0, react.useState)("");
			const [selected, setSelected] = (0, react.useState)(void 0);
			const [installOpen, setInstallOpen] = (0, react.useState)(false);
			const { data: allItems, loading, error, reload } = useAsyncList(() => skillsApi.list(), [skillsApi, workspace]);
			const items = allItems ?? [];
			const visible = (0, react.useMemo)(() => {
				const q = query.trim().toLowerCase();
				return items.filter((item) => q.length === 0 || item.name.toLowerCase().includes(q) || item.description.toLowerCase().includes(q));
			}, [items, query]);
			const selectedItem = items.find((item) => item.name === selected);
			const noWorkspace = !hasWorkspaceLabel(workspace);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-domain",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-subheader",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
							className: "skp-search",
							type: "search",
							placeholder: "搜索技能…",
							value: query,
							onChange: (e) => setQuery(e.target.value)
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: "skp-btn skp-btn-primary",
							disabled: noWorkspace,
							title: noWorkspace ? "需要可写的工作区才能安装" : void 0,
							onClick: () => setInstallOpen(true),
							children: "+ 安装"
						})]
					}),
					loading && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-status",
						children: "加载中…"
					}),
					error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: error
					}),
					!loading && !error && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-body",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("ul", {
							className: "skp-list",
							children: [visible.map((item) => {
								const state = invocationState(item);
								return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									className: selected === item.name ? "skp-row skp-row-active" : "skp-row",
									onClick: () => setSelected(item.name),
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "skp-row-name",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: `skp-dot ${state === "full" ? "skp-dot-enabled" : state === "partial" ? "skp-dot-partial" : ""}`,
											title: state === "none" ? "已禁用（用户与模型都不可调用）" : state === "partial" ? item.modelInvocable ? "仅用户不可调用（模型仍会触发）" : "仅模型不可调用（用户可 /name 调用）" : "已启用（模型与用户均可调用）"
										}), item.name]
									}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
										className: "skp-row-desc",
										children: item.description
									})]
								}) }, item.name);
							}), visible.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", {
								className: "skp-empty",
								children: noWorkspace ? "当前没有工作区。" : "本项目还没有技能。点「+ 安装」添加。"
							})]
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-detail",
							children: selectedItem ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(SkillDetail, {
								summary: selectedItem,
								api: skillsApi,
								onChanged: () => reload(),
								onRemoved: () => {
									setSelected(void 0);
									reload();
								}
							}, selectedItem.name) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "skp-detail-empty",
								children: "选择一项技能查看详情。"
							})
						})]
					}),
					installOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(InstallDialog, {
						api: skillsApi,
						hasWorkspace: !noWorkspace,
						onClose: () => setInstallOpen(false),
						onInstalled: () => {
							setInstallOpen(false);
							reload();
						},
						onReload: reload
					})
				]
			});
		}
		/** 调用状态三分：全启用 / 全禁用 / 部分禁用（仅其中一个方向被关）。 */
		function invocationState(item) {
			if (item.modelInvocable && item.userInvocable) return "full";
			if (!item.modelInvocable && !item.userInvocable) return "none";
			return "partial";
		}
		/**
		* 详情卡片：元信息 + 路径 + 写操作。
		*
		* 启用/禁用与调用方式都写项目 skill 的 frontmatter，宿主原生链路下一步即生效。
		*/
		function SkillDetail({ summary, api, onChanged, onRemoved }) {
			const [busy, setBusy] = (0, react.useState)(false);
			const [opError, setOpError] = (0, react.useState)(void 0);
			const [confirmRemove, setConfirmRemove] = (0, react.useState)(false);
			const [exportPathOpen, setExportPathOpen] = (0, react.useState)(false);
			const doSetEnabled = async (next) => {
				setBusy(true);
				setOpError(void 0);
				try {
					const result = await api.setEnabled({
						...skillRef(summary),
						enabled: next
					});
					if (!result.ok) {
						setOpError(result.errors.join("; "));
						return;
					}
					onChanged();
				} catch (error) {
					setOpError(String(error));
				} finally {
					setBusy(false);
				}
			};
			const doSetInvocation = async (modelInvocable, userInvocable) => {
				setBusy(true);
				setOpError(void 0);
				try {
					const result = await api.setInvocation({
						...skillRef(summary),
						modelInvocable,
						userInvocable
					});
					if (!result.ok) {
						setOpError(result.errors.join("; "));
						return;
					}
					onChanged();
				} catch (error) {
					setOpError(String(error));
				} finally {
					setBusy(false);
				}
			};
			/** 导出为浏览器下载：flat ⇒ 单个 .md；directory ⇒ 打 zip（store-only）。 */
			const doExportDownload = async () => {
				setBusy(true);
				setOpError(void 0);
				try {
					const result = await api.exportFiles(skillRef(summary));
					if (!result.ok) {
						setOpError(result.errors.join("; "));
						return;
					}
					if (result.format === "flat" && result.files.length === 1) downloadBytes(`${result.name}.md`, base64ToBytes(result.files[0].content), "text/markdown");
					else {
						const zip = buildZip(result.files.map((file) => ({
							name: `${result.name}/${file.path}`,
							data: base64ToBytes(file.content)
						})));
						downloadBytes(`${result.name}.zip`, zip, "application/zip");
					}
				} catch (error) {
					setOpError(String(error));
				} finally {
					setBusy(false);
				}
			};
			/** 移除：两击确认。 */
			const doRemove = async () => {
				if (!confirmRemove) {
					setConfirmRemove(true);
					return;
				}
				setBusy(true);
				setOpError(void 0);
				try {
					const result = await api.remove(skillRef(summary));
					if (!result.ok) {
						setOpError(result.errors.join("; "));
						setConfirmRemove(false);
						return;
					}
					onRemoved();
				} catch (error) {
					setOpError(String(error));
					setConfirmRemove(false);
				} finally {
					setBusy(false);
				}
			};
			const state = invocationState(summary);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "skp-detail-card",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-detail-head",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: summary.name })
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "skp-detail-actions",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: `skp-btn ${state === "full" ? "skp-state-on" : state === "partial" ? "skp-state-partial" : "skp-state-off"}`,
								disabled: busy,
								title: state === "full" ? "点击禁用（用户与模型都不可调用）" : "点击启用（恢复用户与模型调用）",
								onClick: () => void doSetEnabled(state !== "full"),
								children: state === "full" ? "已启用" : state === "none" ? "已禁用" : "部分禁用"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn",
								disabled: busy,
								onClick: doExportDownload,
								children: "导出"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn",
								disabled: busy,
								onClick: () => setExportPathOpen(true),
								children: "导出到路径…"
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: confirmRemove ? "skp-btn skp-btn-danger" : "skp-btn skp-btn-danger-ghost",
								disabled: busy,
								title: "删除本项目中的这份技能",
								onClick: doRemove,
								children: confirmRemove ? "确认删除？" : "删除"
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dl", {
						className: "skp-detail-fields",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "描述" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: summary.description }),
							summary.whenToUse !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "使用时机" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: summary.whenToUse })] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "调用方式" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "skp-invoke-btns",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: `skp-btn ${summary.modelInvocable ? "skp-state-on" : "skp-state-off"}`,
									disabled: busy,
									title: summary.modelInvocable ? "点击关闭模型调用（agent 不再自动触发；用户仍可 /name 调用）" : "点击开启模型调用（agent 可自动触发）",
									onClick: () => void doSetInvocation(!summary.modelInvocable, summary.userInvocable),
									children: ["模型调用 ", summary.modelInvocable ? "✓" : "✗"]
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: `skp-btn ${summary.userInvocable ? "skp-state-on" : "skp-state-off"}`,
									disabled: busy,
									title: summary.userInvocable ? "点击关闭用户调用（输入框 /name 不再注入此技能；模型仍可自动触发）" : "点击开启用户调用（输入框 /name 可注入此技能）",
									onClick: () => void doSetInvocation(summary.modelInvocable, !summary.userInvocable),
									children: ["用户调用 ", summary.userInvocable ? "✓" : "✗"]
								})]
							}) }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "来源" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", { children: summary.source }),
							summary.path !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("dt", { children: "路径" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("dd", {
								className: "skp-path",
								children: summary.path
							})] })
						]
					}),
					opError !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "skp-error",
						children: opError
					}),
					exportPathOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExportToPathDialog, {
						summary,
						api,
						onClose: () => setExportPathOpen(false)
					})
				]
			});
		}
		/** 组装一行的寻址入参：项目技能只按名称寻址。 */
		function skillRef(summary) {
			return { name: summary.name };
		}
		/** 安装对话框的来源模式与 Tab 文案。 */
		const INSTALL_MODE = {
			library: "预置",
			upload: "上传",
			url: "URL"
		};
		/**
		* 安装对话框：三种来源——浏览器上传（单个 .md / 整个 skill 目录 / .zip
		* 压缩包）、宿主磁盘路径、URL 下载。目标固定为项目 `.agents/skills`。
		*/
		function InstallDialog({ api, hasWorkspace, onClose, onInstalled, onReload }) {
			const [mode, setMode] = (0, react.useState)("library");
			const [overwrite, setOverwrite] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [errors, setErrors] = (0, react.useState)([]);
			const [library, setLibrary] = (0, react.useState)(void 0);
			const [libraryError, setLibraryError] = (0, react.useState)(void 0);
			const [selectedEntries, setSelectedEntries] = (0, react.useState)([]);
			const [url, setUrl] = (0, react.useState)("");
			const [picked, setPicked] = (0, react.useState)(void 0);
			const fileInputRef = (0, react.useRef)(null);
			const dirInputRef = (0, react.useRef)(null);
			const zipInputRef = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				if (mode !== "library") return;
				let alive = true;
				setLibraryError(void 0);
				api.sources().then((view) => {
					if (!alive) return;
					setLibrary(view);
					setSelectedEntries([]);
				}).catch((error) => {
					if (alive) setLibraryError(String(error));
				});
				return () => {
					alive = false;
				};
			}, [mode, api]);
			/** 选中单个 .md 文件（flat 安装）。 */
			const onPickFile = async (input) => {
				const file = input.files?.[0];
				input.value = "";
				if (file === void 0) return;
				setErrors([]);
				try {
					const content = await fileToBase64(file);
					setPicked({
						label: file.name,
						files: [{
							path: file.name,
							content
						}]
					});
				} catch (error) {
					setErrors([String(error)]);
				}
			};
			/** 选中整个目录（directory 安装）：剥掉首段得到 skill 内部相对路径。 */
			const onPickDirectory = async (input) => {
				const files = Array.from(input.files ?? []);
				input.value = "";
				if (files.length === 0) return;
				setErrors([]);
				try {
					const payload = [];
					let folder = "";
					for (const file of files) {
						const segments = (file.webkitRelativePath || file.name).split("/");
						folder = segments[0] ?? folder;
						const inner = segments.slice(1).join("/");
						if (inner.length === 0) continue;
						payload.push({
							path: inner,
							content: await fileToBase64(file)
						});
					}
					if (!payload.some((entry) => entry.path === "SKILL.md")) {
						setPicked(void 0);
						setErrors([`文件夹 "${folder}" 的根目录下没有 SKILL.md`]);
						return;
					}
					setPicked({
						label: `${folder}/（${payload.length} 个文件）`,
						files: payload
					});
				} catch (error) {
					setErrors([String(error)]);
				}
			};
			/** 选中 .zip 压缩包：浏览器端解压 → 剥公共顶层目录 → 定位 skill 根。 */
			const onPickArchive = async (input) => {
				const file = input.files?.[0];
				input.value = "";
				if (file === void 0) return;
				setErrors([]);
				try {
					const entries = await unzip(new Uint8Array(await file.arrayBuffer()));
					const stripped = stripCommonTopFolder(entries.map((entry) => entry.path));
					const normalized = entries.map((entry, i) => ({
						...entry,
						path: stripped[i]
					}));
					const located = locateSkillRoot(normalized.map((entry) => entry.path));
					if (!located.ok) {
						setPicked(void 0);
						setErrors([located.error]);
						return;
					}
					const payload = rerootEntries(normalized, located.root).map((entry) => ({
						path: entry.path,
						content: bytesToBase64(entry.data)
					}));
					setPicked({
						label: `${file.name}（${payload.length} 个文件）`,
						files: payload
					});
				} catch (error) {
					setPicked(void 0);
					setErrors([String(error)]);
				}
			};
			const doInstall = async () => {
				setBusy(true);
				setErrors([]);
				try {
					if (mode === "library") {
						if (selectedEntries.length === 0) {
							setErrors(["请选择至少一个预置技能"]);
							return;
						}
						const failures = [];
						let installed = 0;
						for (const entry of selectedEntries) {
							const result = await api.installFromLibrary({
								entry,
								overwrite
							});
							if (result.ok) installed += 1;
							else failures.push(entry + "：" + result.errors.join("; "));
						}
						if (failures.length > 0) {
							onReload();
							setErrors(["已安装 " + installed + " 个，失败 " + failures.length + " 个：", ...failures]);
							return;
						}
						onInstalled();
						return;
					}
					const result = mode === "upload" ? await api.installUpload({
						files: picked?.files ?? [],
						overwrite
					}) : await api.installFromUrl({
						url: url.trim(),
						overwrite
					});
					if (!result.ok) {
						setErrors(result.errors);
						return;
					}
					onInstalled();
				} catch (error) {
					setErrors([String(error)]);
				} finally {
					setBusy(false);
				}
			};
			const librarySkills = library?.skills ?? [];
			const allSelected = librarySkills.length > 0 && selectedEntries.length === librarySkills.length;
			const someSelected = selectedEntries.length > 0 && !allSelected;
			const toggleEntry = (entry) => {
				setSelectedEntries((prev) => prev.includes(entry) ? prev.filter((item) => item !== entry) : [...prev, entry]);
			};
			const canSubmit = !busy && hasWorkspace && (mode === "upload" ? picked !== void 0 : mode === "library" ? selectedEntries.length > 0 : url.trim().length > 0);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				title: "安装技能",
				onClose,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "skp-form",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-tabs",
							role: "tablist",
							children: Object.keys(INSTALL_MODE).map((m) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								role: "tab",
								"aria-selected": mode === m,
								className: mode === m ? "skp-tab skp-tab-active" : "skp-tab",
								onClick: () => setMode(m),
								children: INSTALL_MODE[m]
							}, m))
						}),
						mode === "upload" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-field",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "来源"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "skp-subheader-row",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "skp-btn",
											onClick: () => fileInputRef.current?.click(),
											children: "选择 .md 文件"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "skp-btn",
											onClick: () => dirInputRef.current?.click(),
											children: "选择文件夹"
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: "skp-btn",
											onClick: () => zipInputRef.current?.click(),
											children: "选择 .zip"
										})
									]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									ref: fileInputRef,
									type: "file",
									accept: ".md,text/markdown",
									hidden: true,
									onChange: (e) => void onPickFile(e.currentTarget)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									ref: (el) => {
										dirInputRef.current = el;
										el?.setAttribute("webkitdirectory", "");
									},
									type: "file",
									multiple: true,
									hidden: true,
									onChange: (e) => void onPickDirectory(e.currentTarget)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									ref: zipInputRef,
									type: "file",
									accept: ".zip,application/zip",
									hidden: true,
									onChange: (e) => void onPickArchive(e.currentTarget)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-note",
									children: picked !== void 0 ? `已选择：${picked.label}` : "选择单个 <名称>.md 文件、包含 SKILL.md 的文件夹，或 .zip 压缩包。"
								})
							]
						}),
						mode === "library" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-field",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "预置"
								}),
								library === void 0 && libraryError === void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "skp-pick-loading",
									"aria-live": "polite",
									children: "加载中…"
								}),
								libraryError !== void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "skp-error",
									children: libraryError
								}),
								library !== void 0 && library.dir === void 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-note",
									children: "未配置预置技能目录。请在插件配置中设置 skillLibrary，或设置环境变量 DSH_SKILL_LIBRARY。"
								}),
								library !== void 0 && library.dir !== void 0 && library.skills.length === 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "skp-note",
									children: ["预置技能为空：", library.dir]
								}),
								library !== void 0 && library.skills.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
										className: "skp-pick-all",
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
											type: "checkbox",
											checked: allSelected,
											ref: (el) => {
												if (el !== null) el.indeterminate = someSelected;
											},
											onChange: () => setSelectedEntries(allSelected ? [] : library.skills.map((skill) => skill.entry))
										}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [
											"全选（",
											selectedEntries.length,
											"/",
											library.skills.length,
											"）"
										] })]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", {
										className: "skp-pick-list",
										children: library.skills.map((skill) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
											className: "skp-pick-row",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
													type: "checkbox",
													checked: selectedEntries.includes(skill.entry),
													onChange: () => toggleEntry(skill.entry)
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-pick-name",
													children: skill.name
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-pick-desc",
													title: skill.description,
													children: skill.description
												}),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
													className: "skp-tag skp-tag-flat",
													children: skill.format === "directory" ? "目录" : "单文件"
												})
											]
										}) }, skill.entry))
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "skp-note",
										children: ["目录：", library.dir]
									})
								] }),
								library !== void 0 && library.errors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "skp-error",
									children: library.errors.join("\n")
								})
							]
						}),
						mode === "url" && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-field",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-field-label",
									children: "下载 URL"
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
									className: "skp-input",
									type: "url",
									placeholder: "https://github.com/<owner>/<repo>[/tree/<branch>/<dir>] 或 .zip / .md 链接",
									value: url,
									onChange: (e) => setUrl(e.target.value)
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: "skp-note",
									children: "支持 GitHub 仓库（整库或 /tree/… 子目录）、.zip 链接或 raw .md 链接。"
								})
							]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: "skp-field skp-field-inline",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "checkbox",
								checked: overwrite,
								onChange: (e) => setOverwrite(e.target.checked)
							}), "同名技能已存在时覆盖"]
						}),
						!hasWorkspace && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-error",
							children: "需要可写的工作区才能安装。"
						}),
						errors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-error",
							children: errors.join("\n")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-modal-actions",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn",
								onClick: onClose,
								children: "取消"
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn skp-btn-primary",
								disabled: !canSubmit,
								onClick: doInstall,
								children: busy ? "安装中…" : mode === "library" && selectedEntries.length > 0 ? "安装 " + selectedEntries.length + " 个" : "安装"
							})]
						})
					]
				})
			});
		}
		/** 导出到宿主路径的小对话框：目标目录 + 覆盖开关。 */
		function ExportToPathDialog({ summary, api, onClose }) {
			const [destDir, setDestDir] = (0, react.useState)("");
			const [overwrite, setOverwrite] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [errors, setErrors] = (0, react.useState)([]);
			const doExport = async () => {
				setBusy(true);
				setErrors([]);
				try {
					const result = await api.exportToPath({
						...skillRef(summary),
						destDir: destDir.trim(),
						overwrite
					});
					if (!result.ok) {
						setErrors(result.errors);
						return;
					}
					onClose();
				} catch (error) {
					setErrors([String(error)]);
				} finally {
					setBusy(false);
				}
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(Modal, {
				title: `将「${summary.name}」导出到路径`,
				onClose,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: "skp-form",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-field",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: "skp-field-label",
								children: "宿主上的目标目录"
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								className: "skp-input",
								type: "text",
								placeholder: "/path/to/目标目录",
								value: destDir,
								onChange: (e) => setDestDir(e.target.value)
							})]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
							className: "skp-field skp-field-inline",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
								type: "checkbox",
								checked: overwrite,
								onChange: (e) => setOverwrite(e.target.checked)
							}), "目标已存在时覆盖"]
						}),
						errors.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "skp-error",
							children: errors.join("\n")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "skp-modal-actions",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn",
								onClick: onClose,
								children: "取消"
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "skp-btn skp-btn-primary",
								disabled: busy || destDir.trim().length === 0,
								onClick: doExport,
								children: busy ? "导出中…" : "导出"
							})]
						})
					]
				})
			});
		}
		/** File → base64（readAsDataURL 剥掉 `data:…;base64,` 前缀）。 */
		function fileToBase64(file) {
			return new Promise((resolve, reject) => {
				const reader = new FileReader();
				reader.onerror = () => reject(reader.error ?? /* @__PURE__ */ new Error(`读取 ${file.name} 失败`));
				reader.onload = () => {
					const dataUrl = String(reader.result);
					resolve(dataUrl.slice(dataUrl.indexOf(",") + 1));
				};
				reader.readAsDataURL(file);
			});
		}
		/** 字节 → base64（分块避免 fromCharCode 参数过长）。 */
		function bytesToBase64(bytes) {
			let binary = "";
			const CHUNK = 32768;
			for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
			return btoa(binary);
		}
		//#endregion
		//#region src/client.ts
		/** locale 字典的命名空间。 */
		const NS = "capabilityPanel";
		/** 主面板 id：同时作为 `sidebar.panellist` 行 id 与 `main` keyed slot 的 key。 */
		const PANEL_ID = "workspace-skills";
		/** 简体中文词典（预留脚手架，组件当前硬编码文案）。 */
		const zh = {
			"panel.title": "工作区技能",
			"panel.domain.skills": "技能",
			"panel.domain.mcp": "MCP",
			"panel.search": "搜索…",
			"panel.loading": "加载中…",
			"panel.empty": "没有匹配项。",
			"panel.none": "（无工作区）"
		};
		/** 英文词典，键集合与 zh 完全一致。 */
		const en = {
			"panel.title": "Workspace Skills",
			"panel.domain.skills": "Skills",
			"panel.domain.mcp": "MCP",
			"panel.search": "Search…",
			"panel.loading": "Loading…",
			"panel.empty": "Nothing matches.",
			"panel.none": "(no workspace)"
		};
		/** 客户端强依赖的服务。 */
		const inject = [
			"connection",
			"slots",
			"locale",
			"workspaces"
		];
		/** 客户端插件主体：注入样式、注册 locale、构造传输适配器、注册侧栏入口。 */
		function apply(ctx) {
			const disposers = [];
			disposers.push(installStyles());
			if (ctx.locale?.register) disposers.push(ctx.locale.register(NS, {
				zh,
				en
			}));
			const workspaceListeners = /* @__PURE__ */ new Set();
			const notifyWorkspaceListeners = () => {
				for (const listener of workspaceListeners) try {
					listener();
				} catch {}
			};
			const selection = { cwd: void 0 };
			const effectiveCwd = () => selection.cwd ?? currentWorkspaceCwd(ctx);
			const api = createPanelApi({
				rpc: ctx.get("connection")?.rpc,
				currentWorkspaceCwd: effectiveCwd,
				subscribeWorkspace: (listener) => {
					workspaceListeners.add(listener);
					return () => {
						workspaceListeners.delete(listener);
					};
				},
				listProjects: () => listWorkspaceOptions(ctx),
				selectProject: (path) => {
					if (selection.cwd === path) return;
					selection.cwd = path;
					notifyWorkspaceListeners();
				}
			});
			let lastCwd = effectiveCwd();
			let lastItemsKey = workspaceItemsKey(ctx);
			const onGraphChange = () => {
				const next = effectiveCwd();
				const itemsKey = workspaceItemsKey(ctx);
				if (next === lastCwd && itemsKey === lastItemsKey) return;
				lastCwd = next;
				lastItemsKey = itemsKey;
				notifyWorkspaceListeners();
			};
			const unsubSessions = ctx.get("sessions")?.list?.subscribe?.(onGraphChange);
			const unsubWorkspaces = ctx.get("workspaces")?.list?.subscribe?.(onGraphChange);
			if (typeof unsubSessions === "function") disposers.push(unsubSessions);
			if (typeof unsubWorkspaces === "function") disposers.push(unsubWorkspaces);
			if (ctx.slots?.inject && ctx.slots.register) {
				const disposePanel = ctx.slots.inject("main", () => ctx.slots.register({
					name: "main",
					key: PANEL_ID,
					inject: () => ({})
				}, () => WorkspaceSkillsPage({ api })));
				if (typeof disposePanel === "function") disposers.push(disposePanel);
				const disposeNav = ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
					name: "sidebar.panellist",
					id: PANEL_ID,
					order: 50,
					label: "工作区技能"
				}, (props) => WorkspaceSkillsIcon({ size: props?.size ?? 16 })));
				if (typeof disposeNav === "function") disposers.push(disposeNav);
			}
			ctx.effect?.(() => () => {
				for (const dispose of disposers) dispose();
			}, "dsh-workspace-skill-mcp: client");
		}
		/**
		* 推导当前活动的工作区目录（若存在）。
		*
		* 最高保真来源是当前 session 自己的工作目录（`sessions.list` →
		* `byId[current].cwd`）；session 存在但还没有 cwd 时，回退到包含它的
		* Workspace；没有当前 session 时用最近活跃的 workspace，再退到第一个注册的
		* workspace。
		*/
		function currentWorkspaceCwd(ctx) {
			let current;
			try {
				const snap = ctx.get("sessions")?.list?.getSnapshot?.();
				current = snap?.current;
				if (typeof current === "string") {
					const cwd = snap?.byId?.[current]?.cwd;
					if (typeof cwd === "string" && cwd.length > 0) return cwd;
				}
			} catch {}
			try {
				const workspaces = ctx.get("workspaces");
				const items = workspaces?.list?.getSnapshot?.()?.items ?? [];
				if (typeof current === "string") {
					const owned = items.find((w) => w.sessionIds?.includes?.(current));
					if (owned?.path) return owned.path;
				}
				const recent = workspaces?.list?.getSnapshot?.()?.recentWorkspaceId;
				if (typeof recent === "string") {
					const item = items.find((w) => w.workspaceId === recent);
					if (item?.path) return item.path;
				}
				return items[0]?.path;
			} catch {
				return;
			}
		}
		/** 读取已知工作区，供面板的项目下拉框使用。 */
		function listWorkspaceOptions(ctx) {
			try {
				return (ctx.get("workspaces")?.list?.getSnapshot?.()?.items ?? []).filter((w) => typeof w.path === "string" && w.path.length > 0).map((w) => ({
					id: String(w.workspaceId ?? w.path),
					path: w.path,
					...typeof w.title === "string" && w.title.length > 0 ? { title: w.title } : {}
				}));
			} catch {
				return [];
			}
		}
		/** 工作区列表的廉价变更检测键。 */
		function workspaceItemsKey(ctx) {
			return listWorkspaceOptions(ctx).map((o) => o.id + ":" + o.path + ":" + (o.title ?? "")).join("|");
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});

//# sourceMappingURL=client.map