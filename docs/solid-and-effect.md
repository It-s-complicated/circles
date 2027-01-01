# Solid and Effect

Circles is built twice, with SolidJS 2 and with Effect UI. Both apps do the same things on the same network, so most differences come from the tools. This is what stood out in December 2026.

**In short:** Solid stays close to the browser, so forms and drafts mostly take care of themselves. Effect makes you write down every state and every way something can fail. That is more code, and easier to follow later.

## Keeping a page fresh

Both apps load a page again every minute and when you return to its tab. Someone who was removed from a private circle must lose what is on their screen.

- **Solid:** the router loads data again when it's told to. When to do that is our own code: a timer and a few browser events.
- **Effect:** each query has a setting for it, `refetchInterval: '1 minute'`. Returning to the tab is built in.

Neither tells "the server is away" from "you may not see this any more". The first should keep the page, the second has to clear it. Both apps needed code of their own for that, and both got it wrong at first.

## Drafts

- **Solid:** the text lives in the form, as in plain HTML. Loading the page again doesn't touch it. After sending, the form is emptied only if nobody kept typing.
- **Effect:** the text lives in the component's state, and every key press is a message. What happens to it is easy to follow and to test. But we forgot a case: what you type while a comment is being sent is lost.

In both apps, a draft for one circle must never be sent to another one that took over its address. Effect binds a new-thread draft to its circle URI and refuses to submit if the address now leads elsewhere; Solid starts the form over when the address text changes, though handle reassignment with the same key isn't checked yet (see [decentralized PDSes](decentralized-pds.md#names-move-accounts-dont)).

## Moderation

Hiding, locking and pinning was added to both apps on the same day.

- **Solid:** each button is a small form that calls a function on the server. It took about 340 new lines.
- **Effect:** each button sends a message, which runs a command, which answers with another message. It took about 530 new lines. In return, "this thread is locked" is part of the API's types, so the code says in how many ways it can fail.

The rules themselves were the hard part, and no tool helped with those. Both apps first gave away who wrote a hidden comment, in the same way.

## When something goes wrong

- **Solid:** an error shows a message in its part of the page. In development, Solid also warns about code that reads or writes state in the wrong place, and our tests fail on that.
- **Effect:** expected failures are part of the types. But a component that crashes just disappears from the page and is only logged, so our tests look for each part of a page.

## In numbers

| Measured | Solid | Effect |
| --- | --- | --- |
| Script for a thread, compressed | 78 kB | 181 kB |
| Files it comes in | 10 | 1 |
| Reading without JavaScript | works | works |
| Commenting without JavaScript | works | doesn't work |

## Which one, then?

Our impression so far: for pages and forms like these, Solid gets there with less code. Effect feels strongest on the server, where access checks, waiting and time limits have to fit together. We haven't tried live updates yet, and they could change this picture.
