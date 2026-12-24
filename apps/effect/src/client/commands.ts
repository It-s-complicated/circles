import { UiHttpApi } from 'effect/ui'
import { Api } from '#domain/Api'
import { ApiClient } from './ApiClient.ts'
import {
  GetCircle,
  GetCircleThreads,
  GetFeed,
  GetSession,
  GetThread,
  ListCircles,
  ListMembers,
} from './queries.ts'

const options = { api: Api, client: ApiClient, group: 'circles' } as const
const follows = () => [GetSession, GetCircle, ListCircles, GetFeed]

export class CreateCircle extends UiHttpApi.CommandService<CreateCircle>()('circles/CreateCircle', {
  ...options,
  endpoint: 'create',
  invalidates: () => [GetSession, ListCircles],
}) {}

export class FollowCircle extends UiHttpApi.CommandService<FollowCircle>()('circles/FollowCircle', {
  ...options,
  endpoint: 'follow',
  invalidates: follows,
}) {}

export class UnfollowCircle extends UiHttpApi.CommandService<UnfollowCircle>()(
  'circles/UnfollowCircle',
  {
    ...options,
    endpoint: 'unfollow',
    invalidates: follows,
  },
) {}

export class CreateThread extends UiHttpApi.CommandService<CreateThread>()('circles/CreateThread', {
  ...options,
  endpoint: 'createThread',
  invalidates: () => [GetCircleThreads, GetFeed],
}) {}

export class AddComment extends UiHttpApi.CommandService<AddComment>()('circles/AddComment', {
  ...options,
  endpoint: 'comment',
  invalidates: () => [GetThread],
}) {}

export class Moderate extends UiHttpApi.CommandService<Moderate>()('circles/Moderate', {
  ...options,
  endpoint: 'moderate',
  invalidates: () => [GetThread, GetCircleThreads, GetFeed, GetCircle, ListCircles],
}) {}

/** Lists aren't refetched, so a vote never reorders what someone is reading. */
export class Vote extends UiHttpApi.CommandService<Vote>()('circles/Vote', {
  ...options,
  endpoint: 'vote',
  // Clicking twice quickly ends on the last click.
  mode: 'queue',
}) {}

export class AddMember extends UiHttpApi.CommandService<AddMember>()('circles/AddMember', {
  ...options,
  endpoint: 'addMember',
  invalidates: () => [ListMembers, GetCircle],
}) {}

export class RemoveMember extends UiHttpApi.CommandService<RemoveMember>()('circles/RemoveMember', {
  ...options,
  endpoint: 'removeMember',
  invalidates: () => [ListMembers, GetCircle],
}) {}

/** What to tell people when a request failed. */
export const failureText = (error: { readonly _tag: string }): string => {
  switch (error._tag) {
    case 'SignInRequired':
      return 'You were signed out. Sign in again, then retry.'
    case 'CircleNotFound':
    case 'ThreadNotFound':
      return "This isn't available any more."
    case 'NotCircleOwner':
      return "Only the circle's owner can do that."
    case 'ThreadLocked':
      return 'This thread is locked.'
    case 'AccountNotFound':
      return 'No account has that name on this server.'
    case 'PdsUnavailable':
      return "The server that stores this didn't answer. Try again in a moment."
    default:
      return "That didn't work. Check your connection and try again."
  }
}
