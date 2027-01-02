import type { ForgesResponse, OpError, OpMeta, OpsResponse, SummaryResponse } from '#shared/types'
import type { CallResult, PlaygroundTab } from '~/types'

export interface BrowseContext {
  repoKey?: string
  threadKey?: string
}

export function useTab() {
  return useState<PlaygroundTab>('tab', () => 'overview')
}

export function useShowRaw() {
  return useState('show-raw', () => false)
}

export function useBrowseContext() {
  return useState<BrowseContext>('browse-context', () => ({}))
}

export function useForges() {
  const { data, refresh } = useFetch<ForgesResponse>('/api/forges', { key: 'forges' })
  const providers = computed(() => data.value?.providers ?? [])
  return { data, providers, refresh }
}

export function useSelectedProvider() {
  const { data, providers } = useForges()
  const storedKey = useState('provider-key', () => '')
  const providerKey = computed({
    get: () => storedKey.value || providers.value[0]?.key || '',
    set: (value: string) => {
      storedKey.value = value
    },
  })
  const provider = computed(() => providers.value.find(item => item.key === providerKey.value))
  return {
    data,
    providers,
    providerKey,
    provider,
  }
}

export function useOps() {
  const { data } = useFetch<OpsResponse>('/api/ops', { key: 'ops' })
  return computed<OpMeta[]>(() => data.value?.ops ?? [])
}

export function useSummary() {
  const showRaw = useShowRaw()
  const query = computed(() => (showRaw.value
    ? { raw: '1' }
    : {}))
  return useFetch<SummaryResponse>('/api/summary', { key: 'summary', query })
}

export function useCallOp() {
  const { provider } = useSelectedProvider()
  const showRaw = useShowRaw()

  async function callOp<T = unknown>(op: string, params: Record<string, string | undefined> = {}, write = false): Promise<CallResult<T>> {
    if (!provider.value) {
      return {
        ok: false,
        error: { name: 'NoProvider', message: 'No provider selected' },
      }
    }
    const query: Record<string, string> = {}
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        query[key] = value
      }
    }
    if (showRaw.value) {
      query.raw = '1'
    }
    const search = new URLSearchParams(query).toString()
    try {
      const url = `/api/${provider.value.forge}/op/${op}`
      const response = write
        ? await $fetch<{ result: T, ms?: number }>(url, {
            method: 'POST',
            body: { args: query },
          })
        : await $fetch<{ result: T, ms?: number }>(`${url}${search
            ? `?${search}`
            : ''}`)
      return { ok: true, result: response.result, ms: response.ms }
    }
    catch (error: unknown) {
      const failure = error as { data?: { error?: OpError, ms?: number }, message?: string }
      return {
        ok: false,
        error: failure.data?.error ?? { name: 'RequestError', message: failure.message ?? String(error) },
        ms: failure.data?.ms,
      }
    }
  }

  function supports(op: string): boolean {
    return provider.value?.ops.includes(op) ?? false
  }

  return { callOp, supports, provider }
}
