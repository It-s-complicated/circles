import { Show } from 'solid-js'
import { Meta, Title } from '@solidjs/meta'

type PageNameProps = {
  circle: { name: string; private: boolean }
  /** What kind of page of the circle it is. A private one says nothing else. */
  kind: string
  title: string
  /** For previews of a link to it. */
  about?: string | undefined
}

/**
 * Names a page of a circle, for the tab, the browser's history and previews of
 * links. Those outlive the visit and other people may see them, so a private
 * circle's pages have a name that gives nothing away, also for its members.
 */
export function PageName(props: PageNameProps) {
  return (
    <>
      <Title>{props.circle.private ? `${props.kind} · Circles` : props.title}</Title>
      <Show when={!props.circle.private}>
        <Meta property="og:title" content={props.title} />
        <Show when={props.about}>
          {(about) => <Meta property="og:description" content={about()} />}
        </Show>
      </Show>
    </>
  )
}
