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

/** A step as fast-check makes it up. `thread` and `comment` are only numbers until `plan` picks from what is there. */
export type Step = {
  by: Who
  in: App
  does: 'let in' | 'remove' | 'thread' | 'comment' | 'vote'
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

export type Plan = { isPrivate: boolean; actions: Action[] }

export type SeenComment = {
  text: string
  /** Null when it answers the thread, or something that is gone. */
  parent: string | null
  score: number
  vote: number
}
export type SeenThread = {
  text: string
  score: number
  vote: number
  comments: Record<string, SeenComment>
}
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
    const votesOn = (name: string) => ({
      score: people.reduce((sum, voter) => sum + this.vote(voter, name), 0),
      vote: who === 'visitor' ? 0 : this.vote(who, name),
    })
    return Object.fromEntries(
      this.threads().map((name) => {
        const there = this.comments(name)
        const comments = there.map((comment) => {
          const { text, to } = this.#comments.get(comment)!
          const parent = to !== null && there.includes(to) ? to : null
          return [comment, { text, parent, ...votesOn(comment) }] as const
        })
        const { text } = this.#threads.get(name)!
        return [name, { text, ...votesOn(name), comments: Object.fromEntries(comments) }]
      }),
    )
  }
}

const pick = <T>(from: readonly T[], number: number) => from[number % from.length]!

/** Turns steps into actions on things that are there for the owner at that point. */
export function plan({ isPrivate, members, steps }: History): Plan {
  const circle = new Circle(isPrivate)
  const actions: Action[] = []
  if (isPrivate) {
    for (const whom of members) actions.push({ does: 'let in', by: 'owner', in: 'solid', whom })
    actions.forEach((action) => circle.apply(action))
  }
  for (const [index, step] of steps.entries()) {
    const { by, does, in: app, up } = step
    const name = `n${index}`
    const text = `${name}${step.text}`
    const threads = circle.threads()
    let action: Action
    if (does === 'let in' || does === 'remove') {
      // Only a private circle has members to choose.
      if (!isPrivate) continue
      action = { does, by, in: app, whom: step.whom }
    } else if (does === 'thread' || threads.length === 0) {
      action = { does: 'thread', by, in: app, name, text }
    } else {
      const thread = pick(threads, step.thread)
      const to = pick([null, ...circle.comments(thread)], step.comment)
      if (does === 'comment') action = { does, by, in: app, name, text, thread, to }
      else {
        const on = to ?? thread
        // Pressing the same arrow again takes the vote back, as in both apps.
        const value = up ? 1 : -1
        action = { does, by, in: app, thread, on, value: circle.vote(by, on) === value ? 0 : value }
      }
    }
    circle.apply(action)
    actions.push(action)
  }
  return { isPrivate, actions }
}

const changesAccess = ({ does }: Action) => does === 'let in' || does === 'remove'

/** After which actions everyone looks: when someone's access may have changed, and at the end. */
export const looksAfter = ({ actions }: Plan): number[] =>
  [...actions.keys()].filter((index) => {
    const next = actions[index + 1]
    return !next || (changesAccess(actions[index]!) && !changesAccess(next))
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
