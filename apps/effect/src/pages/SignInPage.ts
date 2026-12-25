import type { Html } from 'effect/ui/html'
import { handleOf, people, peopleElsewhere } from '@circles/network/world'

/**
 * Plain forms that the server answers with a redirect to the PDS. The password
 * is only ever typed there.
 */
export const SignInPage = <M>(h: Html.H<M>, options: { readonly hasFailed: boolean }) =>
  h.div.class('grid max-w-prose gap-10 py-6').children(
    h.h1.class('page-title').children('Sign in'),
    options.hasFailed &&
      h.p
        .attr('role', 'alert')
        .class('rounded-xl bg-well p-4')
        .children(
          "Signing in didn't work. Check the account name, or start again if it took a while.",
        ),
    h.section.class('grid gap-4').children(
      h.form
        .attrs({ method: 'post', action: '/oauth/sign-in' })
        .class('grid gap-4')
        .children(
          h.div.class('field').children(
            h.label.attr('for', 'handle').class('font-semibold').children('Account name'),
            h.p
              .attr('id', 'handle-hint')
              .class('text-sm text-muted')
              .children('Your full name with the ending, like odessa.test'),
            h.input
              .attrs({
                id: 'handle',
                name: 'handle',
                type: 'text',
                required: '',
                autocomplete: 'username',
                autocapitalize: 'none',
                spellcheck: 'false',
                'aria-describedby': 'handle-hint',
              })
              .class('input'),
          ),
          h.div(h.button.attr('type', 'submit').class('button button-primary').children('Sign in')),
        ),
    ),
    h.section
      .class('grid justify-items-start gap-3 border-t border-line pt-8')
      .children(
        h.h2.class('text-xl font-bold').children('New here?'),
        h.p
          .class('text-muted')
          .children(
            'The next page asks for a name, an email address and a password. No mail is ever sent, so the address can be made up.',
          ),
        h.form
          .attrs({ method: 'post', action: '/oauth/sign-up' })
          .children(h.button.attr('type', 'submit').class('button').children('Create account')),
      ),
    // A build replaces this with false and drops the section and the names.
    import.meta.env.QUICK_SWITCH &&
      h.section.class('grid gap-3 border-t border-line pt-8').children(
        h.h2.class('text-xl font-bold').children('Development'),
        h.p.class('text-muted').children('Switch to a seeded person without a password.'),
        h.div.class('flex flex-wrap gap-2').children(
          (import.meta.env['VITE_SECOND_PDS'] === undefined
            ? people
            : [...people, ...peopleElsewhere]
          ).map(({ name }) =>
            h.form
              .key(name)
              .attrs({ method: 'post', action: '/dev/sign-in' })
              .children(
                h.button
                  .attrs({ type: 'submit', name: 'handle', value: handleOf(name) })
                  .class('button')
                  .children(name),
              ),
          ),
        ),
      ),
  )
