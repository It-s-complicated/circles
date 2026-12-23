/**
 * Everything the seed writes. All of it is made up. Order gives the dates and
 * record keys, so add new circles at the end of the list.
 */

/** The password of every seeded account. It is public, so never reuse it. */
export const devPassword = 'circles-dev'

export const people = [
  // Not a character: the account for the person trying the app out. It owns
  // things and is let into things, but says nothing.
  {
    name: 'rngesus',
    about: 'Yours. Owns Tiny Tools and the private Back Room, and is in Allotment 14',
  },
  { name: 'mara', about: 'Owns Balcony Harvest and the private Allotment 14' },
  { name: 'theo', about: 'Owns Slow Bikes, in both private circles' },
  { name: 'imke', about: 'Owns Night Sky Log, and must not find out about the surprise' },
  { name: 'wren', about: 'Owns Crumb & Crust and the private Surprise for Imke' },
  { name: 'jonas', about: 'In Surprise for Imke' },
  { name: 'priya', about: 'In Allotment 14' },
  { name: 'otis', about: 'In no private circle' },
  { name: 'lena', about: 'In no private circle, and joined only one public one' },
] as const

export type PersonName = (typeof people)[number]['name']

interface Votes {
  readonly up?: ReadonlyArray<PersonName>
  readonly down?: ReadonlyArray<PersonName>
}

export interface SeedComment extends Votes {
  readonly by: PersonName
  readonly text: string
  readonly replies?: ReadonlyArray<SeedComment>
}

export interface SeedThread extends Votes {
  readonly by: PersonName
  readonly title: string
  readonly text: string
  readonly comments?: ReadonlyArray<SeedComment>
}

export interface SeedCircle {
  readonly owner: PersonName
  readonly name: string
  readonly description: string
  /** Set for a private circle: who the owner added. */
  readonly members?: ReadonlyArray<PersonName>
  /** Who joined, besides the owner. */
  readonly joined: ReadonlyArray<PersonName>
  readonly threads: ReadonlyArray<SeedThread>
}

export const circles: ReadonlyArray<SeedCircle> = [
  {
    owner: 'mara',
    name: 'Balcony Harvest',
    description: 'Growing food in pots, crates and gutters, wherever the sun reaches.',
    joined: ['theo', 'imke', 'priya', 'otis', 'wren'],
    threads: [
      {
        by: 'priya',
        title: 'Tomatoes on a north-facing balcony: worth trying?',
        text: 'I get about three hours of direct sun in June, none in October. Everyone says six hours or nothing. Has anyone picked an actual ripe tomato in worse light than this?',
        up: ['mara', 'otis', 'imke', 'wren'],
        comments: [
          {
            by: 'mara',
            text: 'Yes, but only with small ones. Cherry types gave me two bowls in four hours of sun. The beefsteak next to them stayed green until the frost.',
            up: ['priya', 'otis', 'theo'],
            replies: [
              {
                by: 'priya',
                text: 'Two bowls is two more than I expected. Which variety?',
                replies: [
                  {
                    by: 'mara',
                    text: 'It came unlabelled from a seed swap, so I call it "the orange one". I saved seed. Remind me in March.',
                    up: ['priya', 'wren'],
                    replies: [
                      {
                        by: 'wren',
                        text: 'I had "the orange one" too and mine were red.',
                        up: ['priya', 'mara', 'otis'],
                      },
                    ],
                  },
                ],
              },
              {
                by: 'otis',
                text: 'A white sheet on the wall behind the pots helped mine more than any fertiliser.',
                up: ['mara', 'priya'],
              },
            ],
          },
          {
            by: 'theo',
            text: 'Just buy tomatoes.',
            down: ['mara', 'priya', 'wren'],
            replies: [
              {
                by: 'mara',
                text: 'Theo, this is the wrong circle for that opinion.',
                up: ['theo', 'priya'],
              },
            ],
          },
        ],
      },
      {
        by: 'otis',
        title: 'My self-watering crate, after one summer',
        text: 'Two stacked storage crates, a bit of old T-shirt as a wick, and a yoghurt pot as the reservoir inlet. I went away for nine days in August and the chard did not notice.\n\nWhat I would change: drill the overflow hole lower. A storm turned the bottom third into soup.',
        up: ['mara', 'priya', 'imke', 'theo', 'wren'],
        comments: [
          {
            by: 'imke',
            text: 'Does the wick get mouldy?',
            replies: [
              {
                by: 'otis',
                text: 'A little, by September. I swap it when I replant.',
                up: ['imke'],
              },
            ],
          },
          { by: 'mara', text: 'Pinning this in my head for spring.', up: ['otis'] },
        ],
      },
      {
        by: 'wren',
        title: 'What eats basil at night?',
        text: 'Holes every morning, no slugs, no caterpillars. I sat outside with a torch until one and saw nothing at all.',
        up: ['otis'],
        comments: [
          {
            by: 'priya',
            text: 'Earwigs. Put a rolled-up newspaper next to the pot and check inside it at breakfast.',
            up: ['wren', 'mara'],
          },
        ],
      },
    ],
  },
  {
    owner: 'theo',
    name: 'Slow Bikes',
    description: 'Upright, heavy, reliable. Rides where the average speed is embarrassing.',
    joined: ['mara', 'jonas', 'otis', 'wren'],
    threads: [
      {
        by: 'theo',
        title: 'The canal route is open again, including the bridge',
        text: 'They finished two weeks early. The new surface is packed gravel, fine on 40 mm tyres. The bakery at kilometre 18 still closes at one, so leave before ten.',
        up: ['jonas', 'otis', 'mara'],
        comments: [
          {
            by: 'jonas',
            text: 'Did they fix the tree root section after the lock?',
            replies: [
              {
                by: 'theo',
                text: 'They painted it yellow.',
                up: ['jonas', 'otis', 'wren'],
                replies: [{ by: 'jonas', text: 'So, no.', up: ['theo', 'otis'] }],
              },
            ],
          },
        ],
      },
      {
        by: 'otis',
        title: 'Three-speed hub slipping in second gear',
        text: 'Only under load, only when it is cold. The cable looks fine. Before I open the hub, is there anything simpler to check?',
        comments: [
          {
            by: 'theo',
            text: 'Indicator chain. Line the end up with the axle in second, by eye, through the hole in the nut. It is almost always that.',
            up: ['otis', 'jonas', 'wren'],
            replies: [
              {
                by: 'otis',
                text: 'It was that. Thank you, I had already ordered the tool.',
                up: ['theo'],
              },
            ],
          },
        ],
      },
      {
        by: 'jonas',
        title: 'Helmets with ear flaps are good, actually',
        text: 'I look like a retired pilot and I no longer have a headache when I arrive.',
        up: ['wren'],
        down: ['theo'],
      },
    ],
  },
  {
    owner: 'imke',
    name: 'Night Sky Log',
    description: 'What you saw, where you stood, how cold it was.',
    joined: ['jonas', 'priya', 'lena'],
    threads: [
      {
        by: 'imke',
        title: 'Orion through a gap in the clouds, eleven minutes',
        text: 'Field behind the water tower, minus two. The nebula was a clear smudge in 10x50 binoculars. Then the fog came back and that was the evening.',
        up: ['jonas', 'priya', 'lena'],
        comments: [
          {
            by: 'lena',
            text: 'I was at the same tower an hour later and saw the inside of a cloud.',
            up: ['imke', 'jonas'],
          },
          {
            by: 'jonas',
            text: 'Is 10x50 a good first pair? I keep reading that a telescope is a mistake to start with.',
            replies: [
              {
                by: 'imke',
                text: 'Yes to both. If your hands shake, 8x42 is easier to hold. Lie down, it helps more than a tripod.',
                up: ['jonas', 'lena', 'priya'],
              },
            ],
          },
        ],
      },
      {
        by: 'priya',
        title: 'Red torch recommendations?',
        text: 'My phone in red mode still wipes out my night vision. Looking for something dim that clips on.',
        up: ['imke'],
        comments: [
          {
            by: 'lena',
            text: 'Red nail varnish on a cheap keyring light. Two coats.',
            up: ['priya', 'imke', 'jonas'],
          },
        ],
      },
    ],
  },
  {
    owner: 'wren',
    name: 'Crumb & Crust',
    description: 'Bread that worked, and bread that became breadcrumbs.',
    joined: ['mara', 'imke', 'otis', 'jonas'],
    threads: [
      {
        by: 'imke',
        title: 'Rye keeps coming out like a brick',
        text: 'Whole rye, 80 percent hydration, 24 hours in the fridge. It tastes right and it could hold a door open. Where should I start?',
        up: ['otis', 'wren'],
        comments: [
          {
            by: 'wren',
            text: 'More water first. Whole rye wants 90 or more. It will feel wrong and look like cement. That is the correct feeling.',
            up: ['imke', 'otis', 'mara', 'jonas'],
          },
          { by: 'otis', text: 'And wait a day before cutting it. The crumb sets.', up: ['imke'] },
        ],
      },
      {
        by: 'jonas',
        title: 'Starter survived three weeks in a rucksack',
        text: 'Forgotten since the trip in November. Grey liquid on top, smelled like nail polish. Fed it twice and it doubled overnight.',
        up: ['wren', 'mara', 'imke', 'otis'],
      },
    ],
  },
  {
    owner: 'mara',
    name: 'Allotment 14',
    description: 'Rota, keys and shared costs for our plot. Just the four of us.',
    members: ['theo', 'priya', 'rngesus'],
    joined: ['theo', 'priya', 'rngesus'],
    threads: [
      {
        by: 'mara',
        title: 'Winter rota and who has the shed key',
        text: 'I have the key until Sunday, then it goes behind the loose brick. Priya takes the first half of January, Theo the second. Mostly it is checking that the fleece has not blown to the neighbours again.',
        up: ['theo', 'priya'],
        comments: [
          {
            by: 'priya',
            text: 'Fine for me. Can we agree which brick?',
            up: ['theo'],
            replies: [{ by: 'mara', text: 'Third row, left of the tap. It has moss on it.' }],
          },
        ],
      },
      {
        by: 'theo',
        title: 'Water bill: 31 each',
        text: 'Higher than last year because of the leak in July. I paid it, send me yours whenever.',
        up: ['mara'],
        comments: [{ by: 'priya', text: 'Sent. Thanks for sorting it out.', up: ['theo'] }],
      },
    ],
  },
  {
    owner: 'wren',
    name: 'Surprise for Imke',
    description: 'Planning the birthday on the 14th. Imke is not in here. Keep it that way.',
    members: ['jonas', 'theo'],
    joined: ['jonas'],
    threads: [
      {
        by: 'wren',
        title: 'The observatory said yes',
        text: 'We get the small dome from eight to eleven on the 14th. They need a headcount by the 5th. Cover story so far: dinner at mine.',
        up: ['jonas', 'theo'],
        comments: [
          {
            by: 'jonas',
            text: 'She asked me directly on Tuesday whether something was going on. I talked about gravel for five minutes.',
            up: ['wren', 'theo'],
            replies: [
              { by: 'theo', text: 'A subject you have no opinions on. She knows.', up: ['wren'] },
            ],
          },
          {
            by: 'wren',
            text: 'Cake: I am doing the rye joke. A doorstop with candles.',
            up: ['jonas', 'theo'],
          },
        ],
      },
    ],
  },
  {
    owner: 'rngesus',
    name: 'Tiny Tools',
    description: 'Small programs that do one job.',
    joined: ['jonas', 'priya', 'wren', 'otis'],
    threads: [
      {
        by: 'jonas',
        title: 'A script that renames scans by the date on them',
        text: 'It reads the first date it finds on the page and puts it in front of the file name. It is wrong about one time in twenty, always with parking tickets.',
        up: ['priya', 'wren', 'otis'],
        comments: [
          {
            by: 'priya',
            text: 'What does it do when there are two dates?',
            replies: [
              {
                by: 'jonas',
                text: 'Takes the older one. That is the parking ticket problem.',
                up: ['priya', 'otis'],
              },
            ],
          },
        ],
      },
      {
        by: 'wren',
        title: 'Smallest useful thing you have written?',
        text: 'Mine is four lines that beep when the oven timer page in my browser reaches zero.',
        up: ['jonas'],
        comments: [
          { by: 'otis', text: 'A shell alias that prints the bin collection day.', up: ['wren'] },
        ],
      },
    ],
  },
  {
    owner: 'rngesus',
    name: 'Back Room',
    description: 'A private circle to try things in: add someone, remove someone.',
    members: ['mara', 'jonas'],
    joined: ['mara', 'jonas'],
    threads: [
      {
        by: 'mara',
        title: 'Shared shopping list for the workshop',
        text: 'Sandpaper, wood glue, the good masking tape. Add yours below.',
        up: ['jonas'],
        comments: [{ by: 'jonas', text: 'Pencils. We are down to one.', up: ['mara'] }],
      },
    ],
  },
]
