import { HtmlHead } from 'effect/ui/html'

/**
 * What another site or a chat says about a link to a public page. A private
 * circle's pages have none of this, also for its members: nobody can tell from
 * a page's head whether there is a circle.
 */
export const preview = (page: { readonly title: string; readonly about: string }) => [
  HtmlHead.meta({ property: 'og:title', content: page.title }),
  ...(page.about === ''
    ? []
    : [HtmlHead.meta({ property: 'og:description', content: page.about })]),
]
