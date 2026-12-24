import { Title } from '@solidjs/meta'

import comparison from '../../../../docs/solid-and-effect.md'

/** The comparison of both apps. Effect shows the same file. */
export default function SolidAndEffect() {
  return (
    <>
      <Title>Solid and Effect · Circles</Title>
      {/* oxlint-disable-next-line solid/no-innerhtml -- our own file, made into HTML by the build */}
      <article class="prose card p-5 sm:p-8" innerHTML={comparison} />
    </>
  )
}
