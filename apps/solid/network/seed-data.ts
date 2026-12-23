import type { DatetimeString } from '@atproto/lex'

/** Fictional people and conversations for the local network. Nothing here refers to real accounts. */

/** Every seeded account uses it. It is printed in the README, so never reuse it. */
export const SEED_PASSWORD = 'circles-dev'

export const SEED_USERS = [
  /** For whoever runs this: see VISITOR. */
  'rngesus',
  'odessa',
  'milo',
  'juno',
  'tobias',
  'wren',
  'priya',
  'hal',
  /** Belongs to no private circle: sign in as Petra to see what an outsider sees. */
  'petra',
] as const

export type SeedUser = (typeof SEED_USERS)[number]

/**
 * The account to try everything with. It owns and joined circles, but the seed
 * never posts or votes in its name: those are up to whoever uses it.
 */
export const VISITOR: SeedUser = 'rngesus'

export type SeedPost = {
  author: SeedUser
  text: string
  /** 0 to 1: how likely the others are to vote it up. */
  appeal?: number
  /** Taken down by the circle's owner. */
  hidden?: boolean
  replies?: SeedPost[]
}

export type SeedThread = {
  author: SeedUser
  title: string
  text: string
  /** When it was posted, in UTC. Replies follow at a steady pace. */
  at: DatetimeString
  appeal?: number
  pinned?: boolean
  locked?: boolean
  replies?: SeedPost[]
}

export type SeedCircle = {
  owner: SeedUser
  name: string
  description: string
  createdAt: DatetimeString
  private: boolean
  /** Everyone who joined, besides the owner. In a private circle, also the member list. */
  members: SeedUser[]
  threads: SeedThread[]
}

export const SEED_CIRCLES: SeedCircle[] = [
  {
    owner: 'juno',
    name: 'Night Sky Watchers',
    description:
      'Naked eyes, binoculars, homemade telescopes. Post what you saw, where you stood and how cold it was.',
    createdAt: '2026-10-02T18:00:00.000Z',
    private: false,
    members: ['odessa', 'milo', 'wren', 'priya', 'petra'],
    threads: [
      {
        author: 'juno',
        title: 'Start here: how we write observation notes',
        text: 'Three things make a note useful to someone else: the time (with your time zone), what you looked through, and how dark your sky was. Sketches are welcome, and so are failures. "Clouds, went home" is a real observation.',
        at: '2026-10-02T18:30:00.000Z',
        appeal: 0.9,
        pinned: true,
        replies: [
          {
            author: 'wren',
            text: 'Could we add the moon phase? Half of my "bad sky" nights turned out to be a bright moon.',
            appeal: 0.8,
            replies: [{ author: 'juno', text: 'Good call. Consider it line four.' }],
          },
        ],
      },
      {
        author: 'petra',
        title: 'Saw the Geminids from a supermarket car park, no regrets',
        text: 'I had forty minutes between the late shift and the last bus, so I lay down on the empty trolley bay and looked up. Eleven meteors, two of them bright enough to make me say something out loud. The security guard came over to check on me and stayed for the last three.',
        at: '2026-12-14T23:50:00.000Z',
        appeal: 1,
        replies: [
          {
            author: 'milo',
            text: 'The guard staying is the best part of this.',
            appeal: 0.9,
            replies: [
              {
                author: 'petra',
                text: 'He asked if there was "a schedule". I said roughly one every four minutes and he nodded as if that was reasonable.',
                appeal: 1,
                replies: [
                  {
                    author: 'odessa',
                    text: 'Honestly a better service than the bus.',
                    appeal: 0.8,
                    replies: [{ author: 'petra', text: 'The bus was late, too. I got two more.' }],
                  },
                ],
              },
            ],
          },
          {
            author: 'priya',
            text: 'Eleven in forty minutes under car park lights is a good count. Did you put the lamps behind you?',
            replies: [
              {
                author: 'petra',
                text: 'I used the recycling containers as a wall. Smelled terrible, worked well.',
              },
            ],
          },
          {
            author: 'hal',
            text: 'Meteors are just gravel with good publicity.',
            appeal: 0.15,
            replies: [{ author: 'wren', text: 'So is most jewellery, Hal.', appeal: 0.9 }],
          },
        ],
      },
      {
        author: 'milo',
        title: 'Which binoculars would you hand to a ten-year-old?',
        text: 'My niece has asked for "the kind that shows Saturn". I have explained about rings and magnification and she has explained about birthdays. What survives being dropped down a flight of stairs?',
        at: '2026-12-18T16:20:00.000Z',
        appeal: 0.6,
        replies: [
          {
            author: 'juno',
            text: "Something 7x35 and rubber-coated. Lower magnification means less wobble, and she will find things instead of losing them. Saturn needs a telescope, but Jupiter's moons will do as a first miracle.",
            appeal: 0.9,
            replies: [
              {
                author: 'milo',
                text: '"First miracle" is going on the birthday card.',
                appeal: 0.7,
              },
            ],
          },
          { author: 'wren', text: 'Whatever you buy, buy the neck strap first.' },
        ],
      },
      {
        author: 'priya',
        title: 'Planning a dark-sky weekend in January, need two more drivers',
        text: 'New moon falls on a weekend and I have the keys to a hut with a stove, eight bunks and no phone signal. We need two more cars. Bring a sleeping bag that you trust.',
        at: '2026-12-21T09:10:00.000Z',
        appeal: 0.7,
        replies: [
          {
            author: 'odessa',
            text: 'I can drive and I will bring soup in quantities that alarm people.',
            appeal: 0.8,
          },
        ],
      },
    ],
  },
  {
    owner: 'wren',
    name: 'Tiny Balconies',
    description:
      'Growing things on four square metres or less. Wind is the enemy, buckets are the answer.',
    createdAt: '2026-10-05T09:00:00.000Z',
    private: false,
    members: ['odessa', 'petra', 'priya', 'tobias'],
    threads: [
      {
        author: 'wren',
        title: 'My chard survived the first frost and now I feel responsible for it',
        text: 'Everything else gave up in November. The chard is standing there in the rain like it is waiting for instructions. Do I cover it, eat it or just nod at it in the mornings?',
        at: '2026-12-10T07:40:00.000Z',
        appeal: 0.85,
        replies: [
          {
            author: 'odessa',
            text: 'Eat the outer leaves, leave the heart. It will keep going until spring out of spite.',
            appeal: 0.9,
            replies: [
              { author: 'wren', text: 'Spite I can work with.', appeal: 0.8 },
              {
                author: 'priya',
                text: 'This is also how my grandmother described marriage.',
                appeal: 0.95,
              },
            ],
          },
          {
            author: 'tobias',
            text: 'A bubble-wrap jacket around the pot matters more than anything over the leaves. Roots freeze first on a balcony.',
          },
        ],
      },
      {
        author: 'petra',
        title: 'North-facing, third floor, constant wind: is anything edible realistic?',
        text: 'I get about two hours of light in summer. The previous tenant left a dead rosemary and a note saying "good luck". I would settle for mint, but I would like to dream bigger.',
        at: '2026-12-19T12:05:00.000Z',
        appeal: 0.6,
        replies: [
          {
            author: 'wren',
            text: "Sorrel, chives, parsley, lamb's lettuce. All of them sulk in full sun anyway. Skip tomatoes, they will only hurt you.",
            appeal: 0.9,
          },
          {
            author: 'priya',
            text: 'Fix the wind before the light. Two metres of reed screen on the west side changed everything for me.',
            replies: [
              { author: 'petra', text: 'Screen ordered. The note is staying up as a warning.' },
            ],
          },
        ],
      },
      {
        author: 'tobias',
        title: 'A bucket waters my beans while I am away: drawing and parts list',
        text: 'One 10 litre bucket on a shelf, one metre of cotton rope, one very patient pot below it. The rope wicks water down at roughly a glass a day. I left for twelve days and came back to beans that had not noticed.',
        at: '2026-12-05T17:30:00.000Z',
        appeal: 0.75,
        replies: [
          {
            author: 'petra',
            text: 'Does the rope go mouldy?',
            replies: [
              {
                author: 'tobias',
                text: 'After a season, yes. Rope is cheap, so I treat it as a consumable.',
              },
            ],
          },
        ],
      },
    ],
  },
  {
    owner: 'tobias',
    name: "Repair, Don't Replace",
    description:
      'Toasters, zips, chairs, radios. Show the fault, show the fix, and tell us what you broke on the way.',
    createdAt: '2026-10-09T14:00:00.000Z',
    private: false,
    members: ['hal', 'milo', 'juno', 'wren'],
    threads: [
      {
        author: 'hal',
        title: 'The kettle was not broken. The kettle was never broken.',
        text: 'Two evenings, a multimeter and one small burn later: the socket was switched off. I am posting this so that at least one of you checks first.',
        at: '2026-12-16T20:15:00.000Z',
        appeal: 0.95,
        replies: [
          {
            author: 'tobias',
            text: 'Step zero of every repair guide, and nobody has ever read step zero.',
            appeal: 0.9,
            replies: [
              { author: 'hal', text: 'I wrote a step zero once. I did not read it.', appeal: 1 },
            ],
          },
          {
            author: 'juno',
            text: 'How is the burn?',
            replies: [{ author: 'hal', text: 'Instructive.', appeal: 0.8 }],
          },
        ],
      },
      {
        author: 'milo',
        title: 'Stripped screw in a beech chair, wood glue and toothpicks: does it hold?',
        text: 'The trick is all over the place: fill the hole with glue and toothpicks, let it dry, screw back in. It feels like a joke. This is a chair a large uncle will sit on at New Year.',
        at: '2026-12-20T10:45:00.000Z',
        appeal: 0.5,
        replies: [
          {
            author: 'tobias',
            text: 'For a hinge, yes. For a chair with an uncle on it, drill it out and glue in a proper dowel. Twenty minutes more, and it is stronger than before.',
            appeal: 0.95,
            replies: [
              {
                author: 'milo',
                text: 'Dowel it is. The uncle thanks you, although he will never know.',
                replies: [{ author: 'wren', text: 'Please report back on 1 January.' }],
              },
            ],
          },
          { author: 'hal', text: 'Buy a new chair.', appeal: 0.05, hidden: true },
        ],
      },
      {
        author: 'juno',
        title: 'Zip pulls: stop throwing away jackets',
        text: 'If the slider runs but the teeth do not close, the slider is worn, not the zip. Squeeze both sides of it very gently with pliers, a quarter of a millimetre at a time. This has saved four jackets and one tent in my household.',
        at: '2026-12-08T08:20:00.000Z',
        appeal: 0.8,
      },
    ],
  },
  {
    owner: 'milo',
    name: 'Slow Trains',
    description:
      'For people who pick the route with more stops. Timetables, window seats and station bakeries.',
    createdAt: '2026-11-01T11:00:00.000Z',
    private: false,
    members: ['petra', 'hal'],
    threads: [
      {
        author: 'milo',
        title: 'Eleven stops for eighty kilometres, and I would do it again',
        text: 'The express takes fifty minutes. The slow one takes two hours and ten, stops at a level crossing for no reason anyone could name, and the conductor knew the name of the dog in seat 14.',
        at: '2026-12-12T13:00:00.000Z',
        appeal: 0.7,
        replies: [
          {
            author: 'petra',
            text: 'What was the name of the dog?',
            appeal: 0.9,
            replies: [{ author: 'milo', text: 'Kevin.', appeal: 1 }],
          },
        ],
      },
      {
        author: 'hal',
        title: 'Rule proposal: no laptops at the window',
        text: 'If you want to look at a spreadsheet, the aisle has the same spreadsheets. Discuss.',
        at: '2026-12-17T18:30:00.000Z',
        appeal: 0.35,
        locked: true,
        replies: [
          {
            author: 'milo',
            text: 'I agree in spirit. I am locking this before we end up with a seating committee.',
            appeal: 0.6,
          },
        ],
      },
    ],
  },
  {
    owner: 'odessa',
    name: 'Maple Street Supper Club',
    description: 'Our table, our recipes, our grudges about cumin. Members only.',
    createdAt: '2026-10-12T17:00:00.000Z',
    private: true,
    members: ['milo', 'juno', 'wren', 'rngesus'],
    threads: [
      {
        author: 'odessa',
        title: 'January menu: who brings what',
        text: "The 9th, seven o'clock, my place. I am doing the braise. I need one starter, one pudding and somebody who will be honest about the wine before we pour it.",
        at: '2026-12-20T18:00:00.000Z',
        appeal: 0.8,
        replies: [
          {
            author: 'juno',
            text: 'Pudding is mine. Pears, and I will say no more.',
            appeal: 0.9,
            replies: [
              {
                author: 'milo',
                text: 'Last time you said no more, it was on fire.',
                appeal: 1,
                replies: [{ author: 'juno', text: 'Briefly. And on purpose.', appeal: 0.9 }],
              },
            ],
          },
          {
            author: 'wren',
            text: 'Starter: something green from the balcony. If the chard forgives me.',
          },
        ],
      },
      {
        author: 'milo',
        title: 'We owe the downstairs neighbours an apology and probably a cake',
        text: 'It was the chairs, not the singing. They have been very polite about it, which is worse. Suggestions for a cake that says "we have bought felt pads"?',
        at: '2026-12-13T09:30:00.000Z',
        appeal: 0.9,
        replies: [
          {
            author: 'odessa',
            text: 'Lemon. Nobody has ever stayed angry through a lemon cake.',
            appeal: 0.8,
          },
          { author: 'wren', text: 'Put the felt pads on the cake.', appeal: 0.95 },
        ],
      },
    ],
  },
  {
    owner: 'tobias',
    name: 'The Velvet Kazoos',
    description:
      'Rehearsals, set lists and transport. What happens in the garage stays in the garage.',
    createdAt: '2026-11-08T19:00:00.000Z',
    private: true,
    members: ['priya', 'hal', 'milo'],
    threads: [
      {
        author: 'priya',
        title: 'Set list for the 17th: we cannot open with the slow one again',
        text: 'Last time, three people thought we were tuning. I propose the fast one, the one in 7/8, then the slow one once they trust us.',
        at: '2026-12-15T21:00:00.000Z',
        appeal: 0.8,
        replies: [
          {
            author: 'hal',
            text: 'Nobody has ever trusted us.',
            appeal: 0.9,
            replies: [
              {
                author: 'tobias',
                text: 'The man with the hat trusted us.',
                appeal: 0.9,
                replies: [{ author: 'priya', text: 'The man with the hat was asleep.', appeal: 1 }],
              },
            ],
          },
          {
            author: 'milo',
            text: 'Seconding the 7/8 one. I have finally learned to count to seven.',
          },
        ],
      },
      {
        author: 'tobias',
        title: 'Van is booked, garage is free from six',
        text: 'Please bring your own cables this time. I have labelled mine and I will know.',
        at: '2026-12-21T16:10:00.000Z',
        appeal: 0.5,
      },
    ],
  },
  {
    owner: 'rngesus',
    name: 'Pocket Projects',
    description: 'Small things people are making, finished or not.',
    createdAt: '2026-12-02T18:00:00.000Z',
    private: false,
    members: ['hal', 'priya', 'wren', 'petra'],
    threads: [
      {
        author: 'priya',
        title: 'A lamp that only turns on when you put a book down',
        text: 'There is a scale under the coaster. If the book is too light, no lamp. Poetry does not work yet.',
        at: '2026-12-10T20:15:00.000Z',
        appeal: 0.9,
        replies: [
          {
            author: 'hal',
            text: 'Could it be generous and count the poems instead of the grams?',
            appeal: 0.8,
            replies: [{ author: 'priya', text: 'Version two. Version two is always poetry.' }],
          },
          { author: 'petra', text: 'I would like one for my phone, but the other way round.' },
        ],
      },
      {
        author: 'wren',
        title: 'Seed packets folded from old train timetables',
        text: 'The paper is thin enough to fold and thick enough to survive a pocket. My radishes now leave at 14:32 from platform 3.',
        at: '2026-12-18T09:40:00.000Z',
        appeal: 0.85,
        replies: [
          { author: 'petra', text: 'Do the late ones germinate later?', appeal: 0.95 },
          { author: 'hal', text: 'Please share the folding pattern.' },
        ],
      },
    ],
  },
  {
    owner: 'rngesus',
    name: 'The Back Room',
    description: 'A private circle for trying things out: only its members can see that it exists.',
    createdAt: '2026-12-04T18:00:00.000Z',
    private: true,
    members: ['juno', 'hal', 'priya'],
    threads: [
      {
        author: 'juno',
        title: 'Who brings what on the 30th?',
        text: 'I have the big table and four chairs. That leaves everything that is not a table or four chairs.',
        at: '2026-12-19T17:20:00.000Z',
        appeal: 0.7,
        replies: [
          {
            author: 'hal',
            text: 'Three folding chairs, one of them trustworthy.',
            appeal: 0.8,
            replies: [{ author: 'juno', text: 'Label it, please.', appeal: 0.7 }],
          },
          { author: 'priya', text: 'Soup. A quantity of soup.', appeal: 0.9 },
        ],
      },
    ],
  },
]
