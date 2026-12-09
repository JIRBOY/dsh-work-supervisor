/**
 * Work supervisor — browser half.
 *
 * Registers one Settings page ("Work supervisor") that edits this plugin's live
 * Host configuration through the shared configuration-form mirror: the check
 * interval, the task text the reminder carries, the reminder budget, the
 * cool-down, and whether a session without a plan is nudged at all.
 */
window.__ModuleLoader__.load({
  id: 'dsh-work-supervisor',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'settings.workSupervisor'
    const ENTRY_ID = 'work-supervisor'

    /** Mirror of the Host defaults; only used before the first Host answer. */
    const DEFAULTS = Object.freeze({
      intervalMinutes: 10,
      taskContent: '继续推进当前任务：核对目标与待办清单，挑出最有价值的下一步立即执行；若已全部完成，请给出可验证的完成结论并停止新增工作。',
      maxIdleNudges: 2,
      cooldownMinutes: 30,
      nudgeWithoutPlan: true,
    })

    const EN = {
      title: 'Work supervisor',
      navLabel: 'Work supervisor',
      intro: 'Checks the lead agent on a fixed interval. Once it has been idle for a full interval with unfinished work, the supervisor sends one reminder to keep going. It never wakes an agent that is already working, and it stops after a few reminders that produce no work.',
      summary: 'Now: checks every {interval} min; up to {budget} reminder(s) without work, then quiet for {cooldown} min.',
      summaryWithPlan: 'Sessions without a plan are reminded too.',
      summaryOnlyPlan: 'Only sessions with unfinished todos or an active goal are reminded.',
      intervalTight: 'Intervals under 2 minutes can produce reminder turns faster than you can read them.',
      enabled: 'Enable the work supervisor',
      enabledHint: 'Turn the checks off without deleting the interval or the task text.',
      interval: 'Check interval (minutes)',
      intervalHint: '1 to 240. The next check is scheduled right after each check, and a change applies immediately; a reminder only comes once the agent has been idle for one full interval.',
      taskContent: 'Supervision task content',
      taskContentHint: 'What the agent is asked to do when it is reminded. Every reminder also lists the active goal, the unfinished todos, and any interrupted turn, so this text is the guidance, not the whole message.',
      budget: 'Reminders before a cool-down',
      budgetHint: 'Consecutive reminders that produce no tool call. After this many, the supervisor goes quiet for the cool-down.',
      cooldown: 'Cool-down (minutes)',
      cooldownHint: 'How long the supervisor stays quiet after the reminder budget runs out.',
      withoutPlan: 'Remind even without a todo list or goal',
      withoutPlanHint: 'On by default. A session with no unfinished todo and no active goal still gets up to the reminder budget; reminders without work then stay silent until you write again. Turn it off to remind only sessions that list unfinished todos, hold an active goal, or ended a turn in failure.',
      behaviour: 'A reminder is delivered only while the agent has been idle for a full interval. Any tool call afterwards refills the reminder budget; when the budget was spent on no-plan reminders only, the supervisor stays silent until you write again.',
      save: 'Save',
      restore: 'Restore defaults',
      saved: 'Saved.',
      restored: 'Defaults restored.',
      nothing: 'Nothing to save.',
      rejected: 'The Host refused these values. Check the ranges and try again.',
      failed: 'Could not save: ',
      readOnly: 'This profile only reads configuration; the controls are disabled.',
      unavailable: 'The Host does not expose this configuration form yet. Enable the plugin row and reopen Settings.',
      invalidInterval: 'Use a whole number from 1 to 240.',
      invalidBudget: 'Use a whole number from 1 to 10.',
      invalidCooldown: 'Use a whole number from 5 to 240.',
      emptyTask: 'The supervision task content must not be empty.',
      openTodos: 'unfinished todos',
      activeGoal: 'active goal',
    }

    const ZH = {
      title: '工作监工',
      navLabel: '工作监工',
      intro: '按固定间隔检查主智能体：空闲满一个间隔、且仍有未完成工作时，发送一条提醒推动它继续。正在工作的智能体不会被唤醒；连续几次提醒都没有带来实际工作时，监工会自动安静。',
      summary: '当前：每 {interval} 分钟检查一次；连续 {budget} 次无进展后静默 {cooldown} 分钟。',
      summaryWithPlan: '没有待办或目标的会话也会收到提醒。',
      summaryOnlyPlan: '只提醒存在未完成待办或进行中目标的会话。',
      intervalTight: '间隔低于 2 分钟时，提醒回合可能比你读完还快。',
      enabled: '启用定时监督',
      enabledHint: '关闭检查，但保留间隔与任务内容。',
      interval: '检查间隔（分钟）',
      intervalHint: '取值 1～240。每完成一次检查后立即重排下一次，修改会马上生效；只有智能体空闲满一个间隔才会发出提醒。',
      taskContent: '监督任务内容',
      taskContentHint: '被提醒时要求智能体做什么。每条提醒还会附上当前目标、未完成待办，以及中断的回合，因此这里写方向即可，不必重复整段提示。',
      budget: '连续无进展的提醒上限',
      budgetHint: '连续多少次提醒都没有产生工具调用时停止。达到上限后进入冷却期。',
      cooldown: '冷却时长（分钟）',
      cooldownHint: '提醒额度用完后，监工保持安静的时长。',
      withoutPlan: '没有待办或目标时也提醒',
      withoutPlanHint: '默认开启。既没有未完成待办、也没有进行中目标的会话，仍会收到最多「提醒上限」次提醒；这些提醒若没有带来实际工作，监工会保持安静直到你再次发消息。关闭后只提醒有未完成待办、进行中目标，或上一轮以失败结束的会话。',
      behaviour: '只有智能体空闲满一个间隔时才会发出提醒。之后只要出现工具调用，提醒额度立即重置；仅靠“无计划也提醒”获得的额度用完后，监工会保持安静直到你再次发消息。',
      save: '保存',
      restore: '恢复默认',
      saved: '已保存。',
      restored: '已恢复默认值。',
      nothing: '没有需要保存的改动。',
      rejected: 'Host 拒绝了这些取值，请检查范围后重试。',
      failed: '保存失败：',
      readOnly: '当前配置为只读，控件已禁用。',
      unavailable: 'Host 尚未提供该配置表单。请确认插件行已启用，然后重新打开设置。',
      invalidInterval: '请输入 1～240 的整数。',
      invalidBudget: '请输入 1～10 的整数。',
      invalidCooldown: '请输入 5～240 的整数。',
      emptyTask: '监督任务内容不能为空。',
      openTodos: '个未完成待办',
      activeGoal: '进行中目标',
    }

    const UNAVAILABLE = Object.freeze({ status: 'unavailable', value: undefined, revision: undefined, writable: false })
    const FALLBACK = Object.freeze({ en: EN, zh: ZH })

    /** Static stand-in used when the Host serves no configuration form. */
    function useStaticSnapshot(selector) {
      return selector(UNAVAILABLE)
    }

    /**
     * Whole-number parse for a numeric form field.
     * @param {string} text - field text.
     * @returns {number|null} the integer, or null.
     */
    function parseWhole(text) {
      const trimmed = String(text ?? '').trim()
      if (trimmed === '' || !/^-?\d+$/.test(trimmed)) return null
      const value = Number(trimmed)
      return Number.isSafeInteger(value) ? value : null
    }

    /**
     * Draft shape rendered by the form.
     * @param {object|undefined} value - resolved Host configuration.
     * @returns {{intervalMinutes: string, taskContent: string, maxIdleNudges: string, cooldownMinutes: string, nudgeWithoutPlan: boolean}} the draft.
     */
    function normalize(value) {
      const source = value ?? {}
      return {
        intervalMinutes: String(source.intervalMinutes ?? DEFAULTS.intervalMinutes),
        taskContent: String(source.taskContent ?? DEFAULTS.taskContent),
        maxIdleNudges: String(source.maxIdleNudges ?? DEFAULTS.maxIdleNudges),
        cooldownMinutes: String(source.cooldownMinutes ?? DEFAULTS.cooldownMinutes),
        nudgeWithoutPlan: source.nudgeWithoutPlan === true,
      }
    }

    /** One `set` path operation. */
    function setOp(path, value) {
      return { op: 'set', path: [path], value }
    }

    /**
     * Turn a validated draft into the path operations the Host accepts.
     * @param {object} draft - form draft.
     * @param {object|undefined} value - current resolved configuration.
     * @param {Function} t - locale reader.
     * @returns {{ops: object[]}|{error: string}} operations or the first validation error.
     */
    function buildOps(draft, value, t) {
      const interval = parseWhole(draft.intervalMinutes)
      if (interval === null || interval < 1 || interval > 240) return { error: t('invalidInterval') }
      const budget = parseWhole(draft.maxIdleNudges)
      if (budget === null || budget < 1 || budget > 10) return { error: t('invalidBudget') }
      const cooldown = parseWhole(draft.cooldownMinutes)
      if (cooldown === null || cooldown < 5 || cooldown > 240) return { error: t('invalidCooldown') }
      const task = String(draft.taskContent ?? '').trim()
      if (task.length === 0) return { error: t('emptyTask') }

      const current = normalize(value)
      const ops = []
      if (String(interval) !== current.intervalMinutes) ops.push(setOp('intervalMinutes', interval))
      if (task !== current.taskContent) ops.push(setOp('taskContent', task))
      if (String(budget) !== current.maxIdleNudges) ops.push(setOp('maxIdleNudges', budget))
      if (String(cooldown) !== current.cooldownMinutes) ops.push(setOp('cooldownMinutes', cooldown))
      if (draft.nudgeWithoutPlan !== current.nudgeWithoutPlan) ops.push(setOp('nudgeWithoutPlan', draft.nudgeWithoutPlan))
      return { ops }
    }

    const CSS = `
.dws-page { display: flex; flex-direction: column; gap: 12px; max-width: 720px; color: var(--dsw-alias-label-primary); }
.dws-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; }
.dws-intro { margin: 0; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-tertiary); }
.dws-summary { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dws-warn { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-primary); }
.dws-notice { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-primary); }
.dws-rows { display: flex; flex-direction: column; margin-top: 4px; }
.dws-row { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 16px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.dws-row-copy { min-width: 0; }
.dws-row-title { font-size: 14px; line-height: 20px; }
.dws-hint { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dws-field { display: flex; flex-direction: column; gap: 6px; padding: 16px 0; border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.dws-label { font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dws-input, .dws-textarea {
  box-sizing: border-box; width: 100%; max-width: 240px; height: 32px; padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md);
  font: inherit; font-size: 14px; line-height: 22px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
}
.dws-textarea { max-width: none; height: auto; min-height: 112px; padding: 8px 10px; resize: vertical; }
.dws-input:disabled, .dws-textarea:disabled { opacity: 0.6; }
.dws-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 24px; }
.dws-switch {
  position: relative; flex: none; width: 36px; height: 20px; padding: 0; border: 0;
  border-radius: 999px; background: var(--dsw-alias-border-l3); cursor: pointer;
  transition: background 0.15s ease;
}
.dws-switch[data-on='true'] { background: var(--dsw-alias-brand-primary); }
.dws-switch:disabled { opacity: 0.5; cursor: default; }
.dws-knob {
  position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
  background: #ffffff; transition: transform 0.15s ease;
}
.dws-switch[data-on='true'] .dws-knob { transform: translateX(16px); }
.dws-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 8px; }
.dws-button {
  height: 32px; padding: 0 14px; border-radius: var(--dsw-radius-md);
  font: inherit; font-size: 14px; cursor: pointer; border: 0.5px solid transparent;
}
.dws-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dws-primary:disabled { opacity: 0.5; cursor: default; }
.dws-secondary { background: transparent; border-color: var(--dsw-alias-border-l3); color: var(--dsw-alias-label-primary); }
.dws-secondary:disabled { opacity: 0.5; cursor: default; }
.dws-status { margin: 0 0 0 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dws-status[data-kind='ok'] { color: var(--dsw-alias-state-success-primary); }
.dws-status[data-kind='error'] { color: var(--dsw-alias-state-error-primary); }
@media (hover: hover) {
  .dws-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
  .dws-secondary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
@media (max-width: 640px) {
  .dws-grid { grid-template-columns: minmax(0, 1fr); }
  .dws-input { max-width: none; }
}
`

    /**
     * One labelled text field.
     * @param {{id: string, label: string, hint?: string, children: any}} props - field frame.
     * @returns {any} the field element.
     */
    function Field(props) {
      return h('div', { className: 'dws-field' },
        h('label', { className: 'dws-label', htmlFor: props.id }, props.label),
        props.children,
        props.hint === undefined ? null : h('p', { className: 'dws-hint', id: `${props.id}-hint` }, props.hint))
    }

    /**
     * The Settings page.
     * @param {object} props - slot props: localized `t`, the form hook, and owner props.
     * @returns {any} the page element.
     */
    function WorkSupervisorSettingsPage(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const useForm = typeof props.useForm === 'function' ? props.useForm : useStaticSnapshot
      const snapshot = useForm(value => value)
      const form = props.form
      const [draft, setDraft] = React.useState(() => normalize(undefined))
      const [status, setStatus] = React.useState(null)
      const [busy, setBusy] = React.useState(false)

      const value = snapshot.value
      const writable = snapshot.writable !== false && snapshot.status !== 'unavailable'
      const enabled = value === undefined ? true : value.enabled !== false

      React.useEffect(() => {
        setDraft(normalize(snapshot.value))
      }, [snapshot.value])

      const edit = (field, next) => {
        setStatus(null)
        setDraft(previous => ({ ...previous, [field]: next }))
      }

      const fail = error => {
        const message = error instanceof Error ? error.message : String(error)
        setStatus({ kind: 'error', text: t('failed') + message })
      }

      const save = async () => {
        if (busy || !writable) return
        const built = buildOps(draft, value, t)
        if (built.error !== undefined) {
          setStatus({ kind: 'error', text: built.error })
          return
        }
        if (built.ops.length === 0) {
          setStatus({ kind: 'idle', text: t('nothing') })
          return
        }
        setBusy(true)
        try {
          const accepted = await form.mutate(built.ops, snapshot.revision)
          setStatus(accepted ? { kind: 'ok', text: t('saved') } : { kind: 'error', text: t('rejected') })
        } catch (error) {
          fail(error)
        } finally {
          setBusy(false)
        }
      }

      const restore = async () => {
        if (busy || !writable) return
        const fields = ['intervalMinutes', 'taskContent', 'maxIdleNudges', 'cooldownMinutes', 'nudgeWithoutPlan']
        setBusy(true)
        try {
          const accepted = await form.mutate(fields.map(field => ({ op: 'unset', path: [field] })), snapshot.revision)
          setStatus(accepted ? { kind: 'ok', text: t('restored') } : { kind: 'error', text: t('rejected') })
        } catch (error) {
          fail(error)
        } finally {
          setBusy(false)
        }
      }

      const toggle = async () => {
        if (busy || !writable) return
        setStatus(null)
        setBusy(true)
        try {
          const accepted = await form.set('enabled', !enabled)
          if (!accepted) setStatus({ kind: 'error', text: t('rejected') })
        } catch (error) {
          fail(error)
        } finally {
          setBusy(false)
        }
      }

      const disabled = busy || !writable
      const current = normalize(value)
      const summary = t('summary', {
        interval: parseWhole(current.intervalMinutes) ?? DEFAULTS.intervalMinutes,
        budget: parseWhole(current.maxIdleNudges) ?? DEFAULTS.maxIdleNudges,
        cooldown: parseWhole(current.cooldownMinutes) ?? DEFAULTS.cooldownMinutes,
      }) + ' ' + (current.nudgeWithoutPlan ? t('summaryWithPlan') : t('summaryOnlyPlan'))
      const draftInterval = parseWhole(draft.intervalMinutes)
      const tight = draftInterval !== null && draftInterval < 2

      return h('section', { className: 'dws-page' },
        h('style', {}, CSS),
        h('h2', { className: 'dws-title' }, t('title')),
        h('p', { className: 'dws-intro' }, t('intro')),
        h('p', { className: 'dws-summary' }, summary),
        tight ? h('p', { className: 'dws-warn' }, t('intervalTight')) : null,
        snapshot.status === 'unavailable' || form === undefined
          ? h('p', { className: 'dws-notice' }, t('unavailable'))
          : null,
        snapshot.status === 'ready' && !writable
          ? h('p', { className: 'dws-notice' }, t('readOnly'))
          : null,
        h('div', { className: 'dws-rows' },
          h('div', { className: 'dws-row' },
            h('div', { className: 'dws-row-copy' },
              h('div', { className: 'dws-row-title' }, t('enabled')),
              h('p', { className: 'dws-hint' }, t('enabledHint'))),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': enabled,
              'aria-label': t('enabled'),
              className: 'dws-switch',
              'data-on': enabled ? 'true' : 'false',
              disabled,
              onClick: () => { void toggle() },
            }, h('span', { className: 'dws-knob' }))),
          h(Field, { id: 'dws-interval', label: t('interval'), hint: t('intervalHint') },
            h('input', {
              id: 'dws-interval',
              className: 'dws-input',
              type: 'number',
              min: 1,
              max: 240,
              step: 1,
              inputMode: 'numeric',
              disabled,
              'aria-describedby': 'dws-interval-hint',
              value: draft.intervalMinutes,
              onChange: event => { edit('intervalMinutes', event.target.value) },
            })),
          h(Field, { id: 'dws-task', label: t('taskContent'), hint: t('taskContentHint') },
            h('textarea', {
              id: 'dws-task',
              className: 'dws-textarea',
              rows: 5,
              disabled,
              'aria-describedby': 'dws-task-hint',
              value: draft.taskContent,
              onChange: event => { edit('taskContent', event.target.value) },
            })),
          h('div', { className: 'dws-grid' },
            h(Field, { id: 'dws-budget', label: t('budget'), hint: t('budgetHint') },
              h('input', {
                id: 'dws-budget',
                className: 'dws-input',
                type: 'number',
                min: 1,
                max: 10,
                step: 1,
                inputMode: 'numeric',
                disabled,
                'aria-describedby': 'dws-budget-hint',
                value: draft.maxIdleNudges,
                onChange: event => { edit('maxIdleNudges', event.target.value) },
              })),
            h(Field, { id: 'dws-cooldown', label: t('cooldown'), hint: t('cooldownHint') },
              h('input', {
                id: 'dws-cooldown',
                className: 'dws-input',
                type: 'number',
                min: 5,
                max: 240,
                step: 1,
                inputMode: 'numeric',
                disabled,
                'aria-describedby': 'dws-cooldown-hint',
                value: draft.cooldownMinutes,
                onChange: event => { edit('cooldownMinutes', event.target.value) },
              }))),
          h('div', { className: 'dws-row' },
            h('div', { className: 'dws-row-copy' },
              h('div', { className: 'dws-row-title' }, t('withoutPlan')),
              h('p', { className: 'dws-hint' }, t('withoutPlanHint'))),
            h('button', {
              type: 'button',
              role: 'switch',
              'aria-checked': draft.nudgeWithoutPlan,
              'aria-label': t('withoutPlan'),
              className: 'dws-switch',
              'data-on': draft.nudgeWithoutPlan ? 'true' : 'false',
              disabled,
              onClick: () => { edit('nudgeWithoutPlan', !draft.nudgeWithoutPlan) },
            }, h('span', { className: 'dws-knob' })))),
        h('div', { className: 'dws-actions' },
          h('button', {
            type: 'button',
            className: 'dws-button dws-primary',
            disabled: disabled || snapshot.status === 'loading',
            onClick: () => { void save() },
          }, t('save')),
          h('button', {
            type: 'button',
            className: 'dws-button dws-secondary',
            disabled: disabled || snapshot.status === 'loading',
            onClick: () => { void restore() },
          }, t('restore')),
          status === null
            ? null
            : h('p', { className: 'dws-status', 'data-kind': status.kind, role: status.kind === 'error' ? 'alert' : undefined }, status.text)),
        h('p', { className: 'dws-hint' }, t('behaviour')))
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, FALLBACK), 'work-supervisor: locale')
        let form
        try {
          form = ctx.configForms.get(ENTRY_ID)
        } catch {
          form = undefined
        }
        const inject = form === undefined ? () => ({}) : () => ({ form, hooks: { form } })
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: ENTRY_ID,
          order: 25,
          label: () => t('navLabel'),
          locale: NS,
          inject,
        }, WorkSupervisorSettingsPage)), 'work-supervisor: settings page')
      },
    }
  },
})
