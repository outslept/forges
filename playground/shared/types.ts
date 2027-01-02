export interface SkippedProvider {
  forge: string
  suffix: string
  reason: string
}

export interface SummaryThread {
  key: string
  title: string
  reason?: string
  state?: string
  updatedAt?: string
  raw?: unknown
}

export interface SummaryCheck {
  name: string
  state: string
  url?: string
  raw?: unknown
}

export interface SummaryAlert {
  ref: { id: string }
  kind: string
  severity: string
  title: string
  url?: string
}

export interface SummaryWebhookEvent {
  kind: string
  summary?: string
  occurredAt: string
  raw?: unknown
}

export interface SummaryProvider {
  key: string
  forge: string
  instance: string
  repo?: string
  capabilities: Record<string, unknown> & { experimental?: boolean }
  latest?: {
    type: 'notifications' | 'threads' | 'none'
    repo?: string
    items: SummaryThread[]
    warnings: Array<{ code: string, message: string }>
  }
  errors: Array<{ name: string, message: string }>
  checks?: {
    title: string
    summary?: { state: string, total?: number, failed?: number }
    items: SummaryCheck[]
  }
  release?: {
    tag: string
    name?: string
    publishedAt?: string
    url?: string
    assets?: Array<{ name: string }>
  }
  alerts?: { items: SummaryAlert[], warnings: Array<{ code: string, message: string }> }
  webhooks: SummaryWebhookEvent[]
  stream: boolean
}

export interface SummaryResponse {
  providers: SummaryProvider[]
  skipped: SkippedProvider[]
}

export interface ForgeProviderInfo {
  key: string
  forge: string
  instance: string
  baseUrl?: string
  authKind: string
  demoRepo?: string
  ops: string[]
  verbs: Array<{ verb: string, support: boolean | string }>
  capabilities: Record<string, unknown>
}

export interface ForgesResponse {
  providers: ForgeProviderInfo[]
  skipped: SkippedProvider[]
}

export interface OpArg {
  name: string
  label?: string
  placeholder?: string
  options?: string[]
  type?: 'bool' | 'number' | 'text'
}

export interface OpMeta {
  name: string
  group: string
  description: string
  args: OpArg[]
  write?: boolean
}

export interface OpsResponse {
  ops: OpMeta[]
}

export interface OpError {
  name: string
  message: string
  status?: number
}

export interface PageResult<T> {
  items?: T[]
  cursor?: unknown
}

export interface RepoItem {
  key?: string
  visibility?: string
  description?: string
  ref: { owner: string, name: string }
}

export interface RepoDetails {
  ref: { owner: string, name: string }
  visibility?: string
  description?: string
  defaultBranch?: string
}

export interface ThreadItem {
  key?: string
  title?: string
  kind?: string
  state?: string
  updatedAt?: string
  author?: { login?: string }
  id?: string
  ref?: { number?: string, displayNumber?: string }
  [key: string]: unknown
}

export interface ThreadDetails {
  title: string
  kind?: string
  state?: string
  ref: {
    number?: string
    displayNumber?: string
    repo?: { name?: string }
  }
}
