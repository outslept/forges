<script setup lang="ts">
import type { PlaygroundTab } from '~/types'
import forgesDark from '~/assets/brand/forges-dark.svg'
import forgesLight from '~/assets/brand/forges-light.svg'

const props = defineProps<{
  tab: PlaygroundTab
  showRaw: boolean
  hasProviders: boolean
  pending: boolean
}>()

const emit = defineEmits<{
  'update:tab': [tab: PlaygroundTab]
  'update:showRaw': [value: boolean]
  'refresh': []
}>()

const tabs: PlaygroundTab[] = [
  'overview',
  'browse',
  'explorer',
  'capabilities',
]

const raw = computed({
  get: () => props.showRaw,
  set: (value: boolean) => emit('update:showRaw', value),
})
</script>

<template>
  <header class="topbar">
    <div class="shell topbar-row">
      <span class="brand">
        <picture>
          <source :srcset="forgesDark" media="(prefers-color-scheme: dark)">
          <img :src="forgesLight" alt="forges" class="logo">
        </picture>
        <span class="wordmark">playground</span>
      </span>
      <nav v-if="hasProviders" class="tabs" aria-label="Playground sections">
        <button
          v-for="name in tabs"
          :key="name"
          :class="{ active: tab === name }"
          :aria-current="tab === name ? 'page' : undefined"
          @click="emit('update:tab', name)"
        >
          {{ name }}
        </button>
      </nav>
      <div class="topbar-actions">
        <label class="check"><input v-model="raw" type="checkbox"> show raw payloads</label>
        <button class="btn" :disabled="pending" @click="emit('refresh')">
          refresh
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--ui-bg);
  border-bottom: 1px solid var(--ui-border);
}

.topbar-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  padding-block: var(--space-3);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

.logo {
  display: block;
  flex-shrink: 0;
  height: 22px;
}

.wordmark {
  font-size: var(--text-lg);
  font-weight: 500;
  line-height: 1.2;
  color: var(--ui-text-muted);
}

.tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-inline: auto;
  padding: 3px;
  max-width: 100%;
  overflow-x: auto;
  background: var(--ui-bg-inset);
  border: 1px solid var(--ui-border-subtle);
  border-radius: var(--radius);
}

.tabs button {
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  color: var(--ui-text-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: calc(var(--radius) - 2px);
  padding: var(--space-1) var(--space-3);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.tabs button.active {
  color: var(--ui-text-highlighted);
  background: var(--ui-tab-active);
  border-color: var(--ui-border);
  font-weight: 600;
  box-shadow: var(--ui-shadow-sm);
}

.topbar-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  line-height: 1.25;
  color: var(--ui-text);
  background: var(--ui-bg);
  border: 1px solid var(--ui-border-strong);
  border-radius: var(--radius);
  padding: 0.4375rem 0.625rem;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

input[type='checkbox'] {
  accent-color: var(--ui-accent);
  width: 0.875rem;
  height: 0.875rem;
  margin: 0;
}

@media (max-width: 900px) {
  .topbar-row {
    row-gap: var(--space-3);
  }

  .tabs {
    order: 3;
    flex: 1 0 100%;
    margin-inline: 0;
  }

  .topbar-actions {
    margin-inline-start: auto;
  }
}

@media (hover: hover) and (pointer: fine) {
  .tabs button:not(.active):hover {
    color: var(--ui-text-highlighted);
    background: color-mix(in oklab, var(--ui-tab-active) 55%, var(--ui-bg-inset));
  }

  .check:hover {
    background: var(--ui-bg-subtle);
  }
}
</style>
