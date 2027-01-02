const CAP_LABELS: Record<string, string> = {
  repos: 'repos',
  users: 'users',
  orgs: 'orgs',
  threads: 'threads',
  checks: 'checks',
  ci: 'ci',
  contents: 'contents',
  commits: 'commits',
  releases: 'releases',
  webhooks: 'webhooks',
  search: 'search',
  securityAlerts: 'security alerts',
  notifications: 'notifications',
  installations: 'installations',
}

const META_KEYS = new Set([
  'sources',
  'experimental',
  'eventKinds',
  'authKinds',
  'limits',
])

export interface CapGroup {
  key: string
  label: string
  enabled: string[]
}

export interface LimitFact {
  key: string
  label: string
  text: string
}

export interface CapabilitySummary {
  opsGroups: CapGroup[]
  notifications: CapGroup | null
  streamVerbs: string[]
  stream: boolean
  authKinds: string[]
  limits: LimitFact[]
}

function verbLevel(value: unknown): string | null {
  const leaves = typeof value === 'object' && value !== null
    ? Object.values(value)
    : [value]
  const levels = leaves.filter((leaf): leaf is string => typeof leaf === 'string' && leaf !== 'not_applicable')
  if (levels.length) {
    return levels.find(level => level !== 'native') ?? ''
  }
  return leaves.includes(true)
    ? ''
    : null
}

function activeVerbs(verbs: object): string[] {
  const result: string[] = []
  for (const [name, value] of Object.entries(verbs)) {
    const level = verbLevel(value)
    if (level !== null) {
      result.push(level
        ? `${name} (${level})`
        : name)
    }
  }
  return result
}

function formatLimit(key: string, value: number): string {
  if (!key.endsWith('Length')) {
    return String(value)
  }
  return value < 1024
    ? `${value} B`
    : `${+(value / 1024).toFixed(1)} KB`
}

export function summarizeCapabilities(capabilities: Record<string, unknown>): CapabilitySummary {
  const groups: CapGroup[] = []
  for (const [key, value] of Object.entries(capabilities)) {
    if (!META_KEYS.has(key) && typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const enabled = activeVerbs(value)
      if (enabled.length) {
        groups.push({ key, label: CAP_LABELS[key] ?? key, enabled })
      }
    }
  }
  const notifications = groups.find(group => group.key === 'notifications') ?? null
  const sources = capabilities.sources
  // todo(outslept): declutter this :/
  const streamVerbs = sources && typeof sources === 'object' && !Array.isArray(sources)
    ? activeVerbs(sources)
    : []
  const authKinds = Array.isArray(capabilities.authKinds)
    ? capabilities.authKinds.filter((kind): kind is string => typeof kind === 'string')
    : []
  const limitsValue = capabilities.limits
  const limits = limitsValue && typeof limitsValue === 'object' && !Array.isArray(limitsValue)
    ? Object.entries(limitsValue).flatMap(([key, value]) =>
        typeof value === 'number'
          ? [
              {
                key,
                label: key.replace(/([A-Z])/g, ' $1').toLowerCase(),
                text: formatLimit(key, value),
              },
            ]
          : [])
    : []
  return {
    opsGroups: groups.filter(group => group.key !== 'notifications'),
    notifications,
    streamVerbs,
    stream: streamVerbs.length > 0,
    authKinds,
    limits,
  }
}

export function supportBadge(value: boolean | string | undefined): 'ok' | 'warn' | 'off' {
  if (value === true) {
    return 'ok'
  }
  if (value === 'emulated') {
    return 'warn'
  }
  return 'off'
}
