import { errorBody, redactRaw, useForges } from '../../lib/forges'

export default defineEventHandler(async (event) => {
  const forge = getRouterParam(event, 'forge')
  if (!forge) {
    setResponseStatus(event, 400)
    return {
      error: { name: 'BadRequest', message: 'forge is required' },
    }
  }
  const provider = useForges().get(forge)
  if (!provider?.can('sources.stream')) {
    setResponseStatus(event, 404)
    return {
      error: { name: 'ProviderNotFound', message: `No ${forge} provider with a live feed is configured` },
    }
  }

  const res = event.node.res
  const controller = new AbortController()
  event.node.req.on('close', () => controller.abort())

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    'connection': 'keep-alive',
    'x-accel-buffering': 'no',
  })
  res.flushHeaders()
  res.write(': connected\n\n')

  const write = (chunk: string) => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(chunk)
    }
  }

  try {
    const items = provider.sources.stream({
      cursor: getHeader(event, 'last-event-id') ?? undefined,
      signal: controller.signal,
    })
    for await (const value of items) {
      if (controller.signal.aborted) {
        break
      }
      write(`id: ${value.cursor}\nevent: event\ndata: ${JSON.stringify(redactRaw(value))}\n\n`)
    }
  }
  catch (error) {
    if (!controller.signal.aborted) {
      write(`event: error\ndata: ${JSON.stringify(errorBody(error).body)}\n\n`)
    }
  }
  finally {
    if (!res.writableEnded) {
      res.end()
    }
  }
})
