import type { ForgesResponse } from '#shared/types'
import { demoRepo, skippedProviders, useForges } from './forges'
import { ops } from './ops'

function flattenCapabilities(capabilities: Record<string, unknown>): Array<{ verb: string, support: boolean | string }> {
  const verbs: Array<{ verb: string, support: boolean | string }> = []
  const walk = (value: unknown, path: string) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
        walk(nested, path
          ? `${path}.${key}`
          : key)
      }
    }
    else if (typeof value === 'boolean' || typeof value === 'string') {
      verbs.push({ verb: path, support: value })
    }
  }
  walk(capabilities, '')
  return verbs
}

export function listProviders(): ForgesResponse {
  const providers = useForges().providers.map((provider) => {
    const supports = (verb: string): boolean => {
      try {
        return provider.can(verb as never)
      }
      catch {
        return verb.startsWith('provider.')
      }
    }
    const demo = demoRepo(provider)
    return {
      key: `${provider.forge}/${provider.instance}`,
      forge: provider.forge,
      instance: provider.instance,
      baseUrl: provider.baseUrl,
      authKind: provider.authKind,
      demoRepo: demo
        ? `${demo.owner}/${demo.name}`
        : undefined,
      ops: ops.filter(op => supports(op.name)).map(op => op.name),
      verbs: flattenCapabilities({ ...provider.capabilities }),
      capabilities: { ...provider.capabilities },
    }
  })
  return {
    providers,
    skipped: skippedProviders(),
  }
}
