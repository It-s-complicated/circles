import type { APIHandler } from 'filesystem-routing/api'

import { confirmRegistration } from '@/server/index/updates.ts'

export const POST: APIHandler = ({ request }) => confirmRegistration(request)
