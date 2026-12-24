import { Schema } from 'effect'
import { Head } from 'effect/ui'
import { Html, Markdown } from 'effect/ui/html'
import comparison from '../../../../docs/solid-and-effect.md'

/** The comparison of both apps. Solid shows the same file. */
export const SolidAndEffectPage = Html.component({
  name: 'SolidAndEffectPage',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  head: () => [Head.title('Solid and Effect')],
  view: (h) => Markdown.view(h, Markdown.decodeDocument(comparison), {}).class('prose py-6'),
})
