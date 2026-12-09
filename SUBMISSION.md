# 上架清单（Work supervisor）

当前状态：**可发布**。代码、依赖、元数据、图标、双语 locale、打包内容均已就绪并在本机验证通过。
剩下的是只有账号持有者能做的事：npm 发布 + GitHub 仓库 + 目录 PR。

## 0. 已完成的发布前检查

| 项 | 结果 |
|---|---|
| 包名可用性 | `dsh-work-supervisor` 在 npm 上 404，可用 |
| 依赖声明 | `@deepseek-ai/schemastery@^3.19.0` 写在 `dependencies`，随包安装；不再有安装路径反查 |
| 引擎约束 | `engines.dsh: ">=0.2.2-rc.5"`，已用 semver 验证 rc.4 拒绝、rc.5 及以上接受 |
| 打包内容 | `npm pack` 共 9 个文件、17.6 kB：index.js / client.js / cordis.patch.yml / locale×2 / icon.svg / README / LICENSE / package.json；不含 test、node_modules |
| 干净安装 | 打包后在临时消费端 `npm install <tgz>`，依赖自动落地，`Config` 正常构建、6 个 volatile 字段齐全 |
| 运行验证 | 本机 desktop profile 已激活；设置页注册、schema 服务、一次真实的 1 分钟提醒均已跑通 |
| 测试 | `npm test`（7 个行为场景）全绿 |
| 权限面 | 无 shell / fs / network / 额外模型调用；只读会话状态并投递普通用户消息 |

## 1. 发布到 npm

```sh
cd dsh-plugins/work-supervisor
npm login                     # 用你自己的账号
npm publish                   # version 已是 1.1.0，publishConfig.access=public
```

发布后自检：

```sh
npm view dsh-work-supervisor version
```

## 2. 建 GitHub 仓库

把 `dsh-plugins/work-supervisor/` 作为仓库根目录推送（不要把 `node_modules`、`package-lock.json` 提交进去，或用 `.gitignore` 排除）。建议：

- 仓库名：`dsh-work-supervisor`
- topics：`dsh-plugin`、`deepseek-harness`
- 可选：`LICENSE` 里的版权人改成你自己的名字（默认是 `dsh-work-supervisor contributors`）

```gitignore
node_modules/
package-lock.json
pnpm-lock.yaml
*.tgz
```

## 3. 提交目录（awesome-dsh-plugin）

市场与站点都从这个精选列表收录，**仓库本身不接受插件条目**：

1. Fork `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin`
2. 在列表里按现有格式追加一条（字段参考目录站：name / owner / url / category / description.en / description.zh / npm / install）
3. 提 PR，通常一天内生效

条目草稿：

```yaml
- name: dsh-work-supervisor
  owner: <你的 GitHub 用户名>
  url: https://github.com/<你>/dsh-work-supervisor
  category: [workflow]
  npm: dsh-work-supervisor
  install: dsh plugin --profile web add dsh-work-supervisor
  description:
    en: >-
      Idle-aware supervisor for the lead agent: after a full quiet interval it reminds a session
      that still has unfinished todos, an active goal, or a turn that ended in failure, and stays
      silent when there is nothing to push. Reminders quote the live work state; tool calls refill
      the budget, and no-plan reminders mute themselves until you write again. No shell, filesystem,
      network, or extra model calls.
    zh: >-
      给主智能体配一个会看状态的监工：空闲满一个间隔、且仍有未完成待办、进行中目标或失败回合时，
      补一条带工作内容的提醒推它继续；没事可做就保持安静。提醒后出现工具调用即回补额度，
      纯“无计划”提醒用完后静默到你再次发消息。不读写文件、不执行命令、不联网、不额外调用模型。
```

## 4. 上架后验证

1. 在干净环境执行 `dsh plugin --profile web add dsh-work-supervisor`；
2. 重新打开页面 → **设置 → 工作监工** 存在，控件可编辑并保存；
3. 间隔临时改成 1 分钟、留一条未完成待办，等一条提醒到达后改回默认；
4. 确认插件页显示自己的图标与标题（英文 / 中文各看一次）。

## 5. 版本策略

- 行为或默认值变化 → minor（当前 1.1.0）
- 仅修复 → patch
- 新增配置字段属于向后兼容，minor 即可；删除/重命名字段需 major 并在 README 写迁移。
