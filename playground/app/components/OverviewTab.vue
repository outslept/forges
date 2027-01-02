<script setup lang="ts">
import type { SummaryProvider } from '#shared/types'
import { summarizeCapabilities } from '~/utils/capabilities'
import { iconFor } from '~/utils/forges'

interface LiveEntry {
  cursor: string
  kind: string
  summary?: string
}

const { data: summaryData } = useSummary()
const showRaw = useShowRaw()
const { providers } = useForges()
const tab = useTab()

const cards = computed(() => (summaryData.value?.providers ?? []).map((item: SummaryProvider) => ({
  item,
  info: providers.value.find(candidate => candidate.key === item.key),
  capabilities: summarizeCapabilities(item.capabilities),
})))

function openCapabilities(): void {
  tab.value = 'capabilities'
}

const live = reactive<Record<string, LiveEntry[]>>({})
const streams: EventSource[] = []

onMounted(() => {
  for (const item of summaryData.value?.providers ?? []) {
    if (!item.stream) {
      continue
    }
    const source = new EventSource(`/api/live/${item.forge}`)
    live[item.key] = []
    source.addEventListener('event', (message) => {
      const payload = JSON.parse((message as MessageEvent).data) as {
        cursor: string
        event: { kind: string, summary?: string }
      }
      const entry: LiveEntry = { cursor: payload.cursor, kind: payload.event.kind, summary: payload.event.summary }
      live[item.key] = [
        entry,
        ...(live[item.key] ?? []),
      ].slice(0, 20)
    })
    streams.push(source)
  }
})

onBeforeUnmount(() => {
  for (const source of streams) {
    source.close()
  }
})
</script>

<template>
  <section aria-label="Overview">
    <p v-for="entry in summaryData?.skipped" :key="`${entry.forge}${entry.suffix}`" class="warning">
      skipped {{ entry.forge }}{{ entry.suffix ? ` (${entry.suffix})` : '' }}: {{ entry.reason }}
    </p>
    <article v-for="card in cards" :key="card.item.key" class="card">
      <header class="card-head">
        <h2>
          <img v-if="iconFor(card.item.forge)" :src="iconFor(card.item.forge)" alt="" class="provider-icon lg">
          <span class="provider-url">{{ card.info?.baseUrl ?? card.item.instance }}</span>
          <span v-if="card.info" class="badge outline">{{ card.info.authKind }}</span>
          <span v-if="card.item.capabilities.experimental" class="badge warn">experimental</span>
        </h2>
      </header>
      <p v-for="error in card.item.errors" :key="error.name + error.message" class="error" role="alert">
        {{ error.name }}: {{ error.message }}
      </p>

      <dl class="facts">
        <div v-if="card.item.repo" class="fact">
          <dt>Demo repo</dt>
          <dd><code>{{ card.item.repo }}</code></dd>
        </div>
        <div class="fact">
          <dt>Available ops</dt>
          <dd>
            <div class="cap-chips">
              <span
                v-for="group in card.capabilities.opsGroups"
                :key="group.key"
                class="cap-chip"
                :title="`${group.label}: ${group.enabled.join(', ')}`"
              >
                {{ group.label }} <b>{{ group.enabled.length }}</b>
              </span>
              <span
                v-for="verb in card.capabilities.streamVerbs"
                :key="verb"
                class="cap-chip"
                :title="`sources.${verb}`"
              >
                stream <b>on</b>
              </span>
            </div>
            <p class="fact-note">
              Verbs enabled with the current credentials; the
              <button class="link" @click="openCapabilities">
                full capability matrix
              </button>
              also lists disabled and not-applicable verbs.
            </p>
          </dd>
        </div>
        <div class="fact">
          <dt>Live stream</dt>
          <dd>
            <span v-if="card.capabilities.stream" class="badge ok">available</span>
            <span v-else class="muted">not available</span>
          </dd>
        </div>
        <div class="fact">
          <dt>Notifications</dt>
          <dd>
            <template v-if="card.capabilities.notifications">
              <span v-for="verb in card.capabilities.notifications.enabled" :key="verb" class="badge ok">{{ verb }}</span>
            </template>
            <span v-else class="muted">not available in this setup</span>
          </dd>
        </div>
        <div v-if="card.capabilities.authKinds.length" class="fact">
          <dt>Auth methods</dt>
          <dd><span v-for="kind in card.capabilities.authKinds" :key="kind" class="badge outline">{{ kind }}</span></dd>
        </div>
        <div v-if="card.capabilities.limits.length" class="fact">
          <dt>Limits</dt>
          <dd>
            <span v-for="limit in card.capabilities.limits" :key="limit.key" class="mono fact-mono">
              {{ limit.label }} {{ limit.text }}
            </span>
          </dd>
        </div>
      </dl>

      <section v-if="card.item.latest && card.item.latest.type !== 'none'" class="section">
        <h3>{{ card.item.latest.type === 'notifications' ? 'Latest notifications' : `Latest threads in ${card.item.latest.repo}` }}</h3>
        <ul class="plain">
          <li v-for="entry in card.item.latest.items" :key="entry.key">
            <span>{{ entry.title }}</span>
            <small>{{ entry.reason ?? entry.state }} · {{ entry.updatedAt }}</small>
            <pre v-if="showRaw">{{ entry.raw }}</pre>
          </li>
          <li v-if="!card.item.latest.items.length" class="muted">
            Nothing yet.
          </li>
        </ul>
        <p v-for="warning in card.item.latest.warnings" :key="warning.code + warning.message" class="warning">
          {{ warning.code }}: {{ warning.message }}
        </p>
      </section>

      <section v-if="card.item.checks" class="section">
        <h3>
          Checks on “{{ card.item.checks.title }}”
          <small v-if="card.item.checks.summary">{{ card.item.checks.summary.state }}{{ card.item.checks.summary.total === undefined ? '' : ` · ${card.item.checks.summary.failed} of ${card.item.checks.summary.total} failed` }}</small>
        </h3>
        <ul class="plain">
          <li v-for="check in card.item.checks.items" :key="check.name">
            <a v-if="check.url" :href="check.url" target="_blank" rel="noreferrer">{{ check.name }}</a><span v-else>{{ check.name }}</span>
            <span class="badge outline">{{ check.state }}</span>
            <pre v-if="showRaw">{{ check.raw }}</pre>
          </li>
        </ul>
      </section>

      <section v-if="card.item.release" class="section">
        <h3>Latest release</h3>
        <p>
          <a v-if="card.item.release.url" :href="card.item.release.url" target="_blank" rel="noreferrer">{{ card.item.release.name ?? card.item.release.tag }}</a><span v-else>{{ card.item.release.name ?? card.item.release.tag }}</span>
          <small> · {{ card.item.release.tag }} · {{ card.item.release.publishedAt }} · {{ card.item.release.assets?.length ?? 0 }} assets</small>
        </p>
      </section>

      <section v-if="card.item.alerts" class="section">
        <h3>Open security alerts</h3>
        <ul class="plain">
          <li v-for="alert in card.item.alerts.items" :key="alert.kind + alert.ref.id">
            <a v-if="alert.url" :href="alert.url" target="_blank" rel="noreferrer">{{ alert.title }}</a><span v-else>{{ alert.title }}</span>
            <small>{{ alert.kind }} · {{ alert.severity }}</small>
          </li>
          <li v-if="!card.item.alerts.items.length" class="muted">
            None.
          </li>
        </ul>
        <p v-for="warning in card.item.alerts.warnings" :key="warning.code + warning.message" class="warning">
          {{ warning.code }}: {{ warning.message }}
        </p>
      </section>

      <section v-if="card.item.stream" class="section">
        <h3>Live feed</h3>
        <ul class="plain">
          <li v-for="entry in live[card.item.key]" :key="entry.cursor">
            <span>{{ entry.kind }}</span>
            <small>{{ entry.summary }}</small>
          </li>
          <li v-if="!live[card.item.key]?.length" class="muted">
            Waiting for events…
          </li>
        </ul>
      </section>

      <section class="section">
        <h3>Webhooks <small><code>POST /api/webhooks/{{ card.item.forge }}</code></small></h3>
        <ul class="plain">
          <li v-for="(event, index) in card.item.webhooks" :key="index">
            <span>{{ event.kind }}</span>
            <small>{{ event.summary }} · {{ event.occurredAt }}</small>
          </li>
          <li v-if="!card.item.webhooks.length" class="muted">
            None received.
          </li>
        </ul>
      </section>
    </article>
  </section>
</template>

<style scoped>
.card-head {
  min-width: 0;
}

.card-head > p {
  margin-bottom: 0;
}

.provider-url {
  font-family: var(--font-mono);
  font-size: var(--text-lg);
  font-weight: 400;
  overflow-wrap: anywhere;
}

.section {
  margin-top: var(--space-6);
}

.facts {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: var(--space-4) 0 0;
  padding: 0;
}

.fact {
  display: grid;
  grid-template-columns: 8.5rem minmax(0, 1fr);
  gap: var(--space-3);
  align-items: baseline;
}

.fact dt {
  font-size: var(--text-sm);
  line-height: 1.5;
  font-weight: 500;
  color: var(--ui-text-muted);
}

.fact dd {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  margin: 0;
  font-size: var(--text-sm);
  color: var(--ui-text);
}

.fact-mono {
  font-size: var(--text-xs);
  color: var(--ui-text);
}

.fact-note {
  flex-basis: 100%;
  margin: 0;
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--ui-text-muted);
}

.cap-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.cap-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  line-height: 1.4;
  padding: 0.125rem var(--space-2);
  border: 1px solid var(--ui-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--ui-bg-inset);
  color: var(--ui-text-muted);
  white-space: nowrap;
}

.cap-chip b {
  font-weight: 500;
  color: var(--ui-text-highlighted);
}

.plain {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.plain li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-1) var(--space-2);
  padding-block: var(--space-2);
  min-width: 0;
}

.plain li > pre {
  flex-basis: 100%;
  width: 100%;
  max-height: 20rem;
}

.plain li.muted {
  font-size: var(--text-sm);
}

@media (max-width: 640px) {
  .fact {
    grid-template-columns: 1fr;
    gap: var(--space-1);
  }
}
</style>
