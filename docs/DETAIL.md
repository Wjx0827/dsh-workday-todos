# 工作日待办（dsh-workday-todos）

按工作日记录待办事项和每个事项的完成度，并自动把「事项」与项目、Git 分支、文档链接等信息关联起来。

## 怎么用

在对话里用一句自然语言汇报即可，助手会自动调用本插件的工具：

- 「今天修复了登录页 token 过期跳转失败，完成 60%，分支 feature/login，设计稿 https://…」
- 「上午写接口文档做完了；下午评审设计稿还没开始」
- 「昨天发布 v1.2 已完成」
- 「登录 bug 修到 80% 了，联调通过」

记录时插件会：

1. 从当前会话的工作区自动探测**项目名**与 **Git 分支**（detached HEAD 记录为 `detached@<sha>`），用户明确说出的分支/项目优先；
2. 把**完成度**换算为状态：`0%` 待办、`1–99%` 进行中、`100%` 已完成；
3. 保存**详情、文档 / 设计稿 / PR 链接、标签、优先级**；
4. 每次进度或状态变化都追加一条**进度历史**（时间、状态、完成度、说明）；
5. 同一天里标题相同的事项会合并更新，而不是重复新增。

## 十个工具

| 工具 | 用途 |
| --- | --- |
| `todo_add` | 新增一个或多个事项（items），自动补全项目 / 分支；同日同名合并 |
| `todo_update` | 用 `id`（或 `date` + `title`）更新状态、完成度、详情、链接、分支、标签，并可写一条进度说明 |
| `todo_query` | 按日期 / 日期范围 / 状态 / 关键词 / 项目查询，返回每项的状态、完成度、分支、链接与进度历史 |
| `todo_day` | 某一天的工作总览：统计、当日备注、全部事项、此前尚未完成的遗留事项（适合生成日报） |
| `todo_day_summary` | 某一天的每日工作总结与当日留痕（`date` 必填）：返回统计、留痕时间线、已保存总结与总结草稿（`draft: true` 时由当前模型根据当天待办、完成进度、留痕与备注生成，无可用模型时回退到规则草稿）；带 `summary` 时保存为当天的工作总结（传空串清空），用于助手按用户口述润色并记录「今天做了什么」 |
| `todo_reminder_settings` | 查看或修改提醒设置：`morning` 早上提醒（默认工作日 09:00，提醒当天待办）、`evening` 下班提醒（默认工作日 18:00，提醒填写今天各项进展）、`weekly` 每周周报（默认每周五 17:00，可改星期 `weekday` 1–7 与时间）、`autoInject` 是否每轮自动注入今日待办（默认 `true`，设为 `false` 后助手按需用 `todo_query` / `todo_day` 查询）、`sortMode` 待办排序（`auto` 默认：置顶 → 优先级高→低 → 计划完成时间早→晚（未填日期排后）→ 状态 → 创建时间；`manual`：手动拖拽顺序，未手动排过的排在已排的后面）；早 / 晚提醒可用 `days`（1=周一 … 7=周日，默认 `[1,2,3,4,5]`，可设为每天或任意几天）设置重复星期；每项可单独开关 |
| `todo_weekly_report` | 查看或生成周报：`week` 支持 `this`（本周）、`last`（上周）或任意日期 `YYYY-MM-DD`（取所在周）；该周已有周报内容时直接返回已保存内容、不重新生成；该周还没有周报且 `generate=true`（默认）时由当前默认模型基于本周待办、完成度、每日总结与留痕撰写周报正文并保存（无可用模型或调用失败时回退规则周报，返回值带 `source` / `model` / `warning`）；`regenerate=true` 才强制重新生成并覆盖已有内容；`generate=false` 仅返回已保存内容（未生成过返回空字符串，不调用模型、不写库） |
| `todo_restore` | 从回收站恢复被删除的事项（`id` 或 `title`，保留 30 天） |
| `todo_carry_over` | 把逾期未完成事项顺延到目标日期（默认今天；可用 `ids` 只顺延指定事项），保留原进度并记录「顺延自」原日期 |
| `todo_reorder` | 手动排序某一天的事项：`ids` 需列出该日全部事项 id 的期望顺序（置顶事项仍自动在前）；重排后排序方式自动切到 `manual`，之后按手动顺序显示（切回 `auto` 可恢复自动排序，已保存的手动顺序仍保留）；`todo_add` / `todo_update` 也支持 `pinned` 布尔值来置顶 / 取消置顶 |

## 侧边栏页面「工作日待办」

- 按天查看：顶部日期导航 + 本周七天条（圆点表示当天有事项 / 全部完成），可快速切换日期或回到今天；点击顶部日期按钮可打开**月历**，切换月份查看任意一天的事项简介（状态、进度）并跳转到该日；
- 统计卡片：事项总数、已完成、进行中、平均完成度；
- **每日工作总结**：统计下方的多行输入框可随时填写 / 修改当天的工作总结，点「保存总结」写入 `summaries[date]`；「生成初稿」调用宿主 `llm` 服务，用当前默认模型（`agentDefaultModel.currentSelection()`）把当天事项、完成进度、留痕与备注生成一段可编辑的总结初稿（`lib/summary.js`：`generateSummaryDraft` / `buildSummaryPrompt` / `cleanSummaryDraft`；90 秒超时；没有可用模型或调用失败、返回为空时自动回退到 `lib/journal.js` 的规则草稿并在界面提示）；切换日期时自动回填对应日期的已保存总结；
- **当日留痕**：按时间顺序列出所选日期发生的每一条进度变化 / 状态变化 / 进展说明（格式如 `10:30  接口联调  进行中 40% → 60%  联调通过`），带来源事项标题与进度前后变化；留痕按事件发生时间归属到本地日期，事项被顺延到别的日期后原日期的留痕仍保留；
- 当日备注：可自由编辑，失焦自动保存；
- 筛选与搜索：状态筛选（全部 / 待办 / 进行中 / 已完成）+ 搜索框（可跨所有日期检索标题、标签、分支、链接）+ **项目筛选条**（当天或搜索结果里有多个项目时显示：全部 / 各项目 / 未分类，每个 chip 带数量，与状态筛选和搜索叠加联动；切换日期或新建事项后回到「全部」）；
- 待办排序：工具栏的排序下拉框可在「优先级 + 计划时间」（默认）与「手动排序」间切换，保存到 `settings.sortMode`。自动排序规则：置顶事项最前 → 优先级高→中→低 → 同优先级按计划完成时间 / 预计修复时间（`fixDue`，`YYYY-MM-DD`）早→晚、未填日期排最后 → 状态（进行中→待办→已完成）→ 创建时间；修改优先级或日期后立即重新排序，宿主注入的今日待办、提醒快照与逾期列表也使用同一排序。切到手动排序时，没有手动序号的卡片沿用自动排序的先后；拖拽卡片或调用 `todo_reorder` 后按手动序号排列；切回自动排序不丢弃已保存的手动序号；
- 事项卡片：点击圆形勾选标记完成（再次点击重新打开并恢复此前进度）、拖动滑块或键盘调整完成度、展开进度记录、编辑、两步确认删除（移入回收站）；图钉按钮可置顶 / 取消置顶（置顶卡片带高亮边框与「置顶」徽标），手动排序模式下卡片左侧手柄可拖拽调整未置顶事项之间的顺序（键盘聚焦后也可按 ↑ / ↓ 移动）；
- 新建 / 编辑表单：标题、项目、状态、完成度、优先级、分支、详情、标签、链接（每行 `标签|URL`）——「项目」紧跟在标题之后，排在状态 / 完成度 / 优先级等其它字段之前，是带下拉箭头的组合框（`ProjectPicker`，选项来自 `TodoPanel` 汇总的 `allItems` 去重项目列表，第一项「未分类」清空项目，也允许直接输入新项目名，支持 ↑↓ 选择、Enter 确认、Esc 收起）；表单顶部的「普通待办 / Bug」切换在 Bug 模式下显示「项目」（可选，排在标题之后的第一项，保存到 `project` 字段，新建时默认沿用最近事项的项目）、「Bug 简要情况」「Bug 链接」（Bug 即带 `bug` 标签的普通待办，标题为简要情况，`links` 中一条 `Bug 链接` 的链接，不新增数据字段；编辑已有 Bug 时保留其它字段与非 Bug 链接，取消 Bug 模式会移除 `bug` 标签）；Bug 模式下还可选填「修复策略」（`fixStrategy`：提前记录的修复思路与步骤，一行一步，如「1. 先调研 / 2. 在 unknown 落地代码 / 3. 再分别改对应提示词」；表单里是一个多行文本框，可随时整体改写；`fixStrategySteps` 会去掉行首编号与项目符号，也支持单行编号文本「1. … 2. … 3. …」自动拆成步骤；卡片按编号列表展示；`todo_update` 的 `fixStrategy` 整体覆盖、传空串清空，修改策略不会产生留痕）与「预计修复时间」（`fixDue`，只填日期 `YYYY-MM-DD`，未修复且早于今天时卡片红色标注「已逾期」，完成后显示「已修复 {时间}」）；普通待办同样可填「计划完成时间」（存 `fixDue`）。日期字段统一使用 `DatePicker`（`forms.js`）：点击日期框任意位置弹出 `position:fixed` 的日期面板，含「今天 / 明天 / 下周一」快捷项、可翻月的月历与手动输入（校验 `YYYY-MM-DD`），点外部 / Esc / 滚动关闭；`todo_add` / `todo_update` 支持 `fixDue` 与修复策略（`fixStrategy`）参数，`todo_query` 关键词可搜索策略步骤文本与 `fixDue`，周报概览会汇总本周 Bug 数与平均修复时长；卡片上带 `bug` 标签的事项显示红色 Bug 徽标并隐藏重复的 `#bug` 标签；助手对 `todo_add` 同样按「标题 + links（label `Bug 链接`）+ tags `["bug"]`」记录，例如“记个 bug：订单导出报错 500，链接 https://…”；旧版本的数据若带修复过程节点 `fixNodes`，加载时自动把节点文本转为修复策略步骤（并移除旧字段）；
- 「此前还有 N 项未完成」区块默认展开，列出更早日期遗留的未完成事项（原日期、状态、进度都可直接查看与修改），并可一键「顺延到 {日期}」把全部遗留事项并入目标日期；被顺延的事项卡片会显示「顺延自 {原日期}」；
- 删除后右下角提示条带「撤销」按钮，点击即可恢复；右上角「回收站」按钮可查看回收站（含删除时间），支持恢复、彻底删除、清空回收站；回收站条目保留 30 天后自动清理；
- 默认助手每一轮都会收到今日待办摘要（含 id、状态、完成度、项目、分支、顺延来源）和逾期未完成提示，因此用户汇报进展时会按 id 更新已有事项而不是重复新增；可在设置弹窗里关闭「自动注入今日待办」（或 `todo_reminder_settings({ autoInject: false })`），关闭后不再自动注入，助手需要时用 `todo_query` / `todo_day` 按需查询；
- 页面每 4 秒与宿主同步一次，助手在对话里刚记录的事项会自动出现在页面上。
- 页面右上角：
  - **设置（齿轮）图标**：提醒与周报设置弹窗 —— 早上提醒（当天待办）时间、开关与重复星期（7 个日钮 + 工作日 / 每天快捷，至少选一天）、下班提醒（填写进展）时间、开关与重复星期、每周周报的星期与时间、自动注入今日待办开关、待办排序方式（自动 / 手动）、桌面通知权限状态；下方提示补发规则。保存后从下一次到点开始生效；
  - **「周报」按钮**：工作周报弹窗 —— 可切换任意一周（上周 / 本周 / 前后翻周 / 回到本周），并列出所有已保存快照的周；Markdown 正文（本周概览、按项目统计、已完成 / 进行中 / 待办进展、每日记录、**每日工作总结**、**当日留痕**、下周关注），支持「编辑」「复制 Markdown」「下载 .md」「生成并保存 / 重新生成」（没有快照的周默认空白、显示「尚未生成周报」，也可以直接点「编辑」手动编写并保存为第一份快照；已保存的周报可点「编辑」在弹窗内直接修改 Markdown 正文并保存，保存后标注「已手动编辑于 …」，保留生成来源与模型信息，重新生成会覆盖手动修改；由当前默认模型撰写周报正文，生成中按钮显示「生成中…」；无可用模型或调用失败时回退规则周报并在弹窗里提示原因）；有快照的周显示保存后的版本（模型生成的快照在正文下方标注「由模型 xxx 生成」）；每日总结按日期列出（未填写的日子标注「未填写」），留痕按事件实际发生日期归入本周（跨周顺延的事项仍保留在原日期）。

## 提醒与周报

- 默认设置（首次安装时自动启用并保存到数据文件）：早上提醒 **09:00**（周一至周五）、下班提醒 **18:00**（周一至周五）、每周周报 **周五 17:00**；
- 宿主插件加载后立即检查一次，之后每 **15 秒**检查一次。到达设定时间且当天尚未提醒过，就生成一条待确认提醒：
  - 早上提醒：弹窗「早上好，今天的待办」，列出当天全部待办（状态、完成度、项目 / 分支），可直接拖动滑块更新进度、填写进展说明、一键完成或「查看今日待办」；
  - 下班提醒：弹窗「下班前，记录一下今天的进展」，做同样的事，提醒填写每个事项的完成度；每个未完成事项还带一个「顺延」按钮，点击后只把该事项顺延到次日（若这是此前错过、现在补发的提醒，则顺延到今天），其余事项保持原日期不变；弹窗底部还有「今日工作总结」输入框（带出已保存内容），可点「生成初稿」由当前模型生成初稿（无可用模型时回退规则草稿）后修改、「保存总结」立即保存；点关闭 / 今天不再提醒 / 顺延 / 去今日待办前会先保存未保存的总结文本；提醒记录（`reminders.pending[]`）里附带创建时的 `summary` 快照；
  - 此前未完成：早 / 晚提醒弹窗在当天清单下方额外展示「此前未完成（N）」区块——日期早于提醒当天且状态不是 `done` 的事项，按日期倒序排列并显示原日期；每条都可直接拖动滑块更新进度 / 填写说明 / 一键完成，或点「顺延」把它并入当天待办清单（`carryOver` 目标为提醒日期，若提醒是更早遗留的则取今天，不会顺延到过去）；提醒记录里的 `overdue` 字段保存这些事项的快照，桌面通知正文附带「此前还有 N 项未完成」；
  - 稍后再提醒：提醒弹窗底部可选择 10 / 30 / 60 分钟后再次提醒，或自定义 1–1440 分钟；点击后弹窗关闭，到时间再次弹出（不会重复生成同一时段的提醒，DSH 关闭期间到点也会在下次启动后弹出）；「今天不再提醒」只静默当前这一类提醒，直到当天 0 点，次日自动失效；
  - 重复星期：早上 / 下班提醒各自有 `days`（1=周一 … 7=周日），只在选中的星期触发；当天不在重复日内时跳过，也不会在非重复日补发错过的提醒；周报仍为单一星期 `weekday`；
  - 每周周报：到达设定星期与时间时，如果那一周还没有周报内容，就自动生成当周（周一至周日）的周报并保存；如果已有周报内容（模型、规则或手动编辑），则保留已有内容、不会重新生成（只有手动点「重新生成」才会覆盖），同时弹出提醒。提醒弹窗里可直接查看周报正文，并点「编辑」修改后「保存修改」、点「生成并保存 / 重新生成」由当前默认模型重新撰写（无可用模型或调用失败时回退规则周报，提醒弹窗里标注「由模型 xxx 生成」或回退原因）；也可点「查看周报」打开完整周报弹窗；
- **补发**：如果到点时 DSH 处于关闭状态，下次启动 DSH 后的第一次检查会补发。早 / 晚提醒只在当天补发（例如设 09:00、09:30 启动 DSH，会收到 09:00 的早提醒并标记为「补发」；第二天不会补发昨天的早提醒）；每周周报在下次启动时会补发最近一次错过的周报（即使已跨周；若那一周已有周报内容则只提醒、不重新生成）。首次安装 / 修改设置后，修改前已经过去的时间点不会追溯触发，之后的到点时间生效；
- 每条提醒每天（周报每周）只触发一次；最新一条同类提醒未确认时，不会重复堆积；确认（「知道了」/ 关闭）后即标记为已读；
- 若系统 / 应用已授予桌面通知权限，提醒弹出时还会发送一条系统桌面通知（尽力而为）；否则仅在插件页面内弹窗提示；
- 提醒弹窗独立于待办页面：客户端在全局浮层槽位 `shell.overlay` 注册了 `ReminderHost`，页面可见时每 **5 秒**轮询一次状态（窗口重新获得焦点时立即刷新），因此无论用户停留在对话还是其他页面，到点或启动补发的提醒都会弹出；点「查看今日待办」会切到待办页并确认提醒，周报提醒里的查看会切到待办页并打开对应周报；
- 提醒状态与已确认记录保存在数据文件的 `reminders` 字段中，周报保存在 `reports` 中，重启 DSH 后不会重复提醒已确认 / 已触发过的提醒。

## 数据存储

- 位置：`$DSH_HOME/storages/workday-todos/data.json`（未设置 `DSH_HOME` 时为 `~/.dsh/storages/workday-todos/data.json`）；
- 纯本地 JSON 文件，写入采用「临时文件 + 原子重命名」，不依赖数据库、不上传网络；
- 数据结构：`{ version: 1, items: [...], trash: [{ item, deletedAt }], notes: { "YYYY-MM-DD": "备注" }, summaries: { "YYYY-MM-DD": "工作总结" }, settings: { morning: { enabled, time, days }, evening: { enabled, time, days }, weekly: { enabled, weekday, time }, autoInject, sortMode }, reminders: { armedAt, fired, pending, silenced }, reports: { "YYYY-MM-DD(周一)": { weekStart, weekEnd, content, stats, trigger, generatedAt, source, model, edited?, editedAt?, ... } } }`；`sortMode` 为 `auto`（默认）或 `manual`，旧数据缺少时补为 `auto`；每个事项包含 `id, date, title, detail, fixStrategy, fixDue, status, progress, priority, project, branch, workspace, links, tags, createdAt, updatedAt, completedAt, history`，被顺延过的事项还带 `carriedFrom`（最早的原日期），置顶 / 手动排序过的事项带 `pinned`（布尔值）与 `order`（当日序号）；Bug 事项的 `fixStrategy` 为一行一步的修复策略文本（旧字段 `fixNodes` 加载时自动迁移为步骤并删除）；回收站条目保留 30 天；手动编辑过的周报带 `edited: true` 与 `editedAt`（ISO 时间），重新生成会清除这两个标记。旧数据缺少 `days` 时自动补为周一至周五、缺少 `summaries` 时补为空对象，`silenced` 记录各提醒类型当天静默的日期。

## 实现说明

- 宿主端（`index.js`）：注册十个工具与两条同源 JSON 路由（`GET /workday-todos/api/state`、`POST /workday-todos/api/op`，写操作校验同源），并通过 `ctx.systemPrompt.section()` 注册动态上下文 `workday-todos:today`；数据层在 `lib/store.js`，文本渲染在 `lib/format.js`，周报生成在 `lib/report.js`，每日留痕与规则总结草稿在 `lib/journal.js`，模型总结初稿与模型周报在 `lib/summary.js`（通过宿主 `llm` 服务流式生成，默认用 `agentDefaultModel` 的当前模型）；提醒检查使用宿主环境的 15 秒定时器，并在每次检查前 `refresh()` 读取磁盘上其他实例（工具 / 页面路由）的最新写入；到点的周报只有在那一周还没有周报内容时才先生成模型版（失败回退规则版）再交给 `store.tickReminders(now, { preparedReports })` 写入快照，已有内容则跳过生成并保留原快照；模型周报超时 120 秒、最多 2000 tokens；
- 客户端：源码位于 `src/client/`（ES Modules，按入口 / API / i18n / 图标 / 样式 / 工具函数 / components 拆分），由 `scripts/build-client.mjs` 使用 esbuild 打包成 DSH 模块加载器所需的单文件 `client.js`（`react` 保持 external，由宿主提供）。通过 `slots` 向 `main` 注册页面、向 `sidebar.panellist` 注册入口、向 `shell.overlay` 注册全局提醒浮层 (`workday-todos.reminders`)，使用宿主 `locale` 服务提供中 / 英文字典，主题色全部取自 DSH 的 CSS 变量（自动适配浅色 / 深色主题）；
- 工程质量：`npm run lint`（ESLint 扁平配置，按宿主 / 客户端 / 测试划分 globals）、`npm run build`、`npm test`（`node:test`，71 个用例，含 Bug 记录辅助函数、修复策略步骤拆分 / 整体更新 / 旧数据迁移与预计修复时间校验、日期选择辅助函数、提醒遗留事项、每日留痕 / 周报接入、模型总结草稿与模型周报（提示词、清洗、流式输出、回退、空周跳过、定时提醒使用预生成周报）、自动 / 手动排序、存储流程）与一键 `npm run check`；运行时零第三方依赖（宿主端只用 Node.js 内置模块，客户端只用宿主提供的 `react`），esbuild 与 eslint 仅为 devDependencies。

## English summary

Workday todos records one-sentence progress reports as structured todo items (date, title, status, 0–100 % progress, priority, project, git branch, tags, document/PR links, and a progress history). A bug is simply a normal todo with the `bug` tag: the relation 「普通待办 / Bug」 switch in the add / edit form collapses the form to a bug summary (title), a bug link (stored in `links` as label `Bug link`) and an optional project, plus an optional fix strategy (`fixStrategy`: a pre-written, editable high-level plan, one step per line — e.g. 1. investigate, 2. land the code in unknown, 3. update the matching prompts separately — rendered as a numbered list; `fixStrategySteps` strips list markers and also splits inline numbering; the edit form is a plain multi-line text area, `todo_update` replaces the whole plan or clears it with an empty string, and editing it adds no day-trace entry; legacy `fixNodes` repair logs are migrated into steps on load and the old field is dropped) and expected fix date (`fixDue`, date only; flagged overdue in red until done); plain todos may also set a planned date (`fixDue`). The card shows a red Bug badge, and the `todo_add` / `todo_update` tools accept the same fields. It exposes ten agent tools (`todo_add`, `todo_update`, `todo_query`, `todo_day`, `todo_day_summary`, `todo_reminder_settings`, `todo_weekly_report`, `todo_restore`, `todo_carry_over`, `todo_reorder`), a sidebar page with day navigation, stats, quick progress editing, history, search, project filter chips (All / each project / Uncategorized with counts, combined with status and search), pinning, automatic sorting by priority (high → medium → low) then planned completion date (`fixDue`, earliest first, unset last), then status and creation time, and manual drag / keyboard ordering in `manual` sort mode (the toolbar's sort selector switches between the two; `settings.sortMode` is `auto` by default, and `todo_reorder` switches it to `manual`), a month calendar view, a reminder / weekly-report settings dialog, a weekly report dialog with browsing of past weeks (a week that has never been generated is blank by default; the report body is written by the current default model from the week's todos, progress, daily summaries and traces only when no report content exists yet, falling back to the rule-based report when no model is available or the call fails; a report that already has content is never regenerated by the scheduled reminder, and the body can be edited in place in either the weekly report dialog or the weekly reminder dialog, with an explicit regenerate button to overwrite it), a 30-day recycle bin with undo, one-click carry-over of overdue unfinished items (marked with the original date), and it injects today's todos (with ids) into the assistant's system prompt on every turn (toggle it off with the `autoInject` setting; the assistant then queries on demand with `todo_query` / `todo_day`). Reminders: morning (09:00) and evening (18:00) prompts on repeat weekdays (default Monday–Friday, configurable per prompt), snooze 10/30/60 minutes or a custom 1–1440 minutes, and "silence today" for the current reminder kind only; a weekly report every Friday 17:00 by default — generated by the current default model (rule-based fallback) only when that week has no report content yet, kept untouched otherwise (the reminder dialog also allows editing and regenerating it), all times configurable and toggleable. Reminders due while DSH was closed are caught up on the next start (same-day for daily prompts, most recent missed occurrence for the weekly report). Everything is stored locally in `$DSH_HOME/storages/workday-todos/data.json`. The client is written as ES modules under `src/client/` and bundled to `client.js` by esbuild; `npm run check` runs ESLint, the build and 71 `node:test` unit tests. Daily journal: every progress / status history entry is a timestamped event attributed to the local calendar date on which it was logged, and the panel shows that day's trace timeline (kept even after an item is carried into another day). A daily work summary can be written in the panel or the evening reminder dialog, or drafted by the current model from the day's todos, progress, traces and notes (falling back to the rule-based draft when no model is available) and saved through the `todo_day_summary` tool (`setSummary` operation); it is stored in `summaries` and the weekly report includes each day's saved summary and trace.
