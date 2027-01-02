<script setup lang="ts">
import { pretty } from '~/utils/forges'

const emit = defineEmits<{
  openExplorer: [payload: { op: string, params: Record<string, string | undefined> }]
}>()

const {
  browse,
  repoOps,
  threadOps,
  isThreadList,
  emptyText,
  loadRepos,
  loadRepoList,
  openRepo,
  openThread,
  backToRepos,
  backToRepo,
  loadMore,
  selectRepoView,
  selectThreadView,
} = useBrowse()

function openInExplorer(): void {
  const op = browse.mode === 'repo'
    ? (repoOps[browse.repoTab] ?? 'threads.list')
    : (threadOps[browse.threadTab] ?? 'threads.comments')
  emit('openExplorer', {
    op,
    params: { repo: browse.repoKey, thread: browse.threadKey },
  })
}
</script>

<template>
  <section aria-label="Browse">
    <div class="card">
      <template v-if="browse.mode === 'repos'">
        <div class="toolbar">
          <input
            v-model="browse.owner"
            class="field grow"
            aria-label="Owner or namespace"
            placeholder="owner / namespace (empty = demo repo owner)"
            @keyup.enter="loadRepos()"
          >
          <button class="btn primary" :disabled="browse.loading" @click="loadRepos()">
            list repos
          </button>
        </div>
      </template>

      <div v-else class="context-head">
        <div class="toolbar">
          <button v-if="browse.mode === 'repo'" class="btn" @click="backToRepos()">
            ← repos
          </button>
          <button v-else class="btn" @click="backToRepo()">
            ← {{ browse.thread?.ref?.repo?.name ?? 'repo' }}
          </button>
        </div>
        <template v-if="browse.mode === 'repo'">
          <template v-if="browse.repo">
            <h2 class="context-title">
              <span class="crumb">{{ browse.repo.ref.owner }}/{{ browse.repo.ref.name }}</span>
              <span class="badge outline">{{ browse.repo.visibility }}</span>
            </h2>
            <p v-if="browse.repo.description || browse.repo.defaultBranch" class="row-meta">
              {{ browse.repo.description }}<template v-if="browse.repo.defaultBranch">
                · default branch <code>{{ browse.repo.defaultBranch }}</code>
              </template>
            </p>
          </template>
          <template v-else-if="browse.loading">
            <div class="skeleton sk-heading" aria-hidden="true" />
            <div class="skeleton sk-meta" aria-hidden="true" />
          </template>
        </template>
        <template v-if="browse.mode === 'thread'">
          <template v-if="browse.thread">
            <h2 class="context-title">
              <span class="crumb">#{{ browse.thread.ref.displayNumber ?? browse.thread.ref.number }} {{ browse.thread.title }}</span>
              <span class="badge outline">{{ browse.thread.kind }}</span>
              <span class="badge" :class="browse.thread.state === 'open' ? 'ok' : 'outline'">{{ browse.thread.state }}</span>
            </h2>
          </template>
          <template v-else-if="browse.loading">
            <div class="skeleton sk-heading" aria-hidden="true" />
          </template>
        </template>
      </div>

      <div v-if="browse.mode === 'repo'" class="row subtabs">
        <select v-model="browse.threadState" class="field" aria-label="Filter threads by state" @change="loadRepoList()">
          <option value="all">
            state: all
          </option><option value="open">
            state: open
          </option><option value="closed">
            state: closed
          </option><option value="merged">
            state: merged
          </option>
        </select>
        <select v-model="browse.threadKind" class="field" aria-label="Filter threads by kind" @change="loadRepoList()">
          <option value="">
            kind: any
          </option><option value="issue">
            kind: issue
          </option><option value="pull_request">
            kind: pull_request
          </option><option value="discussion">
            kind: discussion
          </option>
        </select>
        <button
          v-for="(op, name) in repoOps"
          :key="name"
          class="pill"
          :class="{ active: browse.repoTab === name }"
          :aria-pressed="browse.repoTab === name"
          @click="browse.repoTab = name; selectRepoView()"
        >
          {{ name }}
        </button>
      </div>

      <div v-if="browse.mode === 'thread'" class="row subtabs">
        <button
          v-for="(op, name) in threadOps"
          :key="name"
          class="pill"
          :class="{ active: browse.threadTab === name }"
          :aria-pressed="browse.threadTab === name"
          @click="browse.threadTab = name; selectThreadView()"
        >
          {{ name }}
        </button>
      </div>

      <p v-if="browse.error" class="error" role="alert">
        {{ browse.error.name }}: {{ browse.error.message }}
      </p>
      <p class="sr-only" role="status">
        {{ browse.loading ? 'Loading…' : '' }}
      </p>

      <div v-if="browse.mode === 'repos'">
        <ul v-if="browse.repos.length || browse.loading" class="list">
          <li v-for="item in browse.repos" :key="item.key">
            <div class="row-main">
              <button v-if="item.key" class="link" @click="openRepo(item.key)">
                {{ item.ref.owner }}/{{ item.ref.name }}
              </button>
              <span class="badge outline">{{ item.visibility }}</span>
            </div>
            <p v-if="item.description" class="row-meta">
              {{ item.description }}
            </p>
          </li>
          <template v-if="browse.loading && !browse.repos.length">
            <li v-for="n in 4" :key="`repo-sk-${n}`" class="skeleton-row" aria-hidden="true">
              <div class="skeleton sk-title" />
              <div class="skeleton sk-meta" />
            </li>
          </template>
        </ul>
        <p v-else-if="!browse.error" class="empty-state">
          {{ emptyText }}
        </p>
      </div>

      <div v-else>
        <ul v-if="browse.items.length || browse.loading" class="list">
          <li v-for="(item, index) in browse.items" :key="item.key ?? item.id ?? index">
            <template v-if="isThreadList && item.ref">
              <div class="row-main">
                <button v-if="item.key" class="link" @click="openThread(item.key)">
                  #{{ item.ref.displayNumber ?? item.ref.number }} {{ item.title }}
                </button>
                <span class="badge outline">{{ item.kind }}</span>
                <span class="badge" :class="item.state === 'open' ? 'ok' : 'outline'">{{ item.state }}</span>
              </div>
              <p class="row-meta">
                <template v-if="item.author?.login">
                  {{ item.author.login }}
                </template>
                <template v-if="item.author?.login && item.updatedAt">
                  ·
                </template>
                <template v-if="item.updatedAt">
                  updated {{ item.updatedAt }}
                </template>
              </p>
            </template>
            <template v-else>
              <pre>{{ pretty(item) }}</pre>
            </template>
          </li>
          <template v-if="browse.loading && !browse.items.length">
            <template v-if="isThreadList">
              <li v-for="n in 4" :key="`thread-sk-${n}`" class="skeleton-row" aria-hidden="true">
                <div class="skeleton sk-title" />
                <div class="skeleton sk-meta" />
              </li>
            </template>
            <template v-else>
              <li v-for="n in 2" :key="`block-sk-${n}`" aria-hidden="true">
                <div class="skeleton sk-block" />
              </li>
            </template>
          </template>
        </ul>
        <p v-else-if="!browse.error" class="empty-state">
          {{ emptyText }}
        </p>
      </div>

      <div v-if="browse.cursor || browse.items.length || browse.repos.length" class="actions-row">
        <button v-if="browse.cursor" class="btn" :disabled="browse.loading" @click="loadMore()">
          {{ browse.loading ? 'loading…' : 'load more' }}
        </button>
        <button v-if="browse.mode !== 'repos'" class="link small" @click="openInExplorer()">
          open last call in explorer
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.context-head {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.context-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-width: 0;
}

.crumb {
  font-size: var(--text-xl);
  line-height: 1.35;
  font-weight: 600;
  color: var(--ui-text-highlighted);
  overflow-wrap: anywhere;
  min-width: 0;
}

.subtabs {
  margin-top: var(--space-4);
}

.list {
  list-style: none;
  padding: 0;
  margin: var(--space-4) 0 0;
}

.list li {
  padding-block: var(--space-4);
  border-bottom: 1px solid var(--ui-border-subtle);
}

.list li:last-child {
  border-bottom: none;
}

.row-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-width: 0;
}

.row-meta {
  margin: var(--space-1) 0 0;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--ui-text-muted);
  overflow-wrap: anywhere;
}

.actions-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-4);
}
</style>
