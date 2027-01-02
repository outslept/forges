import { runOperation, toQuery } from '../../../lib/operation'

export default defineEventHandler(async (event) => {
  const outcome = await runOperation(
    getRouterParam(event, 'forge'),
    getRouterParam(event, 'op'),
    toQuery(getQuery(event)),
    'read',
  )
  setResponseStatus(event, outcome.status)
  return outcome.body
})
