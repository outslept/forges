import type { OpError } from '#shared/types'

export type PlaygroundTab = 'overview' | 'browse' | 'explorer' | 'capabilities'

export interface ExplorerRequest {
  op: string
  params: Record<string, string | undefined>
  seq: number
}

export type CallResult<T = unknown>
  = | { ok: true, result: T, ms?: number }
    | { ok: false, error: OpError, ms?: number }
