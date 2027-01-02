import { runOperation, toQuery } from '../../../lib/operation'

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => undefined)
  const args = body && typeof body === 'object' && 'args' in body
    ? body.args
    : body
  const query = toQuery(getQuery(event))
  Object.assign(query, toQuery(args))
  const outcome = await runOperation(
    getRouterParam(event, 'forge'),
    getRouterParam(event, 'op'),
    query,
    'write',
  )
  setResponseStatus(event, outcome.status)
  return outcome.body
})
