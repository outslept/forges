import type { ErrorInfo } from './forges'
import type { Query } from './ops'
import { errorBody, redactRaw, useForges } from './forges'
import { decorateKeys, OpInputError, opsByName, toPlainJson } from './ops'

export type OperationBody
  = | { ok: true, op: string, ms: number, result: unknown }
    | { error: ErrorInfo, ms: number }

export interface OperationOutcome {
  status: number
  body: OperationBody
}

export function toQuery(raw: unknown): Query {
  const query: Query = {}
  if (!raw || typeof raw !== 'object') {
    return query
  }
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      query[key] = value
    }
    else if (typeof value === 'number' || typeof value === 'boolean') {
      query[key] = String(value)
    }
  }
  return query
}

export async function runOperation(
  forgeName: string | undefined,
  opName: string | undefined,
  query: Query,
  method: 'read' | 'write' = 'read',
): Promise<OperationOutcome> {
  if (!forgeName) {
    return {
      status: 400,
      body: {
        error: { name: 'BadRequest', message: 'forge is required' },
        ms: 0,
      },
    }
  }
  const provider = useForges().get(forgeName)
  if (!provider) {
    return {
      status: 404,
      body: {
        error: { name: 'ProviderNotFound', message: `No ${forgeName} provider is configured` },
        ms: 0,
      },
    }
  }
  const op = opName
    ? opsByName.get(opName)
    : undefined
  if (!op) {
    return {
      status: 404,
      body: {
        error: { name: 'UnknownOperation', message: `Unknown operation ${opName ?? ''}` },
        ms: 0,
      },
    }
  }
  if (Boolean(op.write) !== (method === 'write')) {
    return {
      status: 405,
      body: {
        error: {
          name: 'MethodNotAllowed',
          message: op.write
            ? `${op.name} is a write operation, use POST`
            : `${op.name} is a read operation, use GET`,
        },
        ms: 0,
      },
    }
  }
  const started = Date.now()
  try {
    const result = await op.run(provider, query)
    const plain = decorateKeys(toPlainJson(result))
    return {
      status: 200,
      body: {
        ok: true,
        op: op.name,
        ms: Date.now() - started,
        result: query.raw === '1'
          ? plain
          : redactRaw(plain),
      },
    }
  }
  catch (error) {
    if (error instanceof OpInputError) {
      return {
        status: 400,
        body: {
          error: { name: 'InputError', message: error.message },
          ms: Date.now() - started,
        },
      }
    }
    const { status, body } = errorBody(error)
    return {
      status,
      body: { ...body, ms: Date.now() - started },
    }
  }
}
