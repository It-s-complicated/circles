import { UiHttpApi } from 'effect/ui'
import { Api } from '#domain/Api'
import { ApiClient } from './ApiClient.ts'

/**
 * Nothing is kept once it's off screen. Someone removed from a private circle
 * would otherwise still see it on the way back, until the refetch says no. An
 * open page asks again every minute, so it follows changes of access too.
 */
const options = {
  api: Api,
  client: ApiClient,
  group: 'circles',
  staleTime: 0,
  idleTimeToLive: 0,
  refetchInterval: '1 minute',
} as const

export class GetSession extends UiHttpApi.QueryService<GetSession>()('circles/GetSession', {
  ...options,
  endpoint: 'session',
}) {}

export class GetFeed extends UiHttpApi.QueryService<GetFeed>()('circles/GetFeed', {
  ...options,
  endpoint: 'feed',
}) {}

export class ListCircles extends UiHttpApi.QueryService<ListCircles>()('circles/ListCircles', {
  ...options,
  endpoint: 'list',
}) {}

export class GetCircle extends UiHttpApi.QueryService<GetCircle>()('circles/GetCircle', {
  ...options,
  endpoint: 'get',
}) {}

export class GetCircleThreads extends UiHttpApi.QueryService<GetCircleThreads>()(
  'circles/GetCircleThreads',
  { ...options, endpoint: 'threads' },
) {}

export class GetThread extends UiHttpApi.QueryService<GetThread>()('circles/GetThread', {
  ...options,
  endpoint: 'thread',
}) {}

export class ListMembers extends UiHttpApi.QueryService<ListMembers>()('circles/ListMembers', {
  ...options,
  endpoint: 'members',
}) {}
