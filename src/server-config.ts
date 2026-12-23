import { configureServerErrors } from '@solidjs/web'

import { logFailure } from './server/log.ts'

configureServerErrors({
  onError(error) {
    logFailure('A request failed', error)
  },
})
