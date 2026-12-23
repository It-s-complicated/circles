import { createFlightDataCollector } from '@solidjs/router/server'
import { configureServerFunctionsServer } from '@solidjs/web/server-functions/server'

import { Router } from './router.ts'

// Lets a change carry the refreshed page data in its own response.
configureServerFunctionsServer({
  collectFlightData: createFlightDataCollector(Router),
})
