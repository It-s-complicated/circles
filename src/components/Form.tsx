import type { ParentProps } from 'solid-js'
import { createUniqueId, onSettled, Show } from 'solid-js'

import { addressId } from '@/data/address.ts'
import type { CircleAddress, ThreadAddress } from '@/data/address.ts'
import type { Issues } from '@/data/circles.ts'

/** The messages of a form's latest submission, by field name. */
export function issuesFrom(submission: { error?: unknown } | undefined): Issues {
  const error = submission?.error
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
  maxlength?: number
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
  let textarea: HTMLTextAreaElement | undefined
  onSettled(() => {
    if (props.autofocus) textarea?.focus()
  })
  const described = () => (props.issue ? `${id}-issue` : props.hint ? `${id}-hint` : undefined)
  return (
    <div class="space-y-1.5">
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
            maxlength={props.maxlength}
            placeholder={props.placeholder}
            required={props.required}
            defaultValue={props.value}
            autocomplete={props.autocomplete}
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
          maxlength={props.maxlength}
          placeholder={props.placeholder}
          required={props.required}
          aria-invalid={props.issue ? 'true' : undefined}
          aria-describedby={described()}
        />
      </Show>
      <Show when={props.issue} fallback={<Hint id={`${id}-hint`} text={props.hint} />}>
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
