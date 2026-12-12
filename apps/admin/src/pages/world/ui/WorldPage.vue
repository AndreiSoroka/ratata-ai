<script setup lang="ts">
import {
    type AdminCapabilities,
    type AdminNpcRoster,
    isWorldEmptyMode,
    type WorldEmptyMode,
    worldEmptyModes,
} from '@my-game-ratata/contracts'
import { computed, ref, shallowRef, watch } from 'vue'

import { debugPath, errorText, request, useResource } from '@/shared/api'
import { readinessLabel } from '@/shared/config'
import { formatAdminNumber, tAdmin } from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import { tWorld } from '../model/messages'

const props = defineProps<{ access: AdminCapabilities }>()
const modeHints = {
    online_ai: 'onlineAiHint',
    always: 'alwaysHint',
    paused_when_empty: 'pausedWhenEmptyHint',
} as const satisfies Record<WorldEmptyMode, Parameters<typeof tWorld>[0]>
const {
    data: roster,
    error,
    refresh,
} = useResource<AdminNpcRoster>(() =>
    props.access.world === 'ready' ? debugPath('npcs') : undefined
)
const stats = computed(() => {
    const actors = roster.value?.actors ?? []
    const model = actors.filter((actor) => actor.aiEnabled).length
    return [
        ['npcCount', actors.length],
        ['modelCount', model],
        ['scriptedCount', actors.length - model],
        [
            'locationsCount',
            new Set(actors.map((actor) => actor.locationId)).size,
        ],
    ] as const
})
const selected = ref<WorldEmptyMode>()
const saved = ref<WorldEmptyMode>()
const message = ref<Parameters<typeof tWorld>[0]>()
const busy = ref(false)
const failed = ref(false)
const problem = shallowRef<{ reason: unknown }>()
watch(
    selected,
    () => {
        if (!busy.value) {
            failed.value = false
            message.value = undefined
            problem.value = undefined
        }
    },
    { flush: 'sync' }
)
async function sync(save: boolean) {
    if (
        busy.value ||
        (save && (!selected.value || selected.value === saved.value))
    )
        return
    busy.value = true
    failed.value = false
    problem.value = undefined
    message.value = save ? 'saving' : 'loading'
    try {
        const result = await request<{ mode: WorldEmptyMode }>(
            '/api/world-mode',
            save ? 'PUT' : 'GET',
            save ? { mode: selected.value } : undefined
        )
        if (!isWorldEmptyMode(result.mode)) {
            failed.value = true
            message.value = save ? 'saveFailed' : 'loadFailed'
            return
        }
        selected.value = saved.value = result.mode
        message.value = save ? 'saved' : undefined
    } catch (reason) {
        failed.value = true
        message.value = undefined
        problem.value = { reason }
    } finally {
        busy.value = false
    }
}
void sync(false)
</script>
<template>
    <div class="stack">
        <section class="panel stack" aria-labelledby="overview-heading">
            <div class="spread">
                <h2 id="overview-heading">{{ tAdmin('shell.world') }}</h2>
                <span class="badge" :class="{ good: access.world === 'ready' }"
                    >{{ readinessLabel(access.world) }} ·
                    {{
                        tAdmin(
                            access.profile === 'standard'
                                ? 'shell.standardWorld'
                                : 'shell.debugWorld'
                        )
                    }}</span
                >
            </div>
            <LoadNotice :error="error" @retry="refresh" />
            <div v-if="roster" class="stats">
                <div v-for="[label, value] in stats" :key="label">
                    <small>{{ tWorld(label) }}</small
                    ><strong>{{ formatAdminNumber(value) }}</strong>
                </div>
            </div>
            <p v-else-if="access.world === 'ai_unavailable'" class="muted">
                {{ tWorld('aiRetry') }}
            </p>
            <div class="row">
                <a href="#/characters">{{ tWorld('openCharacters') }}</a>
            </div>
        </section>
        <section class="panel stack" aria-labelledby="world-heading">
            <h2 id="world-heading">{{ tWorld('settings') }}</h2>
            <form class="stack" @submit.prevent="sync(true)">
                <fieldset :disabled="busy || !saved">
                    <legend>{{ tWorld('emptyWorld') }}</legend>
                    <div
                        v-for="mode in worldEmptyModes"
                        :key="mode"
                        class="option"
                        :class="{ selected: selected === mode }"
                    >
                        <input
                            :id="mode"
                            v-model="selected"
                            type="radio"
                            name="mode"
                            :value="mode"
                            :aria-describedby="mode + '-hint'"
                        />
                        <label :for="mode">{{ tWorld(mode) }}</label>
                        <small :id="mode + '-hint'">{{
                            tWorld(modeHints[mode])
                        }}</small>
                    </div>
                </fieldset>
                <div class="row">
                    <button
                        type="submit"
                        class="accent"
                        :disabled="busy || !selected || selected === saved"
                    >
                        {{ tAdmin('common.save') }}
                    </button>
                    <button
                        v-if="failed && !saved"
                        type="button"
                        @click="sync(false)"
                    >
                        {{ tAdmin('common.retry') }}
                    </button>
                    <span role="status" :class="failed ? 'warning' : 'good'">{{
                        problem
                            ? errorText(problem.reason)
                            : message
                              ? tWorld(message)
                              : ''
                    }}</span>
                </div>
            </form>
        </section>
    </div>
</template>
<style scoped>
.stack {
    max-width: 1040px;
}
.stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
}
.stats strong {
    display: block;
    font-size: 25px;
    letter-spacing: -0.5px;
}
fieldset {
    border: none;
    padding: 0;
    display: grid;
    gap: 8px;
}
legend {
    padding: 0;
    margin-bottom: 12px;
}
.option {
    padding: 13px;
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    gap: 2px 10px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
}
.option input {
    margin-top: 3px;
}
.option small {
    grid-column: 2;
}
.option.selected {
    border-color: #417765;
    background: #172c29;
}
.option.selected label {
    color: var(--accent);
}
@media (max-width: 680px) {
    .stats {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
