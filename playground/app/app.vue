<script setup lang="ts">
import type { ExplorerRequest } from '~/types'
import { PAGES } from '~/utils/forges'

const tab = useTab()
const showRaw = useShowRaw()
const { data: forgesData, providers, providerKey } = useSelectedProvider()
const page = computed(() => PAGES[tab.value])

const explorerRequest = ref<ExplorerRequest | null>(null)
const refreshing = ref(false)
let requestSeq = 0

async function refresh() {
  refreshing.value = true
  await refreshNuxtData(['forges', 'summary'])
  refreshing.value = false
}

function openInExplorer(payload: { op: string, params: Record<string, string | undefined> }) {
  explorerRequest.value = { ...payload, seq: ++requestSeq }
  tab.value = 'explorer'
}
</script>

<template>
  <div class="app">
    <AppTopbar
      v-model:tab="tab"
      v-model:show-raw="showRaw"
      :has-providers="providers.length > 0"
      :pending="refreshing"
      @refresh="refresh"
    />

    <main class="shell">
      <section v-if="!providers.length" class="card">
        <h1 class="page-title">
          No providers configured
        </h1>
        <p class="lead">
          Set <code>FORGES_*</code> environment variables that <code>providersFromEnv()</code> from <code>forges/env</code> reads, then restart. For example:
        </p>
        <pre>FORGES_GITHUB_TOKEN=github_pat_...
FORGES_GITHUB_DEMO_REPO=owner/repo</pre>
      </section>

      <template v-else>
        <div class="page-head">
          <div class="page-head-text">
            <h1 class="page-title">
              {{ page.title }}
            </h1>
            <p class="lead">
              {{ page.lead }}
            </p>
          </div>
          <ProviderPicker v-model="providerKey" :providers="providers" />
        </div>

        <p v-for="entry in forgesData?.skipped" :key="`${entry.forge}${entry.suffix}`" class="warning">
          skipped {{ entry.forge }}{{ entry.suffix ? ` (${entry.suffix})` : '' }}: {{ entry.reason }}
        </p>

        <OverviewTab v-show="tab === 'overview'" />
        <BrowseTab v-show="tab === 'browse'" @open-explorer="openInExplorer" />
        <ExplorerTab v-show="tab === 'explorer'" :request="explorerRequest" />
        <CapabilitiesTab v-show="tab === 'capabilities'" />
      </template>
    </main>
  </div>
</template>
