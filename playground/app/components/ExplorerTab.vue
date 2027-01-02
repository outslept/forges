<script setup lang="ts">
import type { OpMeta } from '#shared/types'
import type { CallResult, ExplorerRequest } from '~/types'
import { pretty } from '~/utils/forges'

const props = defineProps<{
  request: ExplorerRequest | null
}>()

const { callOp, supports, provider } = useCallOp()
const ops = useOps()
const browseContext = useBrowseContext()

const opName = ref('repos.list')
const opArgs = reactive<Record<string, string>>({})
const opOutput = ref<CallResult | null>(null)
const opRunning = ref(false)
const confirmWrite = ref(false)

const opGroups = computed(() => {
  const groups = new Map<string, OpMeta[]>()
  for (const op of ops.value) {
    const list = groups.get(op.group) ?? []
    list.push(op)
    groups.set(op.group, list)
  }
  return [
    ...groups.entries(),
  ]
})

const currentOp = computed(() => ops.value.find(op => op.name === opName.value))

function clearArgs(): void {
  for (const key of Object.keys(opArgs)) {
    delete opArgs[key]
  }
}

function fillArgs(seed: Record<string, string | undefined> = {}): void {
  clearArgs()
  for (const arg of currentOp.value?.args ?? []) {
    const seeded = seed[arg.name]
    if (seeded !== undefined) {
      opArgs[arg.name] = seeded
    }
    else if (arg.name === 'repo' && browseContext.value.repoKey) {
      opArgs.repo = browseContext.value.repoKey
    }
    else if (arg.name === 'thread' && browseContext.value.threadKey) {
      opArgs.thread = browseContext.value.threadKey
    }
  }
}

function onOpChange(): void {
  opOutput.value = null
  confirmWrite.value = false
  fillArgs()
}

async function runOpForm(): Promise<void> {
  opRunning.value = true
  try {
    opOutput.value = await callOp(opName.value, { ...opArgs }, currentOp.value?.write === true)
  }
  finally {
    opRunning.value = false
    confirmWrite.value = false
  }
}

watch(() => props.request, (request) => {
  if (!request) {
    return
  }
  opName.value = request.op
  opOutput.value = null
  confirmWrite.value = false
  fillArgs(request.params)
  void runOpForm()
})

fillArgs()
</script>

<template>
  <section aria-label="Explorer">
    <div class="card">
      <div class="op-row">
        <div class="op-select">
          <label class="label" for="op-name">Operation</label>
          <select id="op-name" v-model="opName" class="field mono-select" @change="onOpChange">
            <optgroup v-for="[group, list] in opGroups" :key="group" :label="group">
              <option v-for="op in list" :key="op.name" :value="op.name">
                {{ supports(op.name) ? '✓' : '✗' }} {{ op.write ? '[write] ' : '' }}{{ op.name }} — {{ op.description }}
              </option>
            </optgroup>
          </select>
        </div>
        <button class="btn primary" :disabled="opRunning || !provider || (currentOp?.write && !confirmWrite)" @click="runOpForm()">
          {{ opRunning ? 'running…' : currentOp?.write ? 'run write' : 'run' }}
        </button>
        <label v-if="currentOp?.write" class="confirm">
          <input v-model="confirmWrite" type="checkbox"> confirm write
        </label>
      </div>
      <p class="op-desc">
        {{ currentOp?.description }}
      </p>
      <p v-if="currentOp?.write" class="warning">
        Write operation: changes state on the forge. Requires a token with write access and *_READ_ONLY unset.
      </p>
      <p v-if="currentOp && !supports(currentOp.name)" class="warning">
        {{ provider?.forge }} reports {{ currentOp.name }} as unsupported — running it shows the error the library raises (unsupported / anonymous / read-only).
      </p>
      <div v-if="(currentOp?.args ?? []).length" class="form-grid">
        <template v-for="arg in currentOp?.args ?? []" :key="arg.name">
          <label :for="`arg-${arg.name}`">{{ arg.label ?? arg.name }}</label>
          <select v-if="arg.options" :id="`arg-${arg.name}`" v-model="opArgs[arg.name]" class="field">
            <option value="">
              (default)
            </option>
            <option v-for="option in arg.options" :key="option" :value="option">
              {{ option }}
            </option>
          </select>
          <select v-else-if="arg.type === 'bool'" :id="`arg-${arg.name}`" v-model="opArgs[arg.name]" class="field">
            <option value="">
              (default)
            </option>
            <option value="1">
              true
            </option>
            <option value="0">
              false
            </option>
          </select>
          <input
            v-else
            :id="`arg-${arg.name}`"
            v-model="opArgs[arg.name]"
            class="field"
            :placeholder="arg.placeholder"
            :type="arg.type === 'number' ? 'number' : 'text'"
          >
        </template>
      </div>

      <div class="result-panel" :aria-busy="opRunning">
        <p class="sr-only" role="status">
          {{ opRunning ? 'Running operation…' : '' }}
        </p>
        <div v-if="opOutput" class="result">
          <p v-if="opOutput.ok" class="result-line">
            <span class="badge ok">ok</span>
            <small class="muted">{{ opOutput.ms }} ms</small>
            <span v-if="opRunning" class="badge warn">running…</span>
          </p>
          <p v-else class="result-line">
            <span class="badge err">{{ opOutput.error?.name }}</span>
            <span class="error">{{ opOutput.error?.message }}</span>
            <span v-if="opOutput.error?.status" class="muted small">(status {{ opOutput.error.status }})</span>
            <small class="muted">· {{ opOutput.ms }} ms</small>
            <span v-if="opRunning" class="badge warn">running…</span>
          </p>
          <pre v-if="opOutput.ok">{{ pretty(opOutput.result) }}</pre>
        </div>
        <div v-else-if="opRunning" class="result" aria-hidden="true">
          <div class="skeleton sk-status" />
          <div class="skeleton sk-block" />
        </div>
        <p v-else class="empty-state result-empty">
          Choose an operation, fill in the arguments and press run to see the response.
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.confirm {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--ui-text);
  cursor: pointer;
}

.confirm input {
  width: 0.875rem;
  height: 0.875rem;
  margin: 0;
  accent-color: var(--ui-accent);
}

.op-row {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.op-row .btn {
  min-width: 5.75rem;
}

.op-select {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  flex: 1 1 22rem;
  min-width: 0;
}

.op-select .field {
  width: 100%;
}

.op-desc {
  margin: var(--space-2) 0 0;
  font-size: var(--text-sm);
  color: var(--ui-text-muted);
}

.form-grid {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--space-3) var(--space-4);
  align-items: center;
  margin-top: var(--space-5);
}

.form-grid label {
  font-family: var(--font-mono);
  font-size: var(--text-caption);
  color: var(--ui-text-muted);
}

.result-panel {
  display: flex;
  flex-direction: column;
  height: 22rem;
  margin-top: var(--space-5);
}

.result {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  transition: opacity 0.15s ease;
}

.result-panel[aria-busy='true'] .result {
  opacity: 0.6;
}

.result pre {
  flex: 1;
  min-height: 0;
  max-height: none;
}

.result-panel .sk-block {
  flex: 1;
  min-height: 0;
}

.result-panel .empty-state {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  margin: 0;
}

.result-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
}

.result-line small {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .form-grid {
    grid-template-columns: 1fr;
    gap: var(--space-2);
  }

  .form-grid label {
    margin-top: var(--space-2);
  }

  .result-panel {
    height: 16rem;
  }
}
</style>
