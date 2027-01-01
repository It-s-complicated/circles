import type { ParentProps } from 'solid-js'
import { createSignal, createUniqueId, onSettled, Show } from 'solid-js'
import { useSubmissions, type FormAction } from '@solidjs/router'

import { addressId } from '@/data/address.ts'
import type { CircleAddress, ThreadAddress } from '@/data/address.ts'
import type { Issues } from '@/data/circles.ts'
import type { Limit } from '@/data/limits.ts'
import { charactersLeft } from '@/data/limits.ts'

/** The messages of a form's latest submission, by field name. */
export function useFormIssues<Input extends unknown[]>(
  action: FormAction<Input, void>,
  matches?: (input: Input) => boolean,
) {
  const submissions = useSubmissions(action, matches)
  // Bound forms share hooks. Retrying one must leave the others' errors alone.
  action.onSubmit((...input) => {
    if (matches && !matches(input)) return
    for (const submission of submissions) submission.clear()
  })
  return () => issuesFrom(submissions.at(-1)?.error)
}

function issuesFrom(error: unknown): Issues {
  if (error === undefined || error === null) return {}
  if (isIssues(error)) return error
  return { form: "That didn't work. Nothing was saved, so please try again." }
}

function isIssues(error: unknown): error is Issues {
  return typeof error === 'object' && error !== null && !(error instanceof Error)
}

/**
 * Starts its content over at another address. The router keeps a page when only
 * its address changes, and what someone typed for a private circle must never
 * be sent to a different one.
 */
export function PerAddress(props: ParentProps<{ address: CircleAddress | ThreadAddress }>) {
  return (
    <Show when={addressId(props.address)} keyed>
      {props.children}
    </Show>
  )
}

/** Empties a form after it was sent, unless someone kept typing in it. */
export function clearSent(form: HTMLFormElement, sent: FormData): boolean {
  const isUnchanged = [...new FormData(form)].every(([name, value]) => sent.get(name) === value)
  if (isUnchanged) form.reset()
  return isUnchanged
}

export function FormMessage(props: { message: string | undefined }) {
  return (
    <Show when={props.message}>
      <p role="alert" class="rounded-xl border border-danger px-3 py-2 text-sm text-danger">
        {props.message}
      </p>
    </Show>
  )
}

type FieldProps = {
  name: string
  label: string
  hint?: string
  issue: string | undefined
  /** Says how many characters are left, once there are few. The server checks it. */
  limit?: Limit
  placeholder?: string
  /** Renders a textarea with this many lines. */
  rows?: number
  required?: boolean
  value?: string
  autocomplete?: string
  /** Moves the focus here when the field appears. */
  autofocus?: boolean
}

/** A labelled text field with its hint and problem. */
export function Field(props: FieldProps) {
  const id = createUniqueId()
  let root!: HTMLDivElement
  let textarea: HTMLTextAreaElement | undefined
  const [left, setLeft] = createSignal<number | null>(null)
  const count = (text: string) => setLeft(props.limit ? charactersLeft(text, props.limit) : null)
  onSettled(() => {
    if (props.autofocus) textarea?.focus()
    // A form that was sent starts over.
    const form = root.closest('form')
    const abort = new AbortController()
    form?.addEventListener('reset', () => setLeft(null), abort)
    return () => abort.abort()
  })
  const hint = () => {
    const characters = left()
    if (characters === null) return props.hint
    const amount = `${Math.abs(characters)} character${Math.abs(characters) === 1 ? '' : 's'}`
    return characters < 0 ? `${amount} too many` : `${amount} left`
  }
  const described = () =>
    [props.issue && `${id}-issue`, hint() && `${id}-hint`].filter(Boolean).join(' ') || undefined
  return (
    <div ref={root} class="space-y-1.5">
      <label for={id} class="block text-sm font-semibold">
        {props.label}
      </label>
      <Show
        when={props.rows}
        fallback={
          <input
            id={id}
            class="input"
            name={props.name}
            placeholder={props.placeholder}
            required={props.required}
            defaultValue={props.value}
            autocomplete={props.autocomplete}
            onInput={({ currentTarget }) => count(currentTarget.value)}
            autocapitalize={props.autocomplete === 'username' ? 'none' : undefined}
            aria-invalid={props.issue ? 'true' : undefined}
            aria-describedby={described()}
          />
        }
      >
        <textarea
          ref={textarea}
          id={id}
          class="field-sizing-content min-h-24 input"
          name={props.name}
          rows={props.rows}
          onInput={({ currentTarget }) => count(currentTarget.value)}
          placeholder={props.placeholder}
          required={props.required}
          aria-invalid={props.issue ? 'true' : undefined}
          aria-describedby={described()}
        />
      </Show>
      <Hint id={`${id}-hint`} text={hint()} />
      <Show when={props.issue}>
        <p id={`${id}-issue`} role="alert" class="text-sm text-danger">
          {props.issue}
        </p>
      </Show>
    </div>
  )
}

function Hint(props: { id: string; text: string | undefined }) {
  return (
    <Show when={props.text}>
      <p id={props.id} class="text-sm text-soft">
        {props.text}
      </p>
    </Show>
  )
}

export function PageTitle(props: ParentProps) {
  return <h1 class="text-3xl tracking-tight">{props.children}</h1>
}
