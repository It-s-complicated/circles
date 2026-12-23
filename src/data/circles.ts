import { formAction, query } from '@solidjs/router'

import * as api from './api.ts'

export type { Issues, ThreadView, Viewer } from './api.ts'

export const getViewer = query(api.loadViewer, 'viewer')
export const getFeed = query(api.loadFeed, 'feed')
export const getCircles = query(api.loadCircles, 'circles')
export const getCircle = query(api.loadCircle, 'circle')
export const getCircleThreads = query(api.loadCircleThreads, 'circle-threads')
export const getThread = query(api.loadThread, 'thread')
export const getMembers = query(api.loadMembers, 'members')

export const createCircle = formAction(api.submitCircle)
export const createThread = formAction(api.submitThread)
export const createComment = formAction(api.submitComment)
export const joinCircle = formAction(api.submitJoin)
export const addMember = formAction(api.submitMember)
export const removeMember = formAction(api.submitMemberRemoval)
