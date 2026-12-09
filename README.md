# 工作监工（Work supervisor）

给主智能体配一个**会看状态的监工**：按固定间隔检查，只有「空闲满一个间隔 + 确实还有事没做完」时才补一条提醒，推它继续；没事可做时不说话，连续几次提醒没有产生实际工作就自动安静。

- 设置入口：**设置 → 工作监工**
- 安装：`dsh plugin --profile web add dsh-work-supervisor`
- 权限：不读写文件、不执行命令、不联网、不调用额外模型；只在宿主进程内读会话状态，并投递一条普通用户消息。

## 它和「定时任务」有什么不同

| | 定时任务 / cron | 本插件 |
|---|---|---|
| 触发依据 | 只看时间 | 时间 + 智能体是否空闲 + 会话里是否真有未完成工作 |
| 智能体正在跑时 | 照发，可能打断或排队 | 跳过，不打断 |
| 消息内容 | 固定文本 | 自动带上当前目标、未完成待办、上一轮是否失败 |
| 无效提醒 | 会一直重复 | 有额度与冷却，纯“无计划”提醒用完后静默到人再开口 |

## 触发规则

每到一个间隔，对每个**顶层会话**（subagent 除外）依次判断：

| 条件 | 行为 |
|---|---|
| 已关闭 | 跳过 |
| 智能体 `running` | 跳过（不打扰正在工作的回合） |
| 收件箱已有排队消息 | 跳过（已有输入在等） |
| 冷却期内 | 跳过 |
| 距上次提醒不足一个间隔 | 跳过 |
| **距上一次活动（工具调用 / 回合结束 / 人类消息）不足一个间隔** | 跳过（刚干完活不立刻插话） |
| 没有未完成待办、没有进行中目标、上一轮也没失败 | 视为无事可做，清零并跳过 |
| 以上都过 | 投递一条提醒，占用一次额度 |

“未完成工作”的判定：

- **待办**：`todos` 投影里状态不是 `completed` 的条目。投影会在新一轮开始时清空，所以监工记住最近一次非空的完整清单，跨轮沿用。
- **目标**：`goal.phase === 'active'` 且没有被自动续跑（`activation` 为 `armed` 时目标轮驱动已在推进，不重复驱动）。
- **失败回合**：`turn/end` 的原因为 `error` 或 `max-tokens` 时，30 分钟内视为“工作可能中断”，提醒一次后即消费掉。
- **没有计划也提醒**：默认开启，给没维护待办习惯的任务兜底。

## 防空转

- 提醒后只要出现**任意一次工具调用**，额度立即重置。
- 连续 `提醒上限` 次提醒都没有工具调用 → 进入 `冷却时长` 的安静期。
- 如果这些提醒都只是“无计划也提醒”驱动的（没有具体待办/目标/失败可指），冷却后**不再自动复活**，直到你再次发消息。
- 你本人发来消息时，计数清零、解除静默，并重新起算一个间隔。

## 配置项（全部热更新，保存即生效）

| 字段 | 默认 | 范围 | 说明 |
|---|---|---|---|
| 启用定时监督 | 开 | — | 关闭后不检查，配置保留 |
| 检查间隔（分钟） | 10 | 1–240 | 每轮检查后按当前值重排；修改立即生效 |
| 监督任务内容 | 见下 | 非空 | 提醒中“监督任务”一段，可按任务改写 |
| 连续无进展的提醒上限 | 2 | 1–10 | 达到后进入冷却 |
| 冷却时长（分钟） | 30 | 5–240 | 冷却期内不提醒 |
| 没有待办或目标时也提醒 | 开 | — | 关闭后只提醒有未完成待办、进行中目标或失败回合的会话 |

默认监督任务内容：

> 继续推进当前任务：核对目标与待办清单，挑出最有价值的下一步立即执行；若已全部完成，请给出可验证的完成结论并停止新增工作。

## 提醒长什么样

以普通用户回合写入会话（来源标记为定时触发），包含：触发时间、会话标题、空闲时长、当前目标、未完成待办（最多 12 条，标注“进行中/待开始”）、失败回合提示、监督任务内容，以及“先核对进度再开工、不要重复已完成工作”的要求；连续第 2 次起会注明“仍未观察到新的工具调用，若无剩余工作请直接说明结论”。任务内容含中文时用中文模板，否则用英文模板。

## 安装与卸载

从 npm（已发布时）：

```sh
dsh plugin --profile web add dsh-work-supervisor
```

从本地压缩包（跨机器分发的推荐方式）：

```sh
dsh plugin --profile web add "D:\path\to\dsh-work-supervisor-1.1.0.tgz"
```

桌面端也可以不碰命令行：**插件 → 添加插件**，把 `.tgz` 的**绝对路径**粘贴进去点安装。安装时依赖 `@deepseek-ai/schemastery` 会从 npm 拉取，因此需要网络。

**离线机器**：用打包好的离线目录（含 `node_modules`），解压后安装**目录的绝对路径**（本地目录安装是链接，不会自动装依赖，所以目录里要带着 `node_modules`）：

```sh
dsh plugin --profile web add "D:\dsh-work-supervisor"
```

这种方式装的是**链接**：目录不能删除或移动，否则插件失效；能联网的机器优先用 `.tgz`。

在 **插件** 页面停用或移除即可卸载；插件不写文件，运行时状态只存在内存里，移除后仅剩配置层的一条记录。

安装后自检：**设置 → 工作监工** 存在且控件可编辑；把间隔临时改成 1 分钟、留一条未完成待办，等一条提醒到达后改回默认。

## 限制

- 只监管**顶层会话**；子智能体由父级编排，不会被提醒。
- 提醒是真实回合，会消耗 token；间隔设得很短（<2 分钟）时尤其明显，设置页会给出提示。
- 不打断正在运行的回合，因此长回合期间不会提醒。
- `todos` / `goal` / `sessionProjections` 任一缺失时降级为“只看失败回合 + 无计划也提醒”，不会报错。
- 配置表单依赖 `@deepseek-ai/schemastery`，按市场惯例声明为 **peerDependency**（由宿主 profile 提供）；仓库开发时用 `devDependencies` 在本地装一份。

## English summary

An idle-aware supervisor for the lead agent. Every interval it inspects top-level sessions; when the agent has been idle for a full interval and still has unfinished todos, an active goal, or a turn that ended in failure, it delivers one reminder as a user turn (source `schedule`). Running agents, sessions with queued input, and sessions with nothing to push are left alone. Any tool call after a reminder refills the budget; a budget spent without work starts a cool-down, and no-plan reminders then stay silent until the human writes again. Settings → Work supervisor edits the interval (1–240 min, default 10), the task text, the budget (default 2), the cool-down (default 30 min), and whether sessions without a plan are reminded. Capabilities: no filesystem, shell, network, or extra model calls.

## License

MIT
