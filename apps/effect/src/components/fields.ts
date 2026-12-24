import type { Html } from 'effect/ui/html'
import { Field, Input } from 'effect/ui/kit'
import { charactersLeft, isShort, isSmall, type Limit } from '#domain/limits'
import { count } from './text.ts'

type Rule = readonly [(value: string) => boolean, string]

/** The validation rules for text that people write. */
export const atMost = (limit: Limit): readonly [Rule, Rule] => [
  [
    (text) => isShort(text.trim(), limit),
    `Use at most ${limit.characters.toLocaleString('en')} characters`,
  ],
  [
    (text) => isSmall(text.trim(), limit),
    'This takes up too much space. Use fewer combined accents or emoji',
  ],
]

interface FieldOptions<M> {
  /** Unique among the fields of one form. */
  readonly key: string
  readonly label: string
  readonly hint?: string
  readonly value: string
  readonly error: string | null
  readonly onUpdate: (value: string) => M
  readonly attributes?: Record<string, string>
  /** Says how many characters are left, once there are few. */
  readonly limit?: Limit
}

/** What a field says about itself besides its label. */
const description = <M>({ hint, limit, value }: FieldOptions<M>): string | null => {
  const left = limit === undefined ? null : charactersLeft(value, limit)
  if (left === null) return hint ?? null
  return left < 0
    ? `${count(-left, 'character', 'characters')} too many`
    : `${count(left, 'character', 'characters')} left`
}

export const TextField = <M>(h: Html.H<M>, options: FieldOptions<M>) => {
  const about = description(options)
  return Field(h, {
    key: options.key,
    props: { invalid: options.error !== null, described: about !== null },
    view: (field) =>
      field.root(h.div.class('field')).children(
        field.label(h.label.class('font-semibold')).children(options.label),
        about !== null && field.description(h.p.class('text-sm text-muted')).children(about),
        Input(h, {
          element: field.control(h.input.class('input').attrs(options.attributes ?? {})),
          props: { value: options.value },
          onUpdate: ({ value }) => options.onUpdate(value),
        }),
        field.error(h.p.class('text-sm text-down'))?.children(options.error),
      ),
  })
}

export const TextArea = <M>(h: Html.H<M>, options: FieldOptions<M> & { readonly rows: number }) => {
  const about = description(options)
  return Field(h, {
    key: options.key,
    props: { invalid: options.error !== null, described: about !== null },
    view: (field) =>
      field.root(h.div.class('field')).children(
        field.label(h.label.class('font-semibold')).children(options.label),
        about !== null && field.description(h.p.class('text-sm text-muted')).children(about),
        field
          .control(h.textarea.class('input').attrs({ rows: `${options.rows}` }))
          .value(options.value)
          .on('input', ({ value }) => options.onUpdate(value)),
        field.error(h.p.class('text-sm text-down'))?.children(options.error),
      ),
  })
}
