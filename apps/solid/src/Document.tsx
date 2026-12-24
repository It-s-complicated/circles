import type { ParentProps } from 'solid-js'
import { HydrationScript } from '@solidjs/web'

export default function Document(props: ParentProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>Circles</title>
        <meta property="og:site_name" content="Circles" />
        <link rel="icon" type="image/svg+xml" href="/icon.svg" />
        <HydrationScript />
      </head>
      <body>{props.children}</body>
    </html>
  )
}
