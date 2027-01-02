import type { OpError, PageResult, RepoDetails, RepoItem, ThreadDetails, ThreadItem } from '#shared/types'

export type BrowseMode = 'repos' | 'repo' | 'thread'

interface BrowseState {
  mode: BrowseMode
  owner: string
  repos: RepoItem[]
  repoKey: string | undefined
  repo: RepoDetails | null
  repoTab: string
  threadState: string
  threadKind: string
  threadKey: string | undefined
  thread: ThreadDetails | null
  threadTab: string
  items: ThreadItem[]
  cursor: string | undefined
  loading: boolean
  error: OpError | null
}

const repoOps: Record<string, string> = {
  threads: 'threads.list',
  releases: 'releases.list',
  contents: 'contents.tree',
  branches: 'contents.branches',
  tags: 'contents.tags',
  commits: 'commits.list',
  alerts: 'securityAlerts.list',
  events: 'repos.events',
  webhooks: 'webhooks.list',
}

const threadOps: Record<string, string> = {
  comments: 'threads.comments',
  checks: 'threads.checks',
  files: 'threads.files',
  commits: 'threads.commits',
  events: 'threads.events',
  reactions: 'threads.reactions',
  reviews: 'threads.reviews',
  closingIssues: 'threads.closingIssues',
  closingPullRequests: 'threads.closingPullRequests',
}

export function useBrowse() {
  const { provider, providerKey } = useSelectedProvider()
  const { callOp, supports } = useCallOp()
  const tab = useTab()
  const browseContext = useBrowseContext()

  const browse = reactive<BrowseState>({
    mode: 'repos',
    owner: '',
    repos: [],
    repoKey: undefined,
    repo: null,
    repoTab: 'threads',
    threadState: 'all',
    threadKind: '',
    threadKey: undefined,
    thread: null,
    threadTab: 'comments',
    items: [],
    cursor: undefined,
    loading: false,
    error: null,
  })

  const isThreadList = computed(() => browse.mode === 'repo' && browse.repoTab === 'threads')

  const emptyText = computed(() => {
    if (browse.mode === 'repos') {
      return 'No repositories found. Try another owner, or leave the field empty to use the demo repository\'s owner.'
    }
    if (browse.mode === 'repo') {
      return browse.repoTab === 'threads'
        ? 'No threads match these filters.'
        : 'Nothing returned for this view.'
    }
    return `No ${browse.threadTab} yet.`
  })

  function demoOwner(): string {
    return provider.value?.demoRepo?.split('/')[0] ?? ''
  }

  function clearItems(): void {
    browse.items = []
    browse.cursor = undefined
  }

  function syncContext(): void {
    browseContext.value.repoKey = browse.repoKey
    browseContext.value.threadKey = browse.threadKey
  }

  function resetBrowse(load = true): void {
    browse.mode = 'repos'
    browse.repoKey = undefined
    browse.repo = null
    browse.threadKey = undefined
    browse.thread = null
    browse.repos = []
    clearItems()
    browse.error = null
    browse.owner = demoOwner()
    syncContext()
    if (load) {
      void loadRepos()
    }
  }

  async function loadRepos(more = false): Promise<void> {
    if (!provider.value) {
      return
    }
    if (!more) {
      browse.repos = []
      browse.cursor = undefined
    }
    browse.loading = true
    browse.error = null
    const owner = browse.owner.trim() || demoOwner()
    const cursor = more ? browse.cursor : undefined
    const result = supports('repos.list') && !owner
      ? await callOp<PageResult<RepoItem>>('repos.list', { perPage: '20', cursor })
      : await callOp<PageResult<RepoItem>>('repos.byOwner', { owner, perPage: '20', cursor })
    browse.loading = false
    if (!result.ok) {
      browse.error = result.error
      return
    }
    const page = result.result
    const items = page.items ?? []
    browse.repos = more
      ? [
          ...browse.repos,
          ...items,
        ]
      : items
    browse.cursor = page.cursor
      ? JSON.stringify(page.cursor)
      : undefined
    browse.mode = 'repos'
  }

  async function loadRepoList(more = false): Promise<void> {
    if (!browse.repoKey) {
      return
    }
    if (!more) {
      clearItems()
    }
    const op = repoOps[browse.repoTab] ?? 'threads.list'
    const params: Record<string, string | undefined> = {
      repo: browse.repoKey,
      perPage: '20',
      cursor: more ? browse.cursor : undefined,
    }
    if (browse.repoTab === 'threads') {
      params.state = browse.threadState
      if (browse.threadKind) {
        params.kind = browse.threadKind
      }
    }
    browse.loading = true
    browse.error = null
    const result = await callOp<PageResult<ThreadItem>>(op, params)
    browse.loading = false
    if (!result.ok) {
      browse.error = result.error
      if (!more) {
        clearItems()
      }
      return
    }
    const page = result.result
    const items = page.items ?? []
    browse.items = more
      ? [
          ...browse.items,
          ...items,
        ]
      : items
    browse.cursor = page.cursor
      ? JSON.stringify(page.cursor)
      : undefined
  }

  async function loadThreadList(more = false): Promise<void> {
    if (!browse.threadKey) {
      return
    }
    if (!more) {
      clearItems()
    }
    const op = threadOps[browse.threadTab] ?? 'threads.comments'
    browse.loading = true
    browse.error = null
    const result = await callOp<PageResult<ThreadItem>>(op, {
      thread: browse.threadKey,
      perPage: '20',
      cursor: more ? browse.cursor : undefined,
    })
    browse.loading = false
    if (!result.ok) {
      browse.error = result.error
      if (!more) {
        clearItems()
      }
      return
    }
    const page = result.result
    const items = page.items ?? []
    browse.items = more
      ? [
          ...browse.items,
          ...items,
        ]
      : items
    browse.cursor = page.cursor
      ? JSON.stringify(page.cursor)
      : undefined
  }

  function enterRepoShell(mode: BrowseMode, repoKey: string, threadKey?: string): void {
    browse.mode = mode
    browse.repoKey = repoKey
    browse.threadKey = threadKey
    browse.repo = null
    browse.thread = null
    clearItems()
    browse.error = null
    browse.loading = true
    syncContext()
  }

  async function openRepo(key: string): Promise<void> {
    enterRepoShell('repo', key)
    browse.repoTab = 'threads'
    const result = await callOp<RepoDetails>('repos.get', { repo: key })
    if (!result.ok) {
      browse.error = result.error
      browse.loading = false
      return
    }
    browse.repo = result.result
    await loadRepoList()
  }

  async function openThread(key: string): Promise<void> {
    enterRepoShell('thread', browse.repoKey ?? '', key)
    browse.threadTab = 'comments'
    const result = await callOp<ThreadDetails>('threads.get', { thread: key })
    if (!result.ok) {
      browse.error = result.error
      browse.loading = false
      return
    }
    browse.thread = result.result
    await loadThreadList()
  }

  function backToRepos(): void {
    browse.mode = 'repos'
    browse.repoKey = undefined
    browse.threadKey = undefined
    clearItems()
    syncContext()
  }

  function backToRepo(): void {
    browse.mode = 'repo'
    browse.threadKey = undefined
    browse.thread = null
    clearItems()
    browse.error = null
    syncContext()
    void loadRepoList()
  }

  function loadMore(): void {
    if (browse.mode === 'repos') {
      void loadRepos(true)
    }
    else if (browse.mode === 'repo') {
      void loadRepoList(true)
    }
    else {
      void loadThreadList(true)
    }
  }

  function selectRepoView(): void {
    browse.cursor = undefined
    void loadRepoList()
  }

  function selectThreadView(): void {
    browse.cursor = undefined
    void loadThreadList()
  }

  watch(() => providerKey.value, () => {
    resetBrowse(tab.value === 'browse')
  })

  watch(() => tab.value, (value) => {
    if (value === 'browse' && browse.mode === 'repos' && !browse.repos.length && !browse.loading) {
      resetBrowse()
    }
  })

  return {
    browse,
    repoOps,
    threadOps,
    isThreadList,
    emptyText,
    loadRepos,
    loadRepoList,
    loadThreadList,
    openRepo,
    openThread,
    backToRepos,
    backToRepo,
    loadMore,
    selectRepoView,
    selectThreadView,
  }
}
