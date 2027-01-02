<script setup lang="ts">
import { supportBadge } from '~/utils/capabilities'
import { pretty } from '~/utils/forges'

const { provider } = useSelectedProvider()
const ops = useOps()
const capView = ref<'table' | 'raw'>('table')

function toggleView(): void {
  capView.value = capView.value === 'raw'
    ? 'table'
    : 'raw'
}
</script>

<template>
  <section aria-label="Capabilities">
    <div class="card">
      <div class="meta-row">
        <p class="meta-line">
          <span>auth <code>{{ provider?.authKind }}</code></span>
          <span>registry ops <code>{{ provider?.ops.length ?? 0 }} / {{ ops.length }}</code></span>
        </p>
        <button
          class="pill"
          :class="{ active: capView === 'raw' }"
          :aria-pressed="capView === 'raw'"
          @click="toggleView"
        >
          {{ capView === 'raw' ? 'capability matrix' : 'raw capabilities' }}
        </button>
      </div>
      <p v-if="!(provider?.verbs.length)" class="empty-state">
        No capability data for this provider.
      </p>
      <table v-else-if="capView === 'table'" class="caps">
        <thead><tr><th>verb</th><th>support</th></tr></thead>
        <tbody>
          <tr v-for="entry in provider.verbs" :key="entry.verb">
            <td class="mono">
              {{ entry.verb }}
            </td>
            <td><span class="badge" :class="supportBadge(entry.support)">{{ entry.support }}</span></td>
          </tr>
        </tbody>
      </table>
      <pre v-else class="cap-raw">{{ pretty(provider?.verbs) }}</pre>
    </div>
  </section>
</template>

<style scoped>
.meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.meta-line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-5);
  margin: 0;
  font-size: var(--text-sm);
  color: var(--ui-text-muted);
}

.cap-raw {
  margin-top: 0;
}

.caps {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--text-sm);
  margin: var(--space-2) 0 var(--space-3);
}

.caps th,
.caps td {
  text-align: start;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--ui-border-subtle);
}

.caps th {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--ui-text-muted);
}

.caps .mono {
  font-size: var(--text-caption);
}
</style>
