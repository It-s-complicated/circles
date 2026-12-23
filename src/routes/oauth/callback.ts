import type { APIHandler } from 'filesystem-routing/api'

import { finishSignIn } from '@/server/auth/sign-in.ts'

export const GET: APIHandler = ({ request }) => finishSignIn(request)
