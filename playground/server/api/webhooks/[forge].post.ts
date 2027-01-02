import { errorBody, recordWebhookEvents, redactRaw, useForges } from '../../lib/forges'

export default defineEventHandler(async (event) => {
  const forge = getRouterParam(event, 'forge')
  if (!forge) {
    setResponseStatus(event, 400)
    return {
      error: { name: 'BadRequest', message: 'forge is required' },
    }
  }
  const provider = useForges().get(forge)
  if (!provider) {
    setResponseStatus(event, 404)
    return {
      error: { name: 'ProviderNotFound', message: `No ${forge} provider is configured` },
    }
  }
  try {
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(getRequestHeaders(event))) {
      if (typeof value === 'string') {
        headers[name] = value
      }
    }
    const raw = await readRawBody(event, false)
    const events = await provider.webhooks.ingest({
      headers,
      body: raw
        ? new Uint8Array(raw)
        : new Uint8Array(),
    })
    recordWebhookEvents(`${provider.forge}/${provider.instance}`, events)
    return redactRaw({ events })
  }
  catch (error) {
    const { status, body } = errorBody(error)
    setResponseStatus(event, status)
    return body
  }
})
