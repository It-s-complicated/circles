import type { Html } from 'effect/ui/html'
import { Field, Input } from 'effect/ui/kit'

interface FieldOptions<M> {
  /** Unique among the fields of one form. */
  readonly key: string
  readonly label: string
  readonly hint?: string
  readonly value: string
  readonly error: string | null
  readonly onUpdate: (value: string) => M
  readonly attributes?: Record<string, string>
}

export const TextField = <M>(h: Html.H<M>, options: FieldOptions<M>) =>
  Field(h, {
    key: options.key,
    props: { invalid: options.error !== null, described: options.hint !== undefined },
    view: (field) =>
      field.root(h.div.class('field')).children(
        field.label(h.label.class('font-semibold')).children(options.label),
        options.hint !== undefined &&
          field.description(h.p.class('text-sm text-muted')).children(options.hint),
        Input(h, {
          element: field.control(h.input.class('input').attrs(options.attributes ?? {})),
          props: { value: options.value },
          onUpdate: ({ value }) => options.onUpdate(value),
        }),
        field.error(h.p.class('text-sm text-down'))?.children(options.error),
      ),
  })

export const TextArea = <M>(h: Html.H<M>, options: FieldOptions<M> & { readonly rows: number }) =>
  Field(h, {
    key: options.key,
    props: { invalid: options.error !== null, described: options.hint !== undefined },
    view: (field) =>
      field.root(h.div.class('field')).children(
        field.label(h.label.class('font-semibold')).children(options.label),
        options.hint !== undefined &&
          field.description(h.p.class('text-sm text-muted')).children(options.hint),
        field
          .control(h.textarea.class('input').attrs({ rows: `${options.rows}` }))
          .value(options.value)
          .on('input', ({ value }) => options.onUpdate(value)),
        field.error(h.p.class('text-sm text-down'))?.children(options.error),
      ),
  })
