import { Effect } from 'effect'
import { Command, UiHttpApi } from 'effect/ui'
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
const membership = () => [GetSession, GetCircle, ListCircles, GetFeed]

export class CreateCircle extends UiHttpApi.CommandService<CreateCircle>()('circles/CreateCircle', {
  ...options,
  endpoint: 'create',
  invalidates: () => [GetSession, ListCircles],
}) {}

export class JoinCircle extends UiHttpApi.CommandService<JoinCircle>()('circles/JoinCircle', {
  ...options,
  endpoint: 'join',
  invalidates: membership,
}) {}

export class LeaveCircle extends UiHttpApi.CommandService<LeaveCircle>()('circles/LeaveCircle', {
  ...options,
  endpoint: 'leave',
  invalidates: membership,
}) {}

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

/**
 * Asks again for everything on screen, after a private circle stopped being
 * visible to this account. What it left on the page goes with the answers.
 */
export class RefetchAll extends Command.Service<RefetchAll>()('circles/RefetchAll', {
  invalidates: () => [GetFeed, ListCircles, GetCircle, GetCircleThreads, GetThread, ListMembers],
}) {
  static readonly layer = this.toLayer(() => Effect.void)
}

/** What to tell people when a request failed. */
export const failureText = (error: { readonly _tag: string }): string => {
  switch (error._tag) {
    case 'SignInRequired':
      return 'You were signed out. Sign in again, then retry.'
    case 'CircleNotFound':
    case 'ThreadNotFound':
      return "This isn't available any more."
    case 'NotCircleOwner':
      return 'Only the owner of a private circle can change its members.'
    case 'AccountNotFound':
      return 'No account has that name on this server.'
    case 'PdsUnavailable':
      return "The server that stores this didn't answer. Try again in a moment."
    default:
      return "That didn't work. Check your connection and try again."
  }
}
