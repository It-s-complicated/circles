import { createFlightDataCollector } from '@solidjs/router/server'
import { configureServerErrors } from '@solidjs/web'
import { configureServerFunctionsServer } from '@solidjs/web/server-functions/server'

import { Router } from './router.ts'
import { logFailure } from './server/log.ts'
import { currentAccess } from './server/request.ts'

const collectPageData = createFlightDataCollector(Router)

configureServerFunctionsServer({
  // Lets a change carry the refreshed page data in its own response.
  async collectFlightData(event, outcome) {
    currentAccess().recheck()
    return collectPageData(event, outcome)
  },
})

configureServerErrors({
  onError(error) {
    logFailure('A request failed', error)
  },
})
