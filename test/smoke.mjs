/**
 * Behavioural smoke test for the work supervisor.
 *
 * Runs the plugin's `apply` against a stub Context and a fake clock, so the
 * reminder decisions can be exercised without a live Harness:
 *   node test/smoke.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// ---- Static guard: the Settings form only projects volatile Config fields ---

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
assert.ok(
  (source.match(/\.volatile\(\)/g) ?? []).length >= 6,
  'every Config field must be .volatile(), otherwise the Settings form is never served',
)

// ---- Fake clock installed before the plugin arms its timer ----------------

let now = Date.UTC(2026, 0, 1, 0, 0, 0)
const realDateNow = Date.now
Date.now = () => now

const timers = new Set()
globalThis.setTimeout = (callback, delay) => {
  const timer = { at: now + delay, callback }
  timers.add(timer)
  return timer
}
globalThis.clearTimeout = timer => { timers.delete(timer) }

const MINUTE = 60_000

/**
 * Advance the fake clock, firing every timer that becomes due.
 * @param milliseconds - how far to advance.
 */
function advance(milliseconds) {
  const target = now + milliseconds
  for (;;) {
    const due = [...timers].filter(timer => timer.at <= target).sort((a, b) => a.at - b.at)[0]
    if (due === undefined) break
    timers.delete(due)
    now = due.at
    due.callback()
  }
  now = target
}

// ---- Stubs -----------------------------------------------------------------

const sent = []
const logs = []
const listeners = new Map()
const services = new Map()
let agentStatus = 'idle'
let todoValue = null
let withoutPlan = true
let header = { delegationDepth: 0 }

const agent = {
  session: {
    id: 'session-1',
    get header() { return header },
  },
  get status() { return agentStatus },
  inbox: { nextTurn: [], nextStep: [] },
  followup(message) { sent.push(message) },
}

const ctx = {
  agents: { list: () => [agent] },
  get: name => services.get(name),
  on: (event, handler) => { listeners.set(event, handler); return () => listeners.delete(event) },
  effect: (factory) => {
    const cleanup = factory()
    return () => { if (typeof cleanup === 'function') cleanup() }
  },
  logger: {
    info: (...args) => logs.push(args.join(' ')),
    warn: (...args) => logs.push(args.join(' ')),
  },
}

const config = {
  enabled: { get: () => true },
  intervalMinutes: { get: () => 1 },
  taskContent: { get: () => '继续推进当前任务。' },
  maxIdleNudges: { get: () => 2 },
  cooldownMinutes: { get: () => 30 },
  nudgeWithoutPlan: { get: () => withoutPlan },
}

services.set('sessionProjections', {
  snapshot: (_session, keys) => ({ asOfSeq: 0, values: keys?.includes('todos') ? { todos: todoValue } : {} }),
})

const plugin = await import('../index.js')
plugin.apply(ctx, config)

/** Emit one durable turn boundary. */
const endTurn = kind => listeners.get('session/event')(agent.session, { type: 'turn/end', data: { turn: 1, reason: { kind } } })
/** Emit one human prompt. */
const humanMessage = () => listeners.get('session/event')(agent.session, { type: 'user/message', data: { source: { kind: 'user' } } })
/** Emit one settled tool call. */
const toolCall = () => listeners.get('tools/result')({ agent })
/** Last delivered reminder text. */
const lastText = () => sent.at(-1)?.content?.[0]?.text ?? ''

// ---- 1. An idle session is reminded once per interval ----------------------

advance(MINUTE)
assert.equal(sent.length, 1, 'idle session should receive one reminder')
assert.equal(sent[0].role, 'user', 'the reminder is an ordinary user message')
assert.equal(sent[0].source.kind, 'schedule')
assert.match(lastText(), /定时监督/)
assert.match(lastText(), /继续推进当前任务/)

// ---- 2. A running agent is never disturbed --------------------------------

agentStatus = 'running'
advance(2 * MINUTE)
assert.equal(sent.length, 1, 'running agent must not be nudged')

// ---- 3. Budget, cool-down, then silence until the human returns -----------

agentStatus = 'idle'
advance(MINUTE)
assert.equal(sent.length, 2, 'second reminder at the next interval')
advance(MINUTE)
assert.equal(sent.length, 2, 'budget exhausted: no third reminder')
assert.ok(logs.some(line => line.includes('quiet for 30 minute(s)')), 'cool-down should be logged')

advance(31 * MINUTE)
assert.equal(sent.length, 2, 'no-plan reminders stay muted until the human speaks')

// ---- 4. A tool call is progress: it refills the budget and unmutes --------

toolCall()
advance(MINUTE)
assert.equal(sent.length, 3, 'tool work refills the budget')

// ---- 5. Human input restarts the clock ------------------------------------

humanMessage()
advance(30_000)
assert.equal(sent.length, 3, 'no reminder before a full interval after human input')
advance(30_000)
assert.equal(sent.length, 4, 'human input unmutes the supervisor')

// ---- 6. Open todos are quoted in the reminder -----------------------------

sent.length = 0
todoValue = [{ content: '跑通交叉验证', status: 'pending' }]
toolCall()
advance(MINUTE)
assert.equal(sent.length, 1, 'open todos produce a reminder')
assert.match(lastText(), /跑通交叉验证/)

// ---- 7. A failed turn is concrete unfinished work -------------------------
// With no-plan reminders off, only evidence can wake the session.

withoutPlan = false
todoValue = [{ content: '跑通交叉验证', status: 'completed' }]
humanMessage()
endTurn('error')
advance(MINUTE)
assert.equal(sent.length, 2, 'a failed turn is a reason to remind')
assert.match(lastText(), /上一轮以失败/)

// The failure is consumed by that reminder: no plan, no error, no reminder.
advance(MINUTE)
assert.equal(sent.length, 2, 'a failed turn is worth one reminder, not a permanent one')

// ---- 8. The agent must be idle for a full interval before a reminder ------

todoValue = [{ content: '补一个限制条件', status: 'in_progress' }]
advance(30_000)
toolCall()                       // activity lands mid-interval
advance(30_000)                  // tick 30s after that activity
assert.equal(sent.length, 2, 'a reminder must not follow recent activity immediately')
advance(MINUTE)
assert.equal(sent.length, 3, 'once the full quiet interval passes, the reminder returns')
assert.match(lastText(), /补一个限制条件/)

// ---- 9. Subagent sessions are out of scope -------------------------------

sent.length = 0
header = { origin: 'subagent', delegationDepth: 1 }
toolCall()
advance(2 * MINUTE)
assert.equal(sent.length, 0, 'subagent sessions are not supervised')

Date.now = realDateNow
console.log('work-supervisor smoke test: ok (%d reminders exercised)', 7)
