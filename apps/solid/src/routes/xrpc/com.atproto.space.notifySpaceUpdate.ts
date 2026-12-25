import type { APIHandler } from 'filesystem-routing/api'

import { receiveUpdate } from '@/server/index/updates.ts'

export const POST: APIHandler = ({ request }) => receiveUpdate(request)
