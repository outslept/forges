<script setup lang="ts">
import type { ForgeProviderInfo } from '#shared/types'
import { iconFor } from '~/utils/forges'

defineProps<{
  providers: ForgeProviderInfo[]
  label?: string
}>()

const selected = defineModel<string>({ required: true })
</script>

<template>
  <div class="provider-picker">
    <p id="provider-label" class="label">
      {{ label ?? 'Provider' }}
    </p>
    <div class="providers" role="group" aria-labelledby="provider-label">
      <button
        v-for="item in providers"
        :key="item.key"
        class="provider-chip"
        :class="{ active: selected === item.key }"
        :aria-pressed="selected === item.key"
        @click="selected = item.key"
      >
        <img v-if="iconFor(item.forge)" :src="iconFor(item.forge)" alt="" class="provider-icon">
        <span class="provider-name">{{ item.key }}</span>
        <span class="badge outline">{{ item.authKind }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.provider-picker {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.providers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.provider-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--ui-text-muted);
  background: var(--ui-bg);
  border: 1px solid var(--ui-border-strong);
  border-radius: var(--radius);
  padding: var(--space-2) var(--space-3);
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.15s var(--ease-out);
}

.provider-chip:active {
  transform: scale(0.97);
}

.provider-chip.active {
  border-color: var(--ui-accent);
  background: var(--ui-accent-soft);
  color: var(--ui-accent-strong);
}

.provider-chip.active .badge.outline {
  border-color: color-mix(in oklab, var(--ui-accent) 45%, var(--ui-bg));
  color: var(--ui-accent-strong);
}

.provider-name {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 400;
}

@media (hover: hover) and (pointer: fine) {
  .provider-chip:not(.active):hover {
    background: var(--ui-bg-subtle);
    color: var(--ui-text-highlighted);
  }
}
</style>
