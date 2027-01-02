import type { CiJobRef, CommitRef, Cursor, FileChange, ForgeProvider, RepoRef, ResolvedThreadRef, ReviewCommentInput } from 'forges'
import type { OpArg, OpMeta } from '#shared/types'
import { namespaceRef, parseRepoKey, parseThreadKey, repoKey, threadKey } from 'forges'

export type { OpArg, OpMeta }

export type Query = Record<string, string | undefined>

export interface OpDef {
  name: string
  group: string
  description: string
  args: OpArg[]
  write?: boolean
  run: (provider: ForgeProvider, q: Query) => Promise<unknown>
}

export function repoKeyOf(ref: RepoRef): string {
  const { forge, instance, owner, name } = ref
  return repoKey({ forge, instance, owner, name })
}

export function parseRepoSpec(value: string | undefined): RepoRef | undefined {
  const ref = value
    ? parseRepoKey(value)
    : undefined
  return ref?.owner && ref.name
    ? ref
    : undefined
}

export function threadKeyOf(ref: ResolvedThreadRef): string {
  const { forge, instance, kind, number, repo } = ref
  return threadKey({
    forge,
    instance,
    kind,
    number,
    repo: {
      forge: repo.forge,
      instance: repo.instance,
      owner: repo.owner,
      name: repo.name,
    },
  })
}

export function parseThreadSpec(value: string | undefined): ResolvedThreadRef | undefined {
  const ref = value
    ? parseThreadKey(value)
    : undefined
  return ref?.repo.owner && ref.repo.name
    ? ref
    : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringFields(value: unknown, keys: readonly string[]): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const out: Record<string, string> = {}
  for (const key of keys) {
    const field = value[key]
    if (typeof field !== 'string' || !field) {
      return undefined
    }
    out[key] = field
  }
  return out
}

export function decorateKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(decorateKeys)
  }
  if (!isRecord(value)) {
    return value
  }
  const out: Record<string, unknown> = {}
  for (const [key, nested] of Object.entries(value)) {
    out[key] = decorateKeys(nested)
  }
  if (out.key === undefined && 'ref' in value) {
    const key = keyForRef(value.ref)
    if (key !== undefined) {
      out.key = key
    }
  }
  return out
}

function keyForRef(ref: unknown): string | undefined {
  if (!isRecord(ref)) {
    return undefined
  }
  const repoFields = stringFields(ref, ['forge', 'instance', 'owner', 'name'])
  if (repoFields) {
    const repo = parseRepoSpec(`${repoFields.forge}:${repoFields.instance}/${repoFields.owner}/${repoFields.name}`)
    return repo
      ? repoKeyOf(repo)
      : undefined
  }
  const kind = typeof ref.kind === 'string'
    ? ref.kind
    : undefined
  const number = typeof ref.number === 'string'
    ? ref.number
    : undefined
  const nested = stringFields(ref.repo, ['forge', 'instance', 'owner', 'name'])
  if (!kind || !number || !nested) {
    return undefined
  }
  const thread = parseThreadSpec(`${nested.forge}:${nested.instance}/${nested.owner}/${nested.name}#${kind}/${number}`)
  return thread
    ? threadKeyOf(thread)
    : undefined
}

export function toPlainJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value ?? null))
}

export class OpInputError extends Error {}

export interface ArgSpec<T, N extends string = string> {
  readonly name: N

  readonly meta?: OpArg
  parse: (q: Query) => T
}

type ParamsOf<A extends readonly ArgSpec<unknown>[]> = {
  [S in A[number] as S['name']]: ReturnType<S['parse']>
}

type OpName = `${string}.${string}`

interface OpOptions<Name extends OpName, A extends readonly ArgSpec<unknown>[]> {
  name: Name
  description: string
  args: A
  write?: boolean
  run: (provider: ForgeProvider, params: ParamsOf<A>) => Promise<unknown> | unknown
}

export function defineOp<const Name extends OpName, const A extends readonly ArgSpec<unknown>[]>(options: OpOptions<Name, A>): OpDef {
  const { name, description, args, run } = options
  return {
    name,
    group: name.slice(0, name.indexOf('.')),
    description,
    args: args.flatMap(spec => (spec.meta
      ? [spec.meta]
      : [])),
    ...(options.write
      ? { write: true }
      : {}),
    run: async (provider, query) => {
      const params: Record<string, unknown> = {}
      for (const spec of args) {
        params[spec.name] = spec.parse(query)
      }
      return await run(provider, params as ParamsOf<A>)
    },
  }
}

interface MetaFields {
  type?: OpArg['type']
  placeholder?: string
  options?: readonly string[]
  label?: string
  hidden?: boolean
}

type FieldMeta = Pick<MetaFields, 'placeholder' | 'label' | 'hidden'>

function metaOf(name: string, fields: MetaFields = {}): OpArg | undefined {
  if (fields.hidden) {
    return undefined
  }
  return {
    name,
    ...(fields.type !== undefined
      ? { type: fields.type }
      : {}),
    ...(fields.placeholder !== undefined
      ? { placeholder: fields.placeholder }
      : {}),
    ...(fields.options !== undefined
      ? {
          options: [...fields.options],
        }
      : {}),
    ...(fields.label !== undefined
      ? { label: fields.label }
      : {}),
  }
}

function raw(q: Query, name: string): string | undefined {
  const value = q[name]?.trim()
  return value || undefined
}

function requiredRaw(q: Query, name: string, message = `${name} is required`): string {
  const value = raw(q, name)
  if (value === undefined) {
    throw new OpInputError(message)
  }
  return value
}

function parseRepo(value: string, name = 'repo'): RepoRef {
  const ref = parseRepoSpec(value)
  if (!ref) {
    throw new OpInputError(`${name} must be a repo key (forge:instance/owner/name)`)
  }
  return ref
}

export function repoRefArg<const N extends string>(name: N, fields: FieldMeta = {}): ArgSpec<RepoRef, N> {
  return {
    name,
    meta: metaOf(name, { placeholder: 'forge:instance/owner/name', ...fields }),
    parse: q => parseRepo(requiredRaw(q, name), name),
  }
}

export function threadSpecArg<const N extends string>(name: N, fields: FieldMeta = {}): ArgSpec<ResolvedThreadRef, N> {
  return {
    name,
    meta: metaOf(name, { placeholder: '…/owner/name#issue/1', ...fields }),
    parse(q) {
      const value = requiredRaw(q, name)
      const ref = parseThreadSpec(value)
      if (!ref) {
        throw new OpInputError(`${name} must be a thread key (forge:instance/owner/name#issue/1)`)
      }
      return ref
    },
  }
}

export function requiredSelect<const T extends string, const N extends string>(name: N, values: readonly T[]): ArgSpec<T, N> {
  return {
    name,
    meta: metaOf(name, { options: values }),
    parse(q) {
      const value = requiredRaw(q, name)
      const match = values.find((option): option is T => option === value)
      if (match === undefined) {
        throw new OpInputError(`${name} must be one of: ${values.join(', ')}`)
      }
      return match
    },
  }
}

export function optionalListArg<const N extends string>(name: N, placeholder: string): ArgSpec<string[] | undefined, N> {
  return {
    name,
    meta: metaOf(name, { placeholder }),
    parse(q) {
      const value = raw(q, name)
      return value
        ? value.split(',').map(item => item.trim()).filter(Boolean)
        : undefined
    },
  }
}

export function choiceListArg<const T extends string, const N extends string>(name: N, values: readonly T[], placeholder: string): ArgSpec<T[] | undefined, N> {
  return {
    name,
    meta: metaOf(name, { placeholder }),
    parse(q) {
      const value = raw(q, name)
      if (!value) {
        return undefined
      }
      return value.split(',').map(item => item.trim()).filter(Boolean).map((item) => {
        const match = values.find((option): option is T => option === item)
        if (match === undefined) {
          throw new OpInputError(`${name} values must be from: ${values.join(', ')}`)
        }
        return match
      })
    },
  }
}

export function fileChangesArg<const N extends string>(name: N, placeholder: string): ArgSpec<FileChange[], N> {
  return {
    name,
    meta: metaOf(name, { placeholder }),
    parse(q) {
      const value = requiredRaw(q, name)
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      }
      catch {
        throw new OpInputError(`${name} must be JSON`)
      }
      if (!Array.isArray(parsed) || !parsed.length) {
        throw new OpInputError(`${name} must be a non-empty JSON array`)
      }
      return parsed.map((entry) => {
        if (!isRecord(entry) || typeof entry.path !== 'string' || (typeof entry.content !== 'string' && entry.content !== null)) {
          throw new OpInputError(`${name} entries need path and content (string or null)`)
        }
        return { path: entry.path, content: entry.content }
      })
    },
  }
}

export function reviewCommentsArg(): ArgSpec<ReviewCommentInput[] | undefined, 'comments'> {
  return {
    name: 'comments',
    meta: metaOf('comments', { placeholder: '[{"path":"file.ts","line":1,"body":"note"}]' }),
    parse(q) {
      const value = raw(q, 'comments')
      if (!value) {
        return undefined
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      }
      catch {
        throw new OpInputError('comments must be JSON')
      }
      if (!Array.isArray(parsed)) {
        throw new OpInputError('comments must be a JSON array')
      }
      return parsed.map((entry) => {
        if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.body !== 'string') {
          throw new OpInputError('comment entries need path and body')
        }
        const comment: ReviewCommentInput = { path: entry.path, body: entry.body }
        if (typeof entry.line === 'number') {
          comment.line = entry.line
        }
        if (entry.side === 'left' || entry.side === 'right') {
          comment.side = entry.side
        }
        if (typeof entry.startLine === 'number') {
          comment.startLine = entry.startLine
        }
        return comment
      })
    },
  }
}

export const REACTION_CONTENTS = [
  '+1',
  '-1',
  'laugh',
  'confused',
  'heart',
  'hooray',
  'rocket',
  'eyes',
] as const
export const MERGE_METHODS = [
  'merge',
  'squash',
  'rebase',
  'rebase_merge',
  'fast_forward_only',
] as const
export const UPDATE_BRANCH_METHODS = ['merge', 'rebase'] as const
export const CLOSE_REASONS = ['completed', 'not_planned', 'duplicate'] as const
export const LOCK_REASONS = [
  'off_topic',
  'too_heated',
  'resolved',
  'spam',
] as const
export const HIDE_REASONS = [
  'abuse',
  'duplicate',
  'low_quality',
  'off_topic',
  'outdated',
  'resolved',
  'spam',
] as const
export const EVENT_KINDS = [
  'comment',
  'review',
  'review_comment',
  'commit',
  'label',
  'state_change',
  'assignment',
  'mention',
  'referenced',
  'reaction',
  'push',
  'ref',
  'repo',
  'installation',
  'membership',
  'release',
  'star',
  'fork',
  'wiki',
  'issue_type',
  'other',
] as const

export function textArg<const N extends string>(name: N, fields: FieldMeta = {}): ArgSpec<string, N> {
  return {
    name,
    meta: metaOf(name, fields),
    parse: q => requiredRaw(q, name),
  }
}

export function optionalText<const N extends string>(name: N, fields: FieldMeta = {}): ArgSpec<string | undefined, N> {
  return {
    name,
    meta: metaOf(name, fields),
    parse: q => raw(q, name),
  }
}

function parseChoice<T extends string>(q: Query, name: string, values: readonly T[]): T | undefined {
  const value = raw(q, name)
  if (value === undefined) {
    return undefined
  }
  const match = values.find((option): option is T => option === value)
  if (match === undefined) {
    throw new OpInputError(`${name} must be one of: ${values.join(', ')}`)
  }
  return match
}

export function selectArg<const T extends string, const N extends string>(name: N, values: readonly T[], fields: Pick<FieldMeta, 'hidden' | 'label'> = {}): ArgSpec<T | undefined, N> {
  return {
    name,
    meta: metaOf(name, fields.hidden
      ? { hidden: true }
      : { options: values, label: fields.label }),
    parse: q => parseChoice(q, name, values),
  }
}

export function choiceArg<const T extends string, const N extends string>(name: N, values: readonly T[], fields: FieldMeta = {}): ArgSpec<T | undefined, N> {
  return {
    name,
    meta: metaOf(name, fields),
    parse: q => parseChoice(q, name, values),
  }
}

export function numberArg<const N extends string>(name: N, fields: Pick<FieldMeta, 'placeholder' | 'hidden'> = {}): ArgSpec<number | undefined, N> {
  return {
    name,
    meta: metaOf(name, { type: 'number', ...fields }),
    parse(q) {
      const value = raw(q, name)
      if (value === undefined) {
        return undefined
      }
      if (!/^\d+$/.test(value)) {
        throw new OpInputError(`${name} must be a non-negative integer`)
      }
      return Number(value)
    },
  }
}

export function boolArg<const N extends string>(name: N, fields: Pick<FieldMeta, 'hidden'> = {}): ArgSpec<boolean | undefined, N> {
  return {
    name,
    meta: fields.hidden
      ? undefined
      : metaOf(name, { type: 'bool' }),
    parse(q) {
      const value = raw(q, name)
      if (value === undefined) {
        return undefined
      }
      if (value === '1' || value === 'true') {
        return true
      }
      if (value === '0' || value === 'false') {
        return false
      }
      throw new OpInputError(`${name} must be true or false`)
    },
  }
}

export function repoArg(): ArgSpec<RepoRef, 'repo'> {
  return {
    name: 'repo',
    meta: metaOf('repo', { placeholder: 'forge:instance/owner/name' }),
    parse: q => parseRepo(requiredRaw(q, 'repo', 'repo is required and must be a repo key (forge:instance/owner/name)')),
  }
}

export function optionalRepoArg(): ArgSpec<RepoRef | undefined, 'repo'> {
  return {
    name: 'repo',
    meta: metaOf('repo', { placeholder: 'forge:instance/owner/name' }),
    parse(q) {
      const value = raw(q, 'repo')
      return value
        ? parseRepo(value)
        : undefined
    },
  }
}

export function threadArg(fields: FieldMeta = {}): ArgSpec<ResolvedThreadRef, 'thread'> {
  return {
    name: 'thread',
    meta: metaOf('thread', { placeholder: '…/owner/name#issue/1', ...fields }),
    parse(q) {
      const value = requiredRaw(q, 'thread', 'thread is required and must be a thread key (forge:instance/owner/name#issue/1)')
      const ref = parseThreadSpec(value)
      if (!ref) {
        throw new OpInputError('thread must be a thread key (forge:instance/owner/name#issue/1)')
      }
      return ref
    },
  }
}

export function threadListArg(name: 'threads' = 'threads', placeholder = 'threadKey,threadKey'): ArgSpec<ResolvedThreadRef[], 'threads'> {
  return {
    name,
    meta: metaOf(name, { placeholder }),
    parse(q) {
      const keys = (q[name] ?? '').split(',').map(key => key.trim()).filter(Boolean)
      const refs = keys.map(parseThreadSpec).filter((ref): ref is ResolvedThreadRef => ref !== undefined)
      if (!refs.length) {
        throw new OpInputError(`${name} is required: comma-separated thread keys`)
      }
      return refs
    },
  }
}

export function commaListArg<const N extends string>(name: N, placeholder: string): ArgSpec<string[], N> {
  return {
    name,
    meta: metaOf(name, { placeholder }),
    parse: q => (q[name] ?? '').split(',').map(item => item.trim()).filter(Boolean),
  }
}

export function shaArg(): ArgSpec<string, 'sha'> {
  return {
    name: 'sha',
    meta: metaOf('sha', { placeholder: 'commit sha' }),
    parse: q => requiredRaw(q, 'sha'),
  }
}

function parseCursor(value: unknown): Cursor | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { nextUrl, token, etag } = value
  if (nextUrl !== undefined && typeof nextUrl !== 'string') {
    return undefined
  }
  if (token !== undefined && typeof token !== 'string') {
    return undefined
  }
  if (etag !== undefined && typeof etag !== 'string') {
    return undefined
  }
  return {
    ...(nextUrl !== undefined
      ? { nextUrl }
      : {}),
    ...(token !== undefined
      ? { token }
      : {}),
    ...(etag !== undefined
      ? { etag }
      : {}),
  }
}

export function cursorArg(): ArgSpec<Cursor | undefined, 'cursor'> {
  return {
    name: 'cursor',
    meta: metaOf('cursor', { placeholder: 'cursor from a previous page' }),
    parse(q) {
      const value = raw(q, 'cursor')
      if (!value) {
        return undefined
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      }
      catch {
        throw new OpInputError('cursor must be the JSON cursor from a previous page')
      }
      const cursor = parseCursor(parsed)
      if (!cursor) {
        throw new OpInputError('cursor must be the JSON cursor from a previous page')
      }
      return cursor
    },
  }
}

export const PAGED = [
  numberArg('perPage', { placeholder: '20' }),
  cursorArg(),
] as const

export const reposOps: OpDef[] = [
  defineOp({
    name: 'repos.list',
    description: 'Repositories the credential can see',
    args: [
      ...PAGED,
      selectArg('visibility', ['public', 'private', 'internal', 'all'], { hidden: true }),
      selectArg('sort', ['created', 'updated', 'pushed', 'name'], { hidden: true }),
    ],
    run: (provider, { perPage, cursor, visibility, sort }) =>
      provider.repos.list({ perPage, cursor, visibility, sort }).page(),
  }),

  defineOp({
    name: 'repos.get',
    description: 'One repository',
    args: [
      repoArg(),
    ],
    run: (provider, { repo }) => provider.repos.get(repo),
  }),

  defineOp({
    name: 'repos.byOwner',
    description: 'Repositories of a user, org or group',
    args: [
      textArg('owner', { placeholder: 'user / org / group' }),
      ...PAGED,
    ],
    run: (provider, { owner, perPage, cursor }) =>
      provider.repos.byOwner(namespaceRef(provider, owner), { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.labels',
    description: 'Labels defined on a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.repos.labels(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.milestones',
    description: 'Milestones of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.repos.milestones(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.issueTypes',
    description: 'Issue types of a repository',
    args: [
      repoArg(),
    ],
    run: (provider, { repo }) => provider.repos.issueTypes(repo),
  }),

  defineOp({
    name: 'repos.collaborators',
    description: 'Collaborators of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.repos.collaborators(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.contributors',
    description: 'Contributors of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.repos.contributors(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.contributorStats',
    description: 'Weekly contributor stats',
    args: [
      repoArg(),
    ],
    run: (provider, { repo }) => provider.repos.contributorStats(repo),
  }),

  defineOp({
    name: 'repos.templates',
    description: 'Repository templates',
    args: [
      repoArg(),
    ],
    run: (provider, { repo }) => provider.repos.templates(repo),
  }),

  defineOp({
    name: 'repos.assignableUsers',
    description: 'Users that can be assigned',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.repos.assignableUsers(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.permissionFor',
    description: 'Repository permission of an actor',
    args: [
      repoArg(),
      textArg('actor', { placeholder: 'login' }),
    ],
    run: (provider, { repo, actor }) => provider.repos.permissionFor(repo, actor),
  }),

  defineOp({
    name: 'repos.branchRules',
    description: 'Branch rules of a branch',
    args: [
      repoArg(),
      textArg('branch', { placeholder: 'main' }),
    ],
    run: (provider, { repo, branch }) => provider.repos.branchRules(repo, branch),
  }),

  defineOp({
    name: 'repos.reviewerCandidates',
    description: 'Reviewer candidates for a PR',
    args: [
      threadArg({ label: 'thread (pull request)' }),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) =>
      provider.repos.reviewerCandidates(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'repos.events',
    description: 'Repository event feed',
    args: [
      repoArg(),
      ...PAGED,
      boolArg('force', { hidden: true }),
    ],
    run: (provider, { repo, perPage, cursor, force }) =>
      provider.repos.events(repo, { perPage, cursor, force }).page(),
  }),
]

export const threadsOps: OpDef[] = [
  defineOp({
    name: 'threads.list',
    description: 'Issues, pull requests and discussions of a repository',
    args: [
      repoArg(),
      selectArg('kind', ['issue', 'pull_request', 'discussion']),
      selectArg('state', ['open', 'closed', 'merged', 'all']),
      ...PAGED,
    ],
    run: (provider, { repo, kind, state, perPage, cursor }) =>
      provider.threads.list(repo, { kind, state, perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.get',
    description: 'One thread',
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.get(thread),
  }),

  defineOp({
    name: 'threads.comments',
    description: 'Comments on a thread',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.comments(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.events',
    description: 'Events on a thread',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.events(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.checks',
    description: 'Checks on a pull request',
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.checks(thread),
  }),

  defineOp({
    name: 'threads.reviews',
    description: 'Reviews of a pull request',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.reviews(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.files',
    description: 'Files changed by a pull request',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.files(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.commits',
    description: 'Commits of a pull request',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.commits(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.reviewThreads',
    description: 'Review threads of a pull request',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) =>
      provider.threads.reviewThreads(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.reactions',
    description: 'Reactions on a thread',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) => provider.threads.reactions(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.closingIssues',
    description: 'Issues a PR closes when merged',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) =>
      provider.threads.closingIssues(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.closingPullRequests',
    description: 'PRs that close an issue',
    args: [
      threadArg(),
      ...PAGED,
    ],
    run: (provider, { thread, perPage, cursor }) =>
      provider.threads.closingPullRequests(thread, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'threads.subscription',
    description: 'Subscription state of a thread',
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.subscription(thread),
  }),

  defineOp({
    name: 'threads.getMany',
    description: 'Read several threads by key',
    args: [
      threadListArg(),
    ],
    run: (provider, { threads }) => provider.threads.getMany(threads),
  }),

  defineOp({
    name: 'threads.getComment',
    description: 'One comment by id',
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { thread, comment }) =>
      provider.threads.getComment({
        forge: thread.forge,
        instance: thread.instance,
        thread,
        id: comment,
      }),
  }),

  defineOp({
    name: 'threads.getReview',
    description: 'One review by id',
    args: [
      threadArg(),
      textArg('review', { placeholder: 'review id' }),
    ],
    run: (provider, { thread, review }) =>
      provider.threads.getReview({
        forge: thread.forge,
        instance: thread.instance,
        thread,
        id: review,
      }),
  }),
]

function commitRef(repo: RepoRef, sha: string): CommitRef {
  return {
    forge: repo.forge,
    instance: repo.instance,
    repo,
    sha,
  }
}

export const contentsOps: OpDef[] = [
  defineOp({
    name: 'contents.tree',
    description: 'Tree entries of a repository',
    args: [
      repoArg(),
      optionalText('ref', { placeholder: 'branch / tag / sha' }),
      optionalText('path', { placeholder: 'src/index.ts' }),
      boolArg('recursive'),
      ...PAGED,
    ],
    run: (provider, { repo, ref, path, recursive, perPage, cursor }) =>
      provider.contents.tree(repo, {
        ref,
        path,
        recursive,
        perPage,
        cursor,
      }).page(),
  }),

  defineOp({
    name: 'contents.getFile',
    description: 'A file from a repository',
    args: [
      repoArg(),
      textArg('path', { placeholder: 'src/index.ts' }),
      optionalText('ref', { placeholder: 'branch / tag / sha' }),
      choiceArg('as', ['text', 'binary'], { hidden: true }),
    ],
    run: (provider, { repo, path, ref, as }) =>
      provider.contents.getFile(repo, path, { ref, as: as ?? 'text' }),
  }),

  defineOp({
    name: 'contents.branches',
    description: 'Branches of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.contents.branches(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'contents.tags',
    description: 'Tags of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.contents.tags(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'contents.resolveRef',
    description: 'Resolve a ref to a sha',
    args: [
      repoArg(),
      textArg('ref', { placeholder: 'branch / tag / sha' }),
    ],
    run: (provider, { repo, ref }) => provider.contents.resolveRef(repo, ref),
  }),

  defineOp({
    name: 'contents.compare',
    description: 'Compare two refs',
    args: [
      repoArg(),
      textArg('base', { placeholder: 'main' }),
      textArg('head', { placeholder: 'feature' }),
    ],
    run: (provider, { repo, base, head }) => provider.contents.compare(repo, base, head),
  }),
]

export const commitsOps: OpDef[] = [
  defineOp({
    name: 'commits.list',
    description: 'Commits of a repository',
    args: [
      repoArg(),
      optionalText('ref', { placeholder: 'branch / tag / sha' }),
      optionalText('path', { placeholder: 'src/index.ts' }),
      optionalText('author', { placeholder: 'login or email' }),
      ...PAGED,
    ],
    run: (provider, { repo, ref, path, author, perPage, cursor }) =>
      provider.commits.list(repo, { ref, path, author, perPage, cursor }).page(),
  }),

  defineOp({
    name: 'commits.get',
    description: 'One commit',
    args: [
      repoArg(),
      shaArg(),
    ],
    run: (provider, { repo, sha }) => provider.commits.get(commitRef(repo, sha)),
  }),

  defineOp({
    name: 'commits.comments',
    description: 'Comments on a commit',
    args: [
      repoArg(),
      shaArg(),
      ...PAGED,
    ],
    run: (provider, { repo, sha, perPage, cursor }) =>
      provider.commits.comments(commitRef(repo, sha), { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'commits.getComment',
    description: 'One commit comment',
    args: [
      repoArg(),
      shaArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { repo, sha, comment }) => {
      const commit = commitRef(repo, sha)
      return provider.commits.getComment({
        forge: commit.forge,
        instance: commit.instance,
        commit,
        id: comment,
      })
    },
  }),
]

export const releasesOps: OpDef[] = [
  defineOp({
    name: 'releases.list',
    description: 'Releases of a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.releases.list(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'releases.latest',
    description: 'Latest published release',
    args: [
      repoArg(),
    ],
    run: (provider, { repo }) => provider.releases.latest(repo),
  }),

  defineOp({
    name: 'releases.get',
    description: 'One release by id',
    args: [
      repoArg(),
      textArg('id', { placeholder: 'release id' }),
      optionalText('tag', { placeholder: 'tag (optional)' }),
    ],
    run: (provider, { repo, id, tag }) =>
      provider.releases.get({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id,
        ...(tag
          ? { tag }
          : {}),
      }),
  }),

  defineOp({
    name: 'releases.getByTag',
    description: 'Release for a tag',
    args: [
      repoArg(),
      textArg('tag', { placeholder: 'v1.0.0' }),
    ],
    run: (provider, { repo, tag }) => provider.releases.getByTag(repo, tag),
  }),

  defineOp({
    name: 'releases.downloadAsset',
    description: 'Download a release asset as text',
    args: [
      repoArg(),
      textArg('release', { placeholder: 'release id' }),
      textArg('asset', { placeholder: 'asset id / name' }),
    ],
    run: (provider, { repo, release, asset }) => {
      const releaseRef = {
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id: release,
      }
      return provider.releases.downloadAsset({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        release: releaseRef,
        id: asset,
      }, { as: 'text' })
    },
  }),
]

export const checksOps: OpDef[] = [
  defineOp({
    name: 'checks.list',
    description: 'Checks on a commit',
    args: [
      repoArg(),
      optionalText('sha', { placeholder: 'commit sha' }),
    ],
    run: (provider, { repo, sha }) => provider.checks.list(repo, sha ?? ''),
  }),

  defineOp({
    name: 'checks.get',
    description: 'One check by id',
    args: [
      repoArg(),
      textArg('id', { placeholder: 'check id' }),
      selectArg('type', ['check_run', 'status', 'job', 'policy']),
      optionalText('app', { placeholder: 'app slug' }),
    ],
    run: (provider, { repo, id, type, app }) =>
      provider.checks.get({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id,
        type: type ?? 'check_run',
        app,
      }),
  }),
]

function ciJobRef(provider: ForgeProvider, repo: RepoRef, id: string, runId: string | undefined): CiJobRef {
  const base = {
    forge: provider.forge,
    instance: provider.instance,
    repo,
    id,
  }
  return runId
    ? {
        ...base,
        run: {
          forge: provider.forge,
          instance: provider.instance,
          repo,
          id: runId,
        },
      }
    : base
}

export const ciOps: OpDef[] = [
  defineOp({
    name: 'ci.runs',
    description: 'CI runs of a repository',
    args: [
      repoArg(),
      optionalText('branch', { placeholder: 'main' }),
      optionalText('workflow', { placeholder: 'ci.yml' }),
      choiceArg('state', [
        'pending',
        'success',
        'failure',
        'neutral',
      ], {
        placeholder: 'success / failure / pending',
      }),
      ...PAGED,
    ],
    run: (provider, { repo, branch, workflow, state, perPage, cursor }) =>
      provider.ci.runs(repo, {
        branch,
        workflow,
        state,
        perPage,
        cursor,
      }).page(),
  }),

  defineOp({
    name: 'ci.getRun',
    description: 'One CI run',
    args: [
      repoArg(),
      textArg('run', { placeholder: 'run id' }),
    ],
    run: (provider, { repo, run }) =>
      provider.ci.getRun({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id: run,
      }),
  }),

  defineOp({
    name: 'ci.jobs',
    description: 'Jobs of a CI run',
    args: [
      repoArg(),
      textArg('run', { placeholder: 'run id' }),
      ...PAGED,
    ],
    run: (provider, { repo, run, perPage, cursor }) =>
      provider.ci.jobs({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id: run,
      }, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'ci.getJob',
    description: 'One CI job',
    args: [
      repoArg(),
      textArg('job', { placeholder: 'job id' }),
      optionalText('run', { placeholder: 'run id (optional)' }),
    ],
    run: (provider, { repo, job, run }) => provider.ci.getJob(ciJobRef(provider, repo, job, run)),
  }),

  defineOp({
    name: 'ci.log',
    description: 'Log of a CI job (text)',
    args: [
      repoArg(),
      textArg('job', { placeholder: 'job id' }),
      optionalText('run', { placeholder: 'run id (optional)' }),
    ],
    run: async (provider, { repo, job, run }) => {
      const stream = await provider.ci.log(ciJobRef(provider, repo, job, run))
      return { text: await new Response(stream).text() }
    },
  }),
]

export const searchOps: OpDef[] = [
  defineOp({
    name: 'search.threads',
    description: 'Search issues and pull requests',
    args: [
      optionalText('text', { placeholder: 'search text' }),
      optionalRepoArg(),
      optionalText('owner', { placeholder: 'user / org / group' }),
      selectArg('kind', ['issue', 'pull_request']),
      ...PAGED,
    ],
    run: (provider, { text, repo, owner, kind, perPage, cursor }) =>
      provider.search.threads({
        text,
        repo,
        owner,
        kind,
        perPage,
        cursor,
      }).page(),
  }),

  defineOp({
    name: 'search.repos',
    description: 'Search repositories',
    args: [
      optionalText('text', { placeholder: 'search text' }),
      optionalText('owner', { placeholder: 'user / org / group' }),
      optionalText('language', { placeholder: 'TypeScript' }),
      ...PAGED,
    ],
    run: (provider, { text, owner, language, perPage, cursor }) =>
      provider.search.repos({
        text,
        owner,
        language,
        perPage,
        cursor,
      }).page(),
  }),

  defineOp({
    name: 'search.commits',
    description: 'Search commits',
    args: [
      optionalText('text', { placeholder: 'search text' }),
      optionalRepoArg(),
      optionalText('owner', { placeholder: 'user / org / group' }),
      ...PAGED,
    ],
    run: (provider, { text, repo, perPage, cursor }) =>
      provider.search.commits({ text, repo, perPage, cursor }).page(),
  }),

  defineOp({
    name: 'search.code',
    description: 'Search code',
    args: [
      optionalText('text', { placeholder: 'search text' }),
      optionalRepoArg(),
      optionalText('owner', { placeholder: 'user / org / group' }),
      ...PAGED,
    ],
    run: (provider, { text, repo, owner, perPage, cursor }) =>
      provider.search.code({ text, repo, owner, perPage, cursor }).page(),
  }),
]

export const securityOps: OpDef[] = [
  defineOp({
    name: 'securityAlerts.list',
    description: 'Security alerts of a repository',
    args: [
      repoArg(),
      selectArg('kind', ['dependency', 'code_scanning', 'secret']),
      selectArg('state', ['open', 'closed', 'all']),
      ...PAGED,
    ],
    run: (provider, { repo, kind, state, perPage, cursor }) =>
      provider.securityAlerts.list(repo, { kind, state, perPage, cursor }).page(),
  }),
]

export const notificationsOps: OpDef[] = [
  defineOp({
    name: 'notifications.list',
    description: 'Notifications of the account',
    args: [
      boolArg('all'),
      boolArg('force'),
      ...PAGED,
    ],
    run: (provider, { all, force, perPage, cursor }) =>
      provider.notifications.list({ all, force, perPage, cursor }).page(),
  }),

  defineOp({
    name: 'notifications.unreadCount',
    description: 'Unread notification count',
    args: [],
    run: provider => provider.notifications.unreadCount(),
  }),
]

const loginArg = () => textArg('login', { placeholder: 'login' })
const ownerArg = () => textArg('owner', { placeholder: 'user / org / group' })

export const accountsOps: OpDef[] = [
  defineOp({
    name: 'users.get',
    description: 'One account by login',
    args: [
      loginArg(),
    ],
    run: (provider, { login }) => provider.users.get(login),
  }),

  defineOp({
    name: 'users.me',
    description: 'The authenticated account',
    args: [],
    run: provider => provider.users.me(),
  }),

  defineOp({
    name: 'users.sponsorable',
    description: 'Whether an account accepts sponsorships',
    args: [
      optionalText('login', { placeholder: 'login' }),
    ],
    run: (provider, { login }) => provider.users.sponsorable(login ?? ''),
  }),

  defineOp({
    name: 'users.sponsorableMany',
    description: 'Whether accounts accept sponsorships',
    args: [
      commaListArg('logins', 'a,b,c'),
    ],
    run: (provider, { logins }) => provider.users.sponsorableMany(logins),
  }),

  defineOp({
    name: 'users.events',
    description: 'Public event feed of an account',
    args: [
      loginArg(),
      ...PAGED,
    ],
    run: (provider, { login, perPage, cursor }) => provider.users.events(login, { perPage, cursor }).page(),
  }),
]

export const orgsOps: OpDef[] = [
  defineOp({
    name: 'orgs.teams',
    description: 'Teams of an organisation',
    args: [
      ownerArg(),
      ...PAGED,
    ],
    run: (provider, { owner, perPage, cursor }) =>
      provider.orgs.teams(namespaceRef(provider, owner), { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'orgs.teamMembers',
    description: 'Members of an organisation team',
    args: [
      ownerArg(),
      textArg('team', { placeholder: 'slug or id' }),
      ...PAGED,
    ],
    run: (provider, { owner, team, perPage, cursor }) =>
      provider.orgs.teamMembers({
        forge: provider.forge,
        instance: provider.instance,
        org: namespaceRef(provider, owner),
        slug: team,
        ...(/^\d+$/.test(team)
          ? { id: team }
          : {}),
      }, { perPage, cursor }).page(),
  }),
]

export const webhooksOps: OpDef[] = [
  defineOp({
    name: 'webhooks.list',
    description: 'Webhooks registered on a repository',
    args: [
      repoArg(),
      ...PAGED,
    ],
    run: (provider, { repo, perPage, cursor }) => provider.webhooks.list(repo, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'webhooks.deliveries',
    description: 'Recent deliveries of a webhook',
    args: [
      repoArg(),
      textArg('hook', { placeholder: 'webhook id' }),
      ...PAGED,
    ],
    run: (provider, { repo, hook, perPage, cursor }) =>
      provider.webhooks.deliveries({
        forge: repo.forge,
        instance: repo.instance,
        target: repo,
        id: hook,
      }, { perPage, cursor }).page(),
  }),
]

export const providerOps: OpDef[] = [
  defineOp({
    name: 'installations.list',
    description: 'App installations (GitHub App auth only)',
    args: [...PAGED],
    run: (provider, { perPage, cursor }) => provider.installations.list({ perPage, cursor }).page(),
  }),

  defineOp({
    name: 'installations.get',
    description: 'One app installation (GitHub App auth only)',
    args: [
      textArg('installation', { placeholder: 'installation id' }),
    ],
    run: (provider, { installation }) => provider.installations.get(installation),
  }),

  defineOp({
    name: 'installations.token',
    description: 'Mint an installation access token (GitHub App auth only)',
    args: [
      textArg('installation', { placeholder: 'installation id' }),
    ],
    run: (provider, { installation }) => provider.installations.token(installation),
  }),

  defineOp({
    name: 'installations.repos',
    description: 'Repositories an installation can access (GitHub App auth only)',
    args: [
      textArg('installation', { placeholder: 'installation id' }),
      ...PAGED,
    ],
    run: (provider, { installation, perPage, cursor }) =>
      provider.installations.repos(installation, { perPage, cursor }).page(),
  }),

  defineOp({
    name: 'installations.provider',
    description: 'Provider identity for one installation (GitHub App auth only)',
    args: [
      textArg('installation', { placeholder: 'installation id' }),
    ],
    run: (provider, { installation }) => {
      const installationProvider = provider.installations.provider(installation)
      return {
        forge: installationProvider.forge,
        instance: installationProvider.instance,
        baseUrl: installationProvider.baseUrl,
        authKind: installationProvider.authKind,
      }
    },
  }),

  defineOp({
    name: 'installations.providers',
    description: 'Providers for every installation (GitHub App auth only)',
    args: [],
    run: async (provider) => {
      const result: Array<{ installation: unknown, provider: { forge: string, instance: string, baseUrl: string, authKind: string } }> = []
      for await (const { installation, provider: installationProvider } of provider.installations.providers()) {
        result.push({
          installation,
          provider: {
            forge: installationProvider.forge,
            instance: installationProvider.instance,
            baseUrl: installationProvider.baseUrl,
            authKind: installationProvider.authKind,
          },
        })
      }
      return result
    },
  }),

  defineOp({
    name: 'provider.rateLimits',
    description: 'Last seen rate limits of the provider',
    args: [],
    run: provider => provider.rateLimits(),
  }),
]

function commentRef(thread: ResolvedThreadRef, id: string) {
  return {
    forge: thread.forge,
    instance: thread.instance,
    thread,
    id,
  }
}

function webhookRef(repo: RepoRef, id: string) {
  return {
    forge: repo.forge,
    instance: repo.instance,
    target: repo,
    id,
  }
}

export const repoWriteOps: OpDef[] = [
  defineOp({
    name: 'repos.createLabel',
    description: 'Create a label on a repository',
    write: true,
    args: [
      repoArg(),
      textArg('name', { placeholder: 'label name' }),
      optionalText('colour', { placeholder: 'ff0000' }),
      optionalText('description', { placeholder: 'label description' }),
    ],
    run: (provider, { repo, name, colour, description }) =>
      provider.repos.createLabel(repo, {
        name,
        ...(colour
          ? { colour }
          : {}),
        ...(description
          ? { description }
          : {}),
      }),
  }),

  defineOp({
    name: 'repos.create',
    description: 'Create a repository in a namespace',
    write: true,
    args: [
      textArg('owner', { placeholder: 'user / org / group' }),
      textArg('name', { placeholder: 'repo name' }),
      optionalText('description', { placeholder: 'description' }),
      selectArg('visibility', ['public', 'private', 'internal']),
    ],
    run: (provider, { owner, name, description, visibility }) =>
      provider.repos.create(namespaceRef(provider, owner), {
        name,
        ...(description
          ? { description }
          : {}),
        ...(visibility
          ? { visibility }
          : {}),
      }),
  }),

  defineOp({
    name: 'repos.fork',
    description: 'Fork a repository',
    write: true,
    args: [
      repoArg(),
      optionalText('owner', { placeholder: 'user / org' }),
      optionalText('name', { placeholder: 'fork name' }),
    ],
    run: (provider, { repo, owner, name }) =>
      provider.repos.fork(repo, {
        ...(owner
          ? { owner }
          : {}),
        ...(name
          ? { name }
          : {}),
      }),
  }),

  defineOp({
    name: 'repos.addCollaborator',
    description: 'Add a collaborator to a repository',
    write: true,
    args: [
      repoArg(),
      textArg('actor', { placeholder: 'login' }),
      requiredSelect('role', [
        'admin',
        'maintain',
        'write',
        'triage',
        'read',
        'none',
      ]),
    ],
    run: (provider, { repo, actor, role }) => provider.repos.addCollaborator(repo, actor, role),
  }),
]

export const accountWriteOps: OpDef[] = [
  defineOp({
    name: 'users.block',
    description: 'Block a user',
    write: true,
    args: [
      textArg('login', { placeholder: 'login' }),
    ],
    run: (provider, { login }) => provider.users.block(login),
  }),

  defineOp({
    name: 'users.unblock',
    description: 'Unblock a user',
    write: true,
    args: [
      textArg('login', { placeholder: 'login' }),
    ],
    run: (provider, { login }) => provider.users.unblock(login),
  }),

  defineOp({
    name: 'orgs.block',
    description: 'Block a user in an organisation',
    write: true,
    args: [
      textArg('owner', { placeholder: 'user / org / group' }),
      textArg('login', { placeholder: 'login' }),
    ],
    run: (provider, { owner, login }) => provider.orgs.block(namespaceRef(provider, owner), login),
  }),

  defineOp({
    name: 'orgs.unblock',
    description: 'Unblock a user in an organisation',
    write: true,
    args: [
      textArg('owner', { placeholder: 'user / org / group' }),
      textArg('login', { placeholder: 'login' }),
    ],
    run: (provider, { owner, login }) => provider.orgs.unblock(namespaceRef(provider, owner), login),
  }),
]

export const threadWriteOps: OpDef[] = [
  defineOp({
    name: 'threads.createComment',
    description: 'Post a comment on a thread',
    write: true,
    args: [
      threadArg(),
      textArg('body', { placeholder: 'comment body' }),
    ],
    run: (provider, { thread, body }) => provider.threads.createComment(thread, body),
  }),

  defineOp({
    name: 'threads.updateComment',
    description: 'Edit a comment',
    write: true,
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'comment id' }),
      textArg('body', { placeholder: 'new body' }),
    ],
    run: (provider, { thread, comment, body }) =>
      provider.threads.updateComment(commentRef(thread, comment), body),
  }),

  defineOp({
    name: 'threads.deleteComment',
    description: 'Delete a comment',
    write: true,
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { thread, comment }) => provider.threads.deleteComment(commentRef(thread, comment)),
  }),

  defineOp({
    name: 'threads.hideComment',
    description: 'Hide a comment',
    write: true,
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'comment id' }),
      requiredSelect('reason', HIDE_REASONS),
    ],
    run: (provider, { thread, comment, reason }) =>
      provider.threads.hideComment(commentRef(thread, comment), reason),
  }),

  defineOp({
    name: 'threads.unhideComment',
    description: 'Unhide a comment',
    write: true,
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { thread, comment }) => provider.threads.unhideComment(commentRef(thread, comment)),
  }),

  defineOp({
    name: 'threads.react',
    description: 'Add a reaction to a thread or comment',
    write: true,
    args: [
      threadArg(),
      requiredSelect('reaction', REACTION_CONTENTS),
      optionalText('comment', { placeholder: 'comment id (optional)' }),
    ],
    run: (provider, { thread, reaction, comment }) =>
      provider.threads.react(comment
        ? commentRef(thread, comment)
        : thread, reaction),
  }),

  defineOp({
    name: 'threads.unreact',
    description: 'Remove a reaction from a thread or comment',
    write: true,
    args: [
      threadArg(),
      requiredSelect('reaction', REACTION_CONTENTS),
      optionalText('comment', { placeholder: 'comment id (optional)' }),
    ],
    run: (provider, { thread, reaction, comment }) =>
      provider.threads.unreact(comment
        ? commentRef(thread, comment)
        : thread, reaction),
  }),

  defineOp({
    name: 'threads.create',
    description: 'Create an issue, pull request or discussion',
    write: true,
    args: [
      repoArg(),
      requiredSelect('kind', ['issue', 'pull_request', 'discussion']),
      textArg('title', { placeholder: 'title' }),
      optionalText('body', { placeholder: 'markdown body' }),
      optionalListArg('labels', 'bug,help wanted'),
      optionalListArg('assignees', 'alice,bob'),
      optionalText('head', { placeholder: 'source branch' }),
      optionalText('base', { placeholder: 'target branch' }),
      boolArg('draft'),
      optionalText('category', { placeholder: 'discussion category' }),
    ],
    run: (provider, { repo, kind, title, body, labels, assignees, head, base, draft, category }) =>
      provider.threads.create(repo, {
        kind,
        title,
        ...(body !== undefined
          ? { body }
          : {}),
        ...(labels
          ? { labels }
          : {}),
        ...(assignees
          ? { assignees }
          : {}),
        ...(head
          ? { head }
          : {}),
        ...(base
          ? { base }
          : {}),
        ...(draft !== undefined
          ? { draft }
          : {}),
        ...(category
          ? { category }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.update',
    description: 'Update a thread title, body, state, labels or assignees',
    write: true,
    args: [
      threadArg(),
      optionalText('title', { placeholder: 'new title' }),
      optionalText('body', { placeholder: 'new body' }),
      selectArg('state', ['open', 'closed']),
      optionalListArg('labels', 'bug,help wanted'),
      optionalListArg('assignees', 'alice,bob'),
    ],
    run: (provider, { thread, title, body, state, labels, assignees }) =>
      provider.threads.update(thread, {
        ...(title
          ? { title }
          : {}),
        ...(body !== undefined
          ? { body }
          : {}),
        ...(state
          ? { state }
          : {}),
        ...(labels
          ? { labels }
          : {}),
        ...(assignees
          ? { assignees }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.close',
    description: 'Close an issue or pull request',
    write: true,
    args: [
      threadArg(),
      selectArg('reason', CLOSE_REASONS),
      optionalText('reasonRaw', { placeholder: 'forge-native reason' }),
    ],
    run: (provider, { thread, reason, reasonRaw }) =>
      provider.threads.close(thread, {
        ...(reason
          ? { reason }
          : {}),
        ...(reasonRaw
          ? { reasonRaw }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.reopen',
    description: 'Reopen a thread',
    write: true,
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.reopen(thread),
  }),

  defineOp({
    name: 'threads.lock',
    description: 'Lock a conversation',
    write: true,
    args: [
      threadArg(),
      selectArg('reason', LOCK_REASONS),
    ],
    run: (provider, { thread, reason }) =>
      provider.threads.lock(thread, {
        ...(reason
          ? { reason }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.unlock',
    description: 'Unlock a conversation',
    write: true,
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.unlock(thread),
  }),

  defineOp({
    name: 'threads.setLabels',
    description: 'Replace labels on a thread',
    write: true,
    args: [
      threadArg(),
      commaListArg('labels', 'bug,help wanted'),
    ],
    run: (provider, { thread, labels }) => provider.threads.setLabels(thread, labels),
  }),

  defineOp({
    name: 'threads.addLabels',
    description: 'Add labels to a thread',
    write: true,
    args: [
      threadArg(),
      commaListArg('labels', 'bug,help wanted'),
    ],
    run: (provider, { thread, labels }) => provider.threads.addLabels(thread, labels),
  }),

  defineOp({
    name: 'threads.removeLabels',
    description: 'Remove labels from a thread',
    write: true,
    args: [
      threadArg(),
      commaListArg('labels', 'bug,help wanted'),
    ],
    run: (provider, { thread, labels }) => provider.threads.removeLabels(thread, labels),
  }),

  defineOp({
    name: 'threads.setMilestone',
    description: 'Set or clear the milestone of a thread',
    write: true,
    args: [
      threadArg(),
      optionalText('milestone', { placeholder: 'milestone title' }),
    ],
    run: (provider, { thread, milestone }) => provider.threads.setMilestone(thread, milestone),
  }),

  defineOp({
    name: 'threads.setIssueType',
    description: 'Set or clear the issue type of a thread',
    write: true,
    args: [
      threadArg(),
      optionalText('issueType', { placeholder: 'issue type' }),
    ],
    run: (provider, { thread, issueType }) => provider.threads.setIssueType(thread, issueType),
  }),

  defineOp({
    name: 'threads.setAssignees',
    description: 'Replace assignees on a thread',
    write: true,
    args: [
      threadArg(),
      commaListArg('assignees', 'alice,bob'),
    ],
    run: (provider, { thread, assignees }) => provider.threads.setAssignees(thread, assignees),
  }),

  defineOp({
    name: 'threads.requestReview',
    description: 'Request reviews from users or teams',
    write: true,
    args: [
      threadArg(),
      commaListArg('reviewers', 'alice,team-slug'),
    ],
    run: (provider, { thread, reviewers }) => provider.threads.requestReview(thread, reviewers),
  }),

  defineOp({
    name: 'threads.merge',
    description: 'Merge a pull request',
    write: true,
    args: [
      threadArg(),
      selectArg('method', MERGE_METHODS),
      optionalText('sha', { placeholder: 'expected head sha' }),
      optionalText('title', { placeholder: 'merge commit title' }),
      optionalText('message', { placeholder: 'merge commit message' }),
      boolArg('whenChecksPass'),
    ],
    run: (provider, { thread, method, sha, title, message, whenChecksPass }) =>
      provider.threads.merge(thread, {
        ...(method
          ? { method }
          : {}),
        ...(sha
          ? { sha }
          : {}),
        ...(title
          ? { title }
          : {}),
        ...(message
          ? { message }
          : {}),
        ...(whenChecksPass !== undefined
          ? { whenChecksPass }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.updateBranch',
    description: 'Update a pull request branch from its base',
    write: true,
    args: [
      threadArg(),
      selectArg('method', UPDATE_BRANCH_METHODS),
      optionalText('sha', { placeholder: 'expected head sha' }),
    ],
    run: (provider, { thread, method, sha }) =>
      provider.threads.updateBranch(thread, {
        ...(method
          ? { method }
          : {}),
        ...(sha
          ? { sha }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.transfer',
    description: 'Transfer a thread to another repository',
    write: true,
    args: [
      threadArg(),
      repoRefArg('target'),
    ],
    run: (provider, { thread, target }) => provider.threads.transfer(thread, target),
  }),

  defineOp({
    name: 'threads.markDuplicate',
    description: 'Mark a thread as a duplicate of another',
    write: true,
    args: [
      threadArg(),
      threadSpecArg('canonical'),
    ],
    run: (provider, { thread, canonical }) => provider.threads.markDuplicate(thread, canonical),
  }),

  defineOp({
    name: 'threads.subscribe',
    description: 'Subscribe to a thread',
    write: true,
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.subscribe(thread),
  }),

  defineOp({
    name: 'threads.unsubscribe',
    description: 'Unsubscribe from a thread',
    write: true,
    args: [
      threadArg(),
    ],
    run: (provider, { thread }) => provider.threads.unsubscribe(thread),
  }),

  defineOp({
    name: 'threads.createReview',
    description: 'Create a review on a pull request',
    write: true,
    args: [
      threadArg(),
      selectArg('event', ['approve', 'request_changes', 'comment']),
      optionalText('body', { placeholder: 'review body' }),
      reviewCommentsArg(),
    ],
    run: (provider, { thread, event, body, comments }) =>
      provider.threads.createReview(thread, {
        ...(event
          ? { event }
          : {}),
        ...(body !== undefined
          ? { body }
          : {}),
        ...(comments
          ? { comments }
          : {}),
      }),
  }),

  defineOp({
    name: 'threads.submitReview',
    description: 'Submit a pending review',
    write: true,
    args: [
      threadArg(),
      textArg('review', { placeholder: 'review id' }),
      requiredSelect('event', ['approve', 'request_changes', 'comment']),
      optionalText('body', { placeholder: 'review body' }),
    ],
    run: (provider, { thread, review, event, body }) =>
      provider.threads.submitReview({
        forge: thread.forge,
        instance: thread.instance,
        thread,
        id: review,
      }, event, body),
  }),

  defineOp({
    name: 'threads.approve',
    description: 'Approve a pull request',
    write: true,
    args: [
      threadArg(),
      optionalText('body', { placeholder: 'review body' }),
    ],
    run: (provider, { thread, body }) => provider.threads.approve(thread, body),
  }),

  defineOp({
    name: 'threads.replyToReviewComment',
    description: 'Reply to a review comment',
    write: true,
    args: [
      threadArg(),
      textArg('comment', { placeholder: 'review comment id' }),
      textArg('body', { placeholder: 'reply body' }),
      optionalText('inReplyTo', { placeholder: 'comment id' }),
    ],
    run: (provider, { thread, comment, body, inReplyTo }) =>
      provider.threads.replyToReviewComment(thread, {
        ref: {
          forge: thread.forge,
          instance: thread.instance,
          thread,
          id: comment,
        },
        ...(inReplyTo
          ? { inReplyTo }
          : {}),
      }, body),
  }),

  defineOp({
    name: 'threads.resolveReviewThread',
    description: 'Resolve a review thread',
    write: true,
    args: [
      threadArg(),
      textArg('id', { placeholder: 'review thread id' }),
    ],
    run: (provider, { thread, id }) => provider.threads.resolveReviewThread(thread, id),
  }),

  defineOp({
    name: 'threads.unresolveReviewThread',
    description: 'Unresolve a review thread',
    write: true,
    args: [
      threadArg(),
      textArg('id', { placeholder: 'review thread id' }),
    ],
    run: (provider, { thread, id }) => provider.threads.unresolveReviewThread(thread, id),
  }),
]

export const notificationWriteOps: OpDef[] = [
  defineOp({
    name: 'notifications.markRead',
    description: 'Mark a notification as read',
    write: true,
    args: [
      textArg('id', { placeholder: 'notification id' }),
    ],
    run: (provider, { id }) => provider.notifications.markRead({ forge: provider.forge, instance: provider.instance, id }),
  }),

  defineOp({
    name: 'notifications.markDone',
    description: 'Mark a notification as done',
    write: true,
    args: [
      textArg('id', { placeholder: 'notification id' }),
    ],
    run: (provider, { id }) => provider.notifications.markDone({ forge: provider.forge, instance: provider.instance, id }),
  }),

  defineOp({
    name: 'notifications.unsubscribe',
    description: 'Unsubscribe from a notification thread',
    write: true,
    args: [
      textArg('id', { placeholder: 'notification id' }),
    ],
    run: (provider, { id }) => provider.notifications.unsubscribe({ forge: provider.forge, instance: provider.instance, id }),
  }),

  defineOp({
    name: 'notifications.markAllRead',
    description: 'Mark all notifications as read',
    write: true,
    args: [
      optionalRepoArg(),
    ],
    run: (provider, { repo }) => provider.notifications.markAllRead(repo
      ? { repo }
      : {}),
  }),

  defineOp({
    name: 'notifications.markAllDone',
    description: 'Mark all notifications as done',
    write: true,
    args: [
      optionalRepoArg(),
    ],
    run: (provider, { repo }) => provider.notifications.markAllDone(repo
      ? { repo }
      : {}),
  }),
]

export const checksWriteOps: OpDef[] = [
  defineOp({
    name: 'checks.report',
    description: 'Report a check status on a commit',
    write: true,
    args: [
      repoArg(),
      textArg('sha', { placeholder: 'commit sha' }),
      textArg('name', { placeholder: 'check name' }),
      requiredSelect('state', [
        'pending',
        'success',
        'failure',
        'neutral',
      ]),
      optionalText('description', { placeholder: 'short description' }),
      optionalText('url', { placeholder: 'https://...' }),
      optionalText('externalId', { placeholder: 'external id' }),
    ],
    run: (provider, { repo, sha, name, state, description, url, externalId }) =>
      provider.checks.report(repo, sha, {
        name,
        state,
        ...(description
          ? { description }
          : {}),
        ...(url
          ? { url }
          : {}),
        ...(externalId
          ? { externalId }
          : {}),
      }),
  }),

  defineOp({
    name: 'checks.rerun',
    description: 'Rerun a check',
    write: true,
    args: [
      repoArg(),
      textArg('id', { placeholder: 'check id' }),
      selectArg('type', ['check_run', 'status', 'job', 'policy']),
      optionalText('app', { placeholder: 'app slug' }),
    ],
    run: (provider, { repo, id, type, app }) =>
      provider.checks.rerun({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id,
        type: type ?? 'check_run',
        ...(app
          ? { app }
          : {}),
      }),
  }),

  defineOp({
    name: 'ci.rerunFailed',
    description: 'Rerun failed jobs of a CI run',
    write: true,
    args: [
      repoArg(),
      textArg('run', { placeholder: 'run id' }),
    ],
    run: (provider, { repo, run }) =>
      provider.ci.rerunFailed({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id: run,
      }),
  }),
]

export const contentWriteOps: OpDef[] = [
  defineOp({
    name: 'contents.commitFiles',
    description: 'Commit file changes to a branch',
    write: true,
    args: [
      repoArg(),
      textArg('branch', { placeholder: 'main' }),
      textArg('message', { placeholder: 'commit message' }),
      fileChangesArg('changes', '[{"path":"file.txt","content":"hello"}]'),
      optionalText('expectedHead', { placeholder: 'expected branch sha' }),
      optionalText('createFrom', { placeholder: 'branch, tag or sha' }),
      optionalText('authorName', { placeholder: 'author name' }),
      optionalText('authorEmail', { placeholder: 'author email' }),
    ],
    run: (provider, { repo, branch, message, changes, expectedHead, createFrom, authorName, authorEmail }) => {
      if ((authorName && !authorEmail) || (authorEmail && !authorName)) {
        throw new OpInputError('authorName and authorEmail must be set together')
      }
      return provider.contents.commitFiles(repo, {
        branch,
        message,
        changes,
        ...(expectedHead
          ? { expectedHead }
          : {}),
        ...(createFrom
          ? { createFrom }
          : {}),
        ...(authorName && authorEmail
          ? {
              author: { name: authorName, email: authorEmail },
            }
          : {}),
      })
    },
  }),

  defineOp({
    name: 'commits.createComment',
    description: 'Comment on a commit',
    write: true,
    args: [
      repoArg(),
      shaArg(),
      textArg('body', { placeholder: 'comment body' }),
    ],
    run: (provider, { repo, sha, body }) => provider.commits.createComment(commitRef(repo, sha), body),
  }),

  defineOp({
    name: 'commits.updateComment',
    description: 'Edit a commit comment',
    write: true,
    args: [
      repoArg(),
      shaArg(),
      textArg('comment', { placeholder: 'comment id' }),
      textArg('body', { placeholder: 'new body' }),
    ],
    run: (provider, { repo, sha, comment, body }) =>
      provider.commits.updateComment({
        forge: repo.forge,
        instance: repo.instance,
        commit: commitRef(repo, sha),
        id: comment,
      }, body),
  }),

  defineOp({
    name: 'commits.deleteComment',
    description: 'Delete a commit comment',
    write: true,
    args: [
      repoArg(),
      shaArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { repo, sha, comment }) =>
      provider.commits.deleteComment({
        forge: repo.forge,
        instance: repo.instance,
        commit: commitRef(repo, sha),
        id: comment,
      }),
  }),

  defineOp({
    name: 'commits.hideComment',
    description: 'Hide a commit comment',
    write: true,
    args: [
      repoArg(),
      shaArg(),
      textArg('comment', { placeholder: 'comment id' }),
      requiredSelect('reason', HIDE_REASONS),
    ],
    run: (provider, { repo, sha, comment, reason }) =>
      provider.commits.hideComment({
        forge: repo.forge,
        instance: repo.instance,
        commit: commitRef(repo, sha),
        id: comment,
      }, reason),
  }),

  defineOp({
    name: 'commits.unhideComment',
    description: 'Unhide a commit comment',
    write: true,
    args: [
      repoArg(),
      shaArg(),
      textArg('comment', { placeholder: 'comment id' }),
    ],
    run: (provider, { repo, sha, comment }) =>
      provider.commits.unhideComment({
        forge: repo.forge,
        instance: repo.instance,
        commit: commitRef(repo, sha),
        id: comment,
      }),
  }),
]

export const releaseWriteOps: OpDef[] = [
  defineOp({
    name: 'releases.create',
    description: 'Create a release',
    write: true,
    args: [
      repoArg(),
      textArg('tag', { placeholder: 'v1.0.0' }),
      optionalText('name', { placeholder: 'release name' }),
      optionalText('body', { placeholder: 'release notes' }),
      boolArg('draft'),
      boolArg('prerelease'),
      optionalText('target', { placeholder: 'branch or sha' }),
    ],
    run: (provider, { repo, tag, name, body, draft, prerelease, target }) =>
      provider.releases.create(repo, {
        tag,
        ...(name
          ? { name }
          : {}),
        ...(body !== undefined
          ? { body }
          : {}),
        ...(draft !== undefined
          ? { draft }
          : {}),
        ...(prerelease !== undefined
          ? { prerelease }
          : {}),
        ...(target
          ? { target }
          : {}),
      }),
  }),

  defineOp({
    name: 'releases.update',
    description: 'Update a release',
    write: true,
    args: [
      repoArg(),
      textArg('id', { placeholder: 'release id' }),
      optionalText('tag', { placeholder: 'v1.0.0' }),
      optionalText('name', { placeholder: 'release name' }),
      optionalText('body', { placeholder: 'release notes' }),
      boolArg('draft'),
      boolArg('prerelease'),
      optionalText('target', { placeholder: 'branch or sha' }),
    ],
    run: (provider, { repo, id, tag, name, body, draft, prerelease, target }) =>
      provider.releases.update({
        forge: repo.forge,
        instance: repo.instance,
        repo,
        id,
      }, {
        ...(tag
          ? { tag }
          : {}),
        ...(name
          ? { name }
          : {}),
        ...(body !== undefined
          ? { body }
          : {}),
        ...(draft !== undefined
          ? { draft }
          : {}),
        ...(prerelease !== undefined
          ? { prerelease }
          : {}),
        ...(target
          ? { target }
          : {}),
      }),
  }),
]

export const webhookWriteOps: OpDef[] = [
  defineOp({
    name: 'webhooks.create',
    description: 'Create a webhook on a repository',
    write: true,
    args: [
      repoArg(),
      textArg('url', { placeholder: 'https://example.com/hook' }),
      choiceListArg('events', EVENT_KINDS, 'comment,push'),
      optionalListArg('nativeEvents', 'issues,release'),
      optionalText('secret', { placeholder: 'signing secret' }),
      selectArg('contentType', ['json', 'form']),
      boolArg('active'),
    ],
    run: (provider, { repo, url, events, nativeEvents, secret, contentType, active }) =>
      provider.webhooks.create(repo, {
        url,
        ...(events
          ? { events }
          : {}),
        ...(nativeEvents
          ? { nativeEvents }
          : {}),
        ...(secret
          ? { secret }
          : {}),
        ...(contentType
          ? { contentType }
          : {}),
        ...(active !== undefined
          ? { active }
          : {}),
      }),
  }),

  defineOp({
    name: 'webhooks.update',
    description: 'Update a webhook',
    write: true,
    args: [
      repoArg(),
      textArg('hook', { placeholder: 'webhook id' }),
      optionalText('url', { placeholder: 'https://example.com/hook' }),
      choiceListArg('events', EVENT_KINDS, 'comment,push'),
      optionalListArg('nativeEvents', 'issues,release'),
      optionalText('secret', { placeholder: 'signing secret' }),
      selectArg('contentType', ['json', 'form']),
      boolArg('active'),
    ],
    run: (provider, { repo, hook, url, events, nativeEvents, secret, contentType, active }) =>
      provider.webhooks.update(webhookRef(repo, hook), {
        ...(url
          ? { url }
          : {}),
        ...(events
          ? { events }
          : {}),
        ...(nativeEvents
          ? { nativeEvents }
          : {}),
        ...(secret
          ? { secret }
          : {}),
        ...(contentType
          ? { contentType }
          : {}),
        ...(active !== undefined
          ? { active }
          : {}),
      }),
  }),

  defineOp({
    name: 'webhooks.delete',
    description: 'Delete a webhook',
    write: true,
    args: [
      repoArg(),
      textArg('hook', { placeholder: 'webhook id' }),
    ],
    run: (provider, { repo, hook }) => provider.webhooks.delete(webhookRef(repo, hook)),
  }),

  defineOp({
    name: 'webhooks.rotateSecret',
    description: 'Rotate a webhook signing secret',
    write: true,
    args: [
      repoArg(),
      textArg('hook', { placeholder: 'webhook id' }),
      textArg('secret', { placeholder: 'new signing secret' }),
    ],
    run: (provider, { repo, hook, secret }) => provider.webhooks.rotateSecret(webhookRef(repo, hook), secret),
  }),

  defineOp({
    name: 'webhooks.redeliver',
    description: 'Redeliver a webhook delivery',
    write: true,
    args: [
      repoArg(),
      textArg('hook', { placeholder: 'webhook id' }),
      textArg('delivery', { placeholder: 'delivery id' }),
      optionalText('guid', { placeholder: 'delivery guid' }),
    ],
    run: (provider, { repo, hook, delivery, guid }) =>
      provider.webhooks.redeliver({
        forge: repo.forge,
        instance: repo.instance,
        hook: webhookRef(repo, hook),
        id: delivery,
        ...(guid
          ? { guid }
          : {}),
      }),
  }),
]

export const ops: OpDef[] = [
  ...reposOps,
  ...threadsOps,
  ...contentsOps,
  ...commitsOps,
  ...releasesOps,
  ...checksOps,
  ...ciOps,
  ...searchOps,
  ...securityOps,
  ...notificationsOps,
  ...accountsOps,
  ...orgsOps,
  ...webhooksOps,
  ...providerOps,
  ...repoWriteOps,
  ...accountWriteOps,
  ...threadWriteOps,
  ...notificationWriteOps,
  ...checksWriteOps,
  ...contentWriteOps,
  ...releaseWriteOps,
  ...webhookWriteOps,
]

export const opsByName = new Map(ops.map(op => [op.name, op]))

export function opMetadata(): OpMeta[] {
  return ops.map(({ name, group, description, args, write }) => ({
    name,
    group,
    description,
    args,
    ...(write
      ? { write: true }
      : {}),
  }))
}
