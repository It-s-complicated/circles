import { createDidResolver } from '@atproto-labs/did-resolver'
import { Client } from '@atproto/lex'
import { PasswordSession } from '@atproto/lex-password-session'
import type { SpaceClient } from '@atproto/lex-space'
import { listSpaces, MemberspacePolicyManager, SpaceManager, Spaces } from '@atproto/lex-space'

import * as de from '../src/lexicons/de.ts'
import * as garden from '../src/lexicons/garden.ts'
import type { Network } from '../src/network.ts'
import type { PersonName, SeedCircle } from '../src/world.ts'
import { devPassword, handleOf, peopleElsewhere } from '../src/world.ts'

// Opens what the seed made, as the people in it.

const circleSpace = de.einzelmensch.circles.circle
const { group } = garden.msg

const pdsOf = (network: Network, name: PersonName) =>
  peopleElsewhere.some((person) => person.name === name) ? network.second!.pdsUrl : network.pdsUrl

export const signIn = async (network: Network, name: PersonName) =>
  new Client(
    await PasswordSession.login({
      service: pdsOf(network, name),
      identifier: handleOf(name),
      password: devPassword,
    }),
  )

/** Without a resolver of its own, the SDK would ask the real PLC directory. */
export const localSpaces = (network: Network) =>
  new Spaces({
    safeFetch: fetch,
    didResolver: createDidResolver({
      plcDirectoryUrl: network.plcUrl,
      safeFetch: fetch,
    }),
  })

/** A private circle as its owner sees it. */
export async function openAsOwner(network: Network, circle: SeedCircle) {
  const owner = await signIn(network, circle.owner)
  const spaces = localSpaces(network)
  const listed = await owner.call(listSpaces, { spaceType: circleSpace.$spaceType })
  for (const { space: uri } of listed.spaces) {
    if (!uri.startsWith(`at:space/${owner.assertDid}/`)) continue
    const space = spaces.openSpace(circleSpace, uri, { agent: owner.agent })
    const own = await Array.fromAsync(space.records())
    const found = own.find(({ collection }) => collection === group.$type)
    if (!found || group.$parse(found.value).name !== circle.name) continue
    const manager = await SpaceManager.open(owner.agent, uri, {
      policies: [MemberspacePolicyManager],
    })
    return { space, manager, group: found }
  }
  throw new Error(`${circle.owner} doesn't own ${circle.name}`)
}

export const members = async ({ manager }: { manager: MemberspacePolicyManager }) =>
  (await Array.fromAsync(manager.members())).map(({ did }) => did)

/** Everything in a private circle, by collection and key. */
export async function recordsIn({
  space,
}: {
  space: SpaceClient
}): Promise<Record<string, unknown>> {
  const records: Record<string, unknown> = {}
  for await (const writer of space.writers()) {
    if (writer.$type !== 'com.atproto.space.defs#repoWrite') continue
    for await (const { collection, rkey, value } of space.records({ repo: writer.repo })) {
      records[`${writer.repo}/${collection}/${rkey}`] = value
    }
  }
  return records
}
