/**
 * What people can do in one circle, and what each of them may see afterwards.
 *
 * This is the third description of the same rules, next to the two apps, and
 * the only one that judges them. So it follows docs/comparison.md, and never
 * what an app happens to do. It knows nothing about records, spaces or sync.
 */

export const people = ['owner', 'first', 'second', 'outsider'] as const
export type Who = (typeof people)[number]
export type App = 'solid' | 'effect'

export type Decision = 'hide' | 'lock' | 'pin'

/** A step as fast-check makes it up. `thread` and `comment` are only numbers until `plan` picks from what is there. */
export type Step = {
  by: Who
  in: App
  /** The last three are decisions of the owner. Taken again, they are taken back. */
  does: 'let in' | 'remove' | 'thread' | 'comment' | 'vote' | Decision
  /** Who gets let in or removed. */
  whom: Exclude<Who, 'owner'>
  thread: number
  comment: number
  up: boolean
  /** Goes behind what is written, because not every text is harmless. */
  text: string
}

export type History = {
  isPrivate: boolean
  /** Who the owner lets in before anything else, when it is private. */
  members: Exclude<Who, 'owner'>[]
  steps: Step[]
}

/** A step that says what it acts on. Things are called after the step that made them. */
export type Action =
  | { does: 'let in'; by: Who; in: App; whom: Who }
  | { does: 'remove'; by: Who; in: App; whom: Who }
  | { does: 'thread'; by: Who; in: App; name: string; text: string }
  | {
      does: 'comment'
      by: Who
      in: App
      name: string
      text: string
      thread: string
      /** Null answers the thread itself. */
      to: string | null
    }
  | { does: 'vote'; by: Who; in: App; on: string; thread: string; value: 1 | -1 | 0 }
  | {
      does: 'decide'
      by: Who
      in: App
      on: string
      thread: string
      decision: Decision
      takesBack: boolean
    }

export type Plan = {
  isPrivate: boolean
  actions: Action[]
  /**
   * The last actions happen at once, as many as there are numbers. Each starts
   * after so many milliseconds, whether or not the others are done.
   */
  atOnce: number[]
}

export type SeenComment = {
  by: Who
  text: string
  /** Null when it answers the thread, or something that is gone. */
  parent: string | null
  score: number
  vote: number
  /** Only the owner still sees what it says. Everyone else gets a `hiddenComments` entry. */
  isHidden: boolean
}
export type SeenThread = {
  by: Who
  text: string
  score: number
  vote: number
  isHidden: boolean
  isLocked: boolean
  isPinned: boolean
  /** Whether it's in the circle's list, and not only at its address. */
  isListed: boolean
  /** How many comments it says it has. */
  count: number
  comments: Record<string, SeenComment>
  /** What those answer that say nothing but that they are hidden. */
  hiddenComments: string[]
}
/** What is said of a comment that the viewer can't see, where another one answers it. */
export const hidden = 'something hidden'
/** What a circle looks like to someone, by the names of things. Null when they may not know it. */
export type Seen = Record<string, SeenThread> | null
export type SeenByAll = Record<Who | 'visitor', Seen>

type Thread = { by: Who; text: string }
type Comment = Thread & { thread: string; to: string | null }

export class Circle {
  readonly isPrivate: boolean
  readonly #members = new Set<Who>(['owner'])
  /** Whose writing is there. Being let in again doesn't bring it back, writing something does. */
  readonly #present = new Set<Who>(['owner'])
  readonly #threads = new Map<string, Thread>()
  readonly #comments = new Map<string, Comment>()
  /** By voter, then by what they voted on. */
  readonly #votes = new Map<Who, Map<string, number>>()
  readonly #decided = { hide: new Set<string>(), lock: new Set<string>(), pin: new Set<string>() }

  constructor(isPrivate: boolean) {
    this.isPrivate = isPrivate
  }

  canRead(who: Who | 'visitor'): boolean {
    return !this.isPrivate || (who !== 'visitor' && this.#members.has(who))
  }

  #isThere(who: Who): boolean {
    return !this.isPrivate || this.#present.has(who)
  }

  threads(): string[] {
    return [...this.#threads].filter(([, { by }]) => this.#isThere(by)).map(([name]) => name)
  }

  comments(thread: string): string[] {
    return [...this.#comments]
      .filter(([, comment]) => comment.thread === thread && this.#isThere(comment.by))
      .map(([name]) => name)
  }

  vote(who: Who, on: string): number {
    return this.#isThere(who) ? (this.#votes.get(who)?.get(on) ?? 0) : 0
  }

  has(decision: Decision, on: string): boolean {
    return this.#decided[decision].has(on)
  }

  /** Whether there is something to answer, vote on or decide about, for the owner at least. */
  #exists(thread: string, comment: string | null): boolean {
    return (
      this.threads().includes(thread) &&
      (comment === null || comment === thread || this.comments(thread).includes(comment))
    )
  }

  apply(action: Action): void {
    const { by } = action
    if (action.does === 'let in' || action.does === 'remove') {
      if (by !== 'owner' || !this.isPrivate) return
      if (action.does === 'let in') this.#members.add(action.whom)
      else {
        this.#members.delete(action.whom)
        this.#present.delete(action.whom)
      }
      return
    }
    if (!this.canRead(by)) return
    if (action.does === 'decide') {
      if (by !== 'owner' || !this.#exists(action.thread, action.on)) return
      const decided = this.#decided[action.decision]
      if (action.takesBack) decided.delete(action.on)
      else decided.add(action.on)
      return
    }
    if (action.does === 'vote' || action.does === 'comment') {
      const { thread } = action
      const on = action.does === 'vote' ? action.on : action.to
      if (!this.#exists(thread, on)) return
      // Nobody can add to what is hidden, not even the owner.
      if (this.has('hide', thread) || (on !== null && this.has('hide', on))) return
      if (action.does === 'comment' && this.has('lock', thread) && by !== 'owner') return
    }
    if (action.does === 'vote') {
      // Nothing to take back, so nothing gets written.
      if (action.value === 0 && this.vote(by, action.on) === 0) return
      const votes = this.#votes.get(by) ?? new Map<string, number>()
      this.#votes.set(by, votes.set(action.on, action.value))
    } else if (action.does === 'thread') {
      this.#threads.set(action.name, { by, text: action.text })
    } else {
      const { text, thread, to } = action
      this.#comments.set(action.name, { by, text, thread, to })
    }
    this.#present.add(by)
  }

  seenBy(who: Who | 'visitor'): Seen {
    if (!this.canRead(who)) return null
    const isOwner = who === 'owner'
    const about = (name: string) => {
      const isHidden = this.has('hide', name)
      return {
        isHidden,
        // There is nothing to vote on while it's hidden.
        score: isHidden ? 0 : people.reduce((sum, voter) => sum + this.vote(voter, name), 0),
        vote: isHidden || who === 'visitor' ? 0 : this.vote(who, name),
      }
    }
    return Object.fromEntries(
      this.threads().map((name) => {
        const isRedacted = this.has('hide', name) && !isOwner
        const there = isRedacted ? [] : this.comments(name)
        const isSecret = (comment: string) => this.has('hide', comment) && !isOwner
        const parentOf = (comment: string) => {
          const { to } = this.#comments.get(comment)!
          if (to === null || !there.includes(to)) return null
          return isSecret(to) ? hidden : to
        }
        const thread: SeenThread = {
          ...about(name),
          // Its address says so anyway.
          by: this.#threads.get(name)!.by,
          text: isRedacted ? '' : this.#threads.get(name)!.text,
          isLocked: this.has('lock', name),
          isPinned: this.has('pin', name),
          isListed: !isRedacted,
          count: there.filter((comment) => !this.has('hide', comment)).length,
          comments: Object.fromEntries(
            there
              .filter((comment) => !isSecret(comment))
              .map((comment) => {
                const { by, text } = this.#comments.get(comment)!
                return [comment, { ...about(comment), by, text, parent: parentOf(comment) }]
              }),
          ),
          hiddenComments: there
            .filter(isSecret)
            .map((comment) => parentOf(comment) ?? 'the thread')
            .toSorted(),
        }
        return [name, thread]
      }),
    )
  }
}

const pick = <T>(from: readonly T[], number: number) => from[number % from.length]!

const changesAccess = ({ does }: Pick<Step, 'does'> | Action) =>
  does === 'let in' || does === 'remove'

/** What is written, in words that can be looked for on a page that shouldn't have them. */
export const words = (name: string) => `Words of ${name}`

/** Turns steps into actions on things that are there for the owner at that point. */
export function plan({ isPrivate, members, steps }: History, atOnce: number[] = []): Plan {
  const circle = new Circle(isPrivate)
  const actions: Action[] = []
  if (isPrivate) {
    for (const whom of members) actions.push({ does: 'let in', by: 'owner', in: 'solid', whom })
    actions.forEach((action) => circle.apply(action))
  }
  // Only a private circle has members to choose.
  const possible = steps.filter((step) => isPrivate || !changesAccess(step))
  const starts = atOnce.slice(0, possible.length)
  for (const [index, step] of possible.entries()) {
    const action = resolve(circle, step, `n${index}`)
    // Of those at once, none knows what the others do.
    if (index < possible.length - starts.length) circle.apply(action)
    actions.push(action)
  }
  return { isPrivate, actions, atOnce: starts }
}

function resolve(circle: Circle, step: Step, name: string): Action {
  const { by, does, in: app, up } = step
  const text = `${words(name)}${step.text}`
  if (does === 'let in' || does === 'remove') return { does, by, in: app, whom: step.whom }
  const threads = circle.threads()
  if (does === 'thread' || threads.length === 0) return { does: 'thread', by, in: app, name, text }
  const thread = pick(threads, step.thread)
  const to = pick([null, ...circle.comments(thread)], step.comment)
  if (does === 'comment') return { does, by, in: app, name, text, thread, to }
  if (does === 'vote') {
    const on = to ?? thread
    // Pressing the same arrow again takes the vote back, as in both apps.
    const value = up ? 1 : -1
    return { does, by, in: app, thread, on, value: circle.vote(by, on) === value ? 0 : value }
  }
  // Only a thread can be locked or pinned.
  const on = does === 'hide' ? (to ?? thread) : thread
  const takesBack = circle.has(does, on)
  return { does: 'decide', by, in: app, thread, on, decision: does, takesBack }
}

/** After which actions everyone looks: when someone's access may have changed, and at the end. */
export const looksAfter = ({ actions, atOnce }: Plan): number[] =>
  [...actions.keys()].filter((index) => {
    const next = actions[index + 1]
    if (!next) return true
    const isOver = index < actions.length - atOnce.length
    return isOver && changesAccess(actions[index]!) && !changesAccess(next)
  })

/** What everyone may see at each of those points. */
export function predict(todo: Plan): Map<number, SeenByAll> {
  const circle = new Circle(todo.isPrivate)
  const looks = looksAfter(todo)
  const seen = new Map<number, SeenByAll>()
  for (const [index, action] of todo.actions.entries()) {
    circle.apply(action)
    if (!looks.includes(index)) continue
    seen.set(index, {
      owner: circle.seenBy('owner'),
      first: circle.seenBy('first'),
      second: circle.seenBy('second'),
      outsider: circle.seenBy('outsider'),
      visitor: circle.seenBy('visitor'),
    })
  }
  return seen
}

/** What everyone may see in the end when the last actions happen at once: the same as in some order. */
export function predictAnyOrder(todo: Plan): SeenByAll[] {
  const before = todo.actions.slice(0, todo.actions.length - todo.atOnce.length)
  return orders(todo.actions.slice(before.length)).map((order) => {
    const actions = [...before, ...order]
    return predict({ ...todo, actions }).get(actions.length - 1)!
  })
}

const orders = <T>(all: T[]): T[][] =>
  all.length === 0
    ? [[]]
    : all.flatMap((one, index) => orders(all.toSpliced(index, 1)).map((rest) => [one, ...rest]))
