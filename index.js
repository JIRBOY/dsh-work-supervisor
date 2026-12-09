/**
 * Work supervisor — a fixed-interval check on the lead agent.
 *
 * Every tick inspects each top-level (non-subagent) Session. When its Agent has
 * been idle for at least one interval and there is unfinished work — an open
 * todo list, an active goal that is not auto-continuing, or a turn that ended
 * in a failure — the supervisor delivers one reminder through
 * `agent.followup()`. A running Agent, a Session with nothing pending, and a
 * Session inside its cool-down are left alone, so the supervisor pushes work
 * forward without producing empty turns.
 *
 * Reminder budgets: every observed tool call after a reminder resets the
 * budget. `maxIdleNudges` reminders that produce no tool call put the Session
 * into a `cooldownMinutes` quiet period; when those reminders had no concrete
 * unfinished work to point at, the supervisor then stays silent until the
 * human writes again.
 */

import { randomUUID } from 'node:crypto'
import z from '@deepseek-ai/schemastery'

export const name = 'work-supervisor'
export const inject = ['agents']

/** Message-source kind recorded on every delivered reminder. */
const SOURCE_KIND = 'schedule'

/** Default supervision task, used until the user edits it in Settings. */
const DEFAULT_TASK = '继续推进当前任务：核对目标与待办清单，挑出最有价值的下一步立即执行；若已全部完成，请给出可验证的完成结论并停止新增工作。'

const DEFAULTS = Object.freeze({
  enabled: true,
  intervalMinutes: 10,
  taskContent: DEFAULT_TASK,
  maxIdleNudges: 2,
  cooldownMinutes: 30,
  nudgeWithoutPlan: true,
})

/** How long a failed turn stays a reason to remind, even without a plan. */
const ERROR_EVIDENCE_MS = 30 * 60_000

/** Live configuration: every field is `.volatile()`, so edits apply without a restart. */
export const Config = z.object({
  enabled: z.boolean().default(DEFAULTS.enabled).volatile()
    .description('Run the periodic supervision checks.'),
  intervalMinutes: z.number().step(1).min(1).max(240).default(DEFAULTS.intervalMinutes).volatile()
    .description('Minutes between two supervision checks; the next check is scheduled after each one.'),
  taskContent: z.string().default(DEFAULTS.taskContent).volatile()
    .description('Supervision task text carried by every reminder, after the goal and the unfinished todos.'),
  maxIdleNudges: z.number().step(1).min(1).max(10).default(DEFAULTS.maxIdleNudges).volatile()
    .description('Consecutive reminders that produce no tool call before the cool-down starts.'),
  cooldownMinutes: z.number().step(1).min(5).max(240).default(DEFAULTS.cooldownMinutes).volatile()
    .description('Minutes the supervisor stays quiet once the reminder budget runs out.'),
  nudgeWithoutPlan: z.boolean().default(DEFAULTS.nudgeWithoutPlan).volatile()
    .description('Also remind an idle session that has no unfinished todo and no active goal.'),
})

/**
 * Read one configuration field, whether it is a live reference or a plain value.
 * @param config - the row's resolved Config (may be absent).
 * @param key - field name.
 * @returns the current value, else the built-in default.
 */
function readConfig(config, key) {
  const ref = config === undefined || config === null ? undefined : config[key]
  if (ref !== undefined && ref !== null && typeof ref === 'object' && typeof ref.get === 'function') {
    try {
      return ref.get()
    } catch {
      return DEFAULTS[key]
    }
  }
  return ref === undefined ? DEFAULTS[key] : ref
}

/**
 * Clamp an integral configuration value.
 * @param value - raw value.
 * @param min - inclusive minimum.
 * @param max - inclusive maximum.
 * @param fallback - value used when the input is not a number.
 * @returns the clamped integer.
 */
function clampInt(value, min, max, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

/**
 * Whether an Agent is a top-level Session rather than a subagent child.
 * @param agent - live agent.
 * @returns true for the lead Session of a conversation.
 */
function isRootAgent(agent) {
  const header = agent?.session?.header
  if (header === undefined) return true
  if (header.origin === 'subagent') return false
  return !(typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
}

/** Format an epoch timestamp as local HH:MM. */
function clockOf(time) {
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Whether a reminder body should be written in Chinese. */
function prefersChinese(text) {
  return /[\u3400-\u9fff]/.test(text)
}

/** Localized todo status label. */
function statusLabel(status, zh) {
  if (status === 'in_progress') return zh ? '进行中' : 'in progress'
  return zh ? '待开始' : 'pending'
}

/**
 * Mount the supervision timer and its work signals.
 * @param ctx - the Host plugin context.
 * @param config - the row's Config; volatile fields are live references.
 */
export function apply(ctx, config) {
  /** Per-Session supervision state, keyed by Session id. */
  const states = new Map()

  /**
   * Read or create the state of one Session.
   * @param id - Session id.
   * @returns the mutable state record.
   */
  function stateOf(id) {
    let state = states.get(id)
    if (state === undefined) {
      state = {
        toolEpoch: 0,
        nudges: 0,
        quietUntil: 0,
        lastNudgeAt: null,
        lastActivityAt: null,
        nudgeEpoch: null,
        lastTodos: null,
        muted: false,
        errorAt: null,
      }
      states.set(id, state)
    }
    return state
  }

  /** Current tick interval in milliseconds. */
  function intervalMs() {
    return clampInt(readConfig(config, 'intervalMinutes'), 1, 240, DEFAULTS.intervalMinutes) * 60_000
  }

  /**
   * Read the Session's current todo list, remembering the latest non-null plan.
   *
   * The `todos` projection is cleared when the next turn starts, so a bare read
   * at idle would forget the plan the Agent wrote during the previous turn. The
   * supervisor keeps that last whole list instead.
   * @param session - live Session.
   * @param state - per-Session supervision state.
   * @returns the todo list or null.
   */
  function readTodos(session, state) {
    const projections = ctx.get('sessionProjections')
    if (projections === undefined || typeof projections.snapshot !== 'function') return state.lastTodos
    let value
    try {
      const snapshot = projections.snapshot(session, ['todos'])
      value = snapshot?.values?.todos
    } catch {
      return state.lastTodos
    }
    if (Array.isArray(value)) state.lastTodos = value
    return state.lastTodos
  }

  /**
   * Read the Session's current goal.
   * @param agent - live agent.
   * @returns the goal view, or undefined.
   */
  function readGoal(agent) {
    const goals = ctx.get('goals')
    if (goals === undefined || typeof goals.get !== 'function') return undefined
    try {
      return goals.get(agent)
    } catch {
      return undefined
    }
  }

  /**
   * Collect the evidence that work remains, plus what the reminder should say.
   * @param agent - live agent.
   * @param state - per-Session supervision state.
   * @param now - epoch milliseconds of this tick.
   * @returns evidence for the reminder decision.
   */
  function collectEvidence(agent, state, now) {
    const goal = readGoal(agent)
    const todos = readTodos(agent.session, state)
    const open = (todos ?? []).filter(item => item !== null && typeof item === 'object' && item.status !== 'completed')
    const goalPending = goal !== undefined && goal.phase === 'active' && goal.activation !== 'armed'
    const errorPending = state.errorAt !== null && now - state.errorAt <= ERROR_EVIDENCE_MS
    const withoutPlan = readConfig(config, 'nudgeWithoutPlan') === true
    return {
      goal,
      open,
      goalPending,
      errorPending,
      todoPending: open.length > 0,
      pending: open.length > 0 || goalPending || errorPending || withoutPlan,
    }
  }

  /**
   * Compose the reminder message from the configured task and live work state.
   * @param agent - live agent.
   * @param evidence - collected unfinished work.
   * @param state - per-Session supervision state.
   * @param attempt - ordinal of this reminder since the last observed work.
   * @param now - epoch milliseconds.
   * @returns the complete reminder text.
   */
  function composeReminder(agent, evidence, state, attempt, now) {
    const task = String(readConfig(config, 'taskContent') ?? '').trim() || DEFAULT_TASK
    const zh = prefersChinese(task)
    const title = (() => {
      const titles = ctx.get('sessionTitle')
      if (titles === undefined || typeof titles.get !== 'function') return undefined
      try {
        return titles.get(agent.session)?.title
      } catch {
        return undefined
      }
    })()
    const idleMinutes = state.lastActivityAt === null
      ? null
      : Math.max(1, Math.round((now - state.lastActivityAt) / 60_000))

    const lines = []
    if (zh) {
      lines.push(`[定时监督 · ${clockOf(now)}]`)
      if (typeof title === 'string' && title.length > 0) lines.push(`会话：${title}`)
      lines.push('')
      lines.push(idleMinutes === null
        ? '你当前处于空闲状态，上一轮工作已经结束。'
        : `你当前处于空闲状态，最后一轮工作结束约 ${idleMinutes} 分钟了。`)
      if (evidence.goal !== undefined) {
        lines.push(`目标：${evidence.goal.objective}（第 ${evidence.goal.roundsStarted}/${evidence.goal.maxGoalRounds} 轮，阶段：${evidence.goal.phase}）`)
      }
      if (evidence.open.length > 0) {
        lines.push('未完成的待办：')
        for (const item of evidence.open.slice(0, 12)) {
          lines.push(`- [${statusLabel(item.status, true)}] ${item.content}`)
        }
        if (evidence.open.length > 12) lines.push(`- ……另有 ${evidence.open.length - 12} 项`)
      }
      if (evidence.errorPending) {
        lines.push('注意：上一轮以失败或输出上限结束，工作可能是中断的；从这里接着做之前，先确认已落地的结果。')
      }
      lines.push('', '监督任务：', task, '')
      lines.push('请先核对以上进度，再挑选最能推进目标的一件事立即开始；不要重复已经完成的工作。')
      if (attempt >= 2) {
        lines.push(`（这是连续第 ${attempt} 次提醒，尚未观察到新的工具调用。若确实没有剩余工作，请直接说明完成结论，不要为了回应而空转。）`)
      }
    } else {
      lines.push(`[scheduled supervision · ${clockOf(now)}]`)
      if (typeof title === 'string' && title.length > 0) lines.push(`Session: ${title}`)
      lines.push('')
      lines.push(idleMinutes === null
        ? 'You are idle: the previous turn has finished.'
        : `You are idle: the last turn finished about ${idleMinutes} minute(s) ago.`)
      if (evidence.goal !== undefined) {
        lines.push(`Goal: ${evidence.goal.objective} (round ${evidence.goal.roundsStarted}/${evidence.goal.maxGoalRounds}, phase ${evidence.goal.phase})`)
      }
      if (evidence.open.length > 0) {
        lines.push('Unfinished todos:')
        for (const item of evidence.open.slice(0, 12)) {
          lines.push(`- [${statusLabel(item.status, false)}] ${item.content}`)
        }
        if (evidence.open.length > 12) lines.push(`- …and ${evidence.open.length - 12} more`)
      }
      if (evidence.errorPending) {
        lines.push('Note: the previous turn ended in a failure or a token ceiling, so the work may be interrupted. Confirm what already landed before continuing.')
      }
      lines.push('', 'Supervision task:', task, '')
      lines.push('Check the progress above, then start the single most valuable next step immediately. Do not repeat work that is already done.')
      if (attempt >= 2) {
        lines.push(`(This is reminder ${attempt} in a row with no new tool call observed. If nothing is left, state the conclusion plainly instead of answering just to answer.)`)
      }
    }
    return lines.join('\n')
  }

  /**
   * Deliver one reminder as an ordinary user turn.
   *
   * Mirrors `createUserMessage()` from dsh-llm: a fresh identity, the `user`
   * role, and a frozen message. The reminder is a normal Session message, so it
   * is durable and visible in the conversation.
   * @param agent - live agent.
   * @param text - reminder body.
   */
  function deliver(agent, text) {
    agent.followup(Object.freeze({
      id: randomUUID(),
      role: 'user',
      content: Object.freeze([Object.freeze({ type: 'text', text })]),
      source: Object.freeze({ kind: SOURCE_KIND }),
    }))
  }

  /**
   * Inspect one Agent and remind it when it is idle with unfinished work.
   * @param agent - live agent.
   * @param now - epoch milliseconds of this tick.
   */
  function inspect(agent, now) {
    const id = agent.session.id
    const state = stateOf(id)

    // Any tool work since the last reminder proves progress and refills the budget.
    if (state.nudgeEpoch !== null && state.toolEpoch > state.nudgeEpoch) {
      state.nudges = 0
      state.quietUntil = 0
      state.muted = false
    }
    if (agent.status === 'running') return
    if (agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0) return
    if (now < state.quietUntil) return
    // Remind at most once per interval, and only after the Agent has actually
    // been quiet for a full interval: a check that lands right after a long
    // turn ends must not speak immediately.
    if (state.lastNudgeAt !== null && now - state.lastNudgeAt < intervalMs()) return
    if (state.lastActivityAt !== null && now - state.lastActivityAt < intervalMs()) return

    const evidence = collectEvidence(agent, state, now)
    if (!evidence.pending) {
      state.nudges = 0
      state.muted = false
      return
    }
    // Reminders driven only by `nudgeWithoutPlan` have no concrete work to point
    // at. Once their budget is spent they stay silent until the human writes
    // again, so a finished session cannot be woken every cool-down forever.
    const evidenceOnlyPlan = !evidence.todoPending && !evidence.goalPending && !evidence.errorPending
    if (evidenceOnlyPlan) {
      if (state.muted) return
    } else {
      state.muted = false
    }

    const maxNudges = clampInt(readConfig(config, 'maxIdleNudges'), 1, 10, DEFAULTS.maxIdleNudges)
    if (state.nudges >= maxNudges) {
      const cooldown = clampInt(readConfig(config, 'cooldownMinutes'), 5, 240, DEFAULTS.cooldownMinutes)
      state.quietUntil = now + cooldown * 60_000
      state.nudges = 0
      if (evidenceOnlyPlan) state.muted = true
      ctx.logger?.info?.(`[work-supervisor] ${id}: ${maxNudges} reminders without new tool work; quiet for ${cooldown} minute(s)`)
      return
    }

    const attempt = state.nudges + 1
    deliver(agent, composeReminder(agent, evidence, state, attempt, now))
    state.nudges = attempt
    state.lastNudgeAt = now
    state.nudgeEpoch = state.toolEpoch
    // A failed turn is worth one reminder, not a permanent reason.
    state.errorAt = null
    ctx.logger?.info?.(`[work-supervisor] ${id}: reminder ${attempt} delivered (${evidence.open.length} open todo(s))`)
  }

  /** One supervision tick. */
  function tick() {
    if (readConfig(config, 'enabled') !== true) return
    const now = Date.now()
    const live = new Set()
    for (const agent of ctx.agents.list()) {
      if (!isRootAgent(agent)) continue
      live.add(agent.session.id)
      try {
        inspect(agent, now)
      } catch (error) {
        ctx.logger?.warn?.(`[work-supervisor] ${agent.session.id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    for (const id of [...states.keys()]) {
      if (!live.has(id)) states.delete(id)
    }
  }

  // A settled tool call is the supervisor's progress signal: it is durable work
  // the Agent performed in response to (or regardless of) the last reminder.
  ctx.on('tools/result', (exec) => {
    const id = exec?.agent?.session?.id
    if (id === undefined) return
    const state = stateOf(id)
    state.toolEpoch += 1
    state.lastActivityAt = Date.now()
    state.errorAt = null
  })

  // Durable turn boundaries: the end of a turn is activity, and a failed or
  // token-capped turn is work that was interrupted rather than finished.
  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/end') {
      const state = stateOf(session.id)
      state.lastActivityAt = Date.now()
      const kind = event.data?.reason?.kind
      if (kind === 'error' || kind === 'max-tokens') state.errorAt = Date.now()
      else state.errorAt = null
      return
    }
    // A human message means the Session is driven again: wait a full interval
    // before the supervisor speaks, and forget the previous quiet period.
    if (event?.type !== 'user/message') return
    if (event.data?.source?.kind !== 'user') return
    const state = stateOf(session.id)
    state.nudges = 0
    state.quietUntil = 0
    state.lastNudgeAt = Date.now()
    state.lastActivityAt = Date.now()
    state.muted = false
    state.errorAt = null
  })

  // Self-rescheduling timer: each tick re-arms with the interval configured at
  // that moment, and a live configuration write re-arms at once, so an edited
  // interval applies to the next check instead of waiting out the previous one.
  ctx.effect(() => {
    let timer
    let armedMs
    let stopped = false
    const clear = () => {
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
    }
    const arm = () => {
      clear()
      if (stopped) return
      armedMs = intervalMs()
      timer = setTimeout(() => {
        try {
          tick()
        } finally {
          arm()
        }
      }, armedMs)
      timer.unref?.()
    }
    arm()
    // Only an interval edit re-arms the pending check; saving the task text or a
    // budget must not postpone it.
    const offVolatile = ctx.on('loader/volatile-update', () => {
      if (intervalMs() !== armedMs) arm()
    })
    return () => {
      stopped = true
      offVolatile()
      clear()
    }
  }, 'work-supervisor: interval timer')
}

/** Exported for tests and for documentation tooling. */
export { DEFAULTS, DEFAULT_TASK, SOURCE_KIND }
