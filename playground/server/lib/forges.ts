import type { ForgeEvent, ForgeProvider, Forges } from 'forges'
import process from 'node:process'
import { createForges, ForgeApiError, ForgeError, RateLimitedError, ReadOnlyError, UnsupportedOperationError, WebhookVerificationError } from 'forges'
import { providersFromEnv } from 'forges/env'

let forges: Forges | undefined
const demoRepos = new Map<ForgeProvider, { owner: string, name: string }>()

export function useForges(): Forges {
  if (!forges) {
    const providers = providersFromEnv(process.env).flatMap((entry) => {
      if (!entry.provider) {
        return []
      }
      if (entry.demoRepo) {
        demoRepos.set(entry.provider, entry.demoRepo)
      }
      return [entry.provider]
    })
    forges = createForges(providers)
  }
  return forges
}

export function demoRepo(provider: ForgeProvider): { owner: string, name: string } | undefined {
  useForges()
  return demoRepos.get(provider)
}

export function skippedProviders(): Array<{ forge: string, suffix: string, reason: string }> {
  return providersFromEnv(process.env).flatMap(entry => entry.skipped
    ? [
        { forge: entry.forge, suffix: entry.suffix, reason: entry.skipped },
      ]
    : [])
}

const recent = new Map<string, ForgeEvent[]>()

export function recordWebhookEvents(key: string, events: ForgeEvent[]): void {
  recent.set(key, [
    ...events,
    ...recent.get(key) ?? [],
  ].slice(0, 10))
}

export function webhookEvents(key: string): ForgeEvent[] {
  return recent.get(key) ?? []
}

export function redactRaw<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (key, item) => key === 'raw' && item !== undefined
    ? '[redacted]'
    : item) as T
}

export interface ErrorInfo {
  name: string
  message: string

  status?: number
}

export function errorBody(error: unknown): { status: number, body: { error: ErrorInfo } } {
  if (!(error instanceof ForgeError)) {
    return {
      status: 500,
      body: {
        error: { name: 'InternalError', message: 'Internal error' },
      },
    }
  }
  const info: ErrorInfo = {
    name: error.name,
    message: error.message,
    ...error instanceof ForgeApiError
      ? { status: error.status }
      : {},
  }
  const status = error instanceof RateLimitedError
    ? 429
    : error instanceof WebhookVerificationError
      ? 401
      : error instanceof ReadOnlyError
        ? 403
        : error instanceof UnsupportedOperationError
          ? 501
          : error instanceof ForgeApiError && error.status >= 400 && error.status < 500
            ? error.status
            : 502
  return {
    status,
    body: { error: info },
  }
}
