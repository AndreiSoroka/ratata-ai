<script setup lang="ts">
import type {
    AdminProviderChoice,
    AdminProviderName,
    AdminProviderState,
} from '@my-game-ratata/contracts'
import { computed, ref, shallowRef, watch } from 'vue'

import { errorText, request, useResource } from '@/shared/api'
import { characterHref, readinessLabel, roleLabel } from '@/shared/config'
import { tAdmin } from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import { tProviders } from '../model/messages'

defineProps<{ local: boolean }>()
type Choice = AdminProviderChoice & { name: AdminProviderName }
const { data, error, refresh, cancel, clearError } =
    useResource<AdminProviderState>(() => '/api/state')
const choices = ref<Choice[]>([])
const busy = ref(false)
const dirty = ref(false)
let editVersion = 0
const notice = ref<'saved' | 'unsaved'>()
const problem = shallowRef<{ reason: unknown }>()
const byName = computed(
    () => new Map(data.value?.providers.map((entry) => [entry.name, entry]))
)
watch(data, (state) => {
    if (state && !dirty.value)
        choices.value = state.providers.map((provider) => ({
            name: provider.name,
            ...provider.choice,
        }))
})
function edited() {
    editVersion++
    dirty.value = true
    notice.value = undefined
    problem.value = undefined
}
async function submit(provider?: AdminProviderName) {
    if (busy.value || !data.value || (!provider && !dirty.value)) return
    const submittedVersion = editVersion
    busy.value = true
    notice.value = undefined
    problem.value = undefined
    cancel()
    try {
        const selection = Object.fromEntries(
            choices.value.map(({ name, ...choice }) => [
                name,
                { ...choice, model: choice.model.trim() },
            ])
        )
        const state = provider
            ? await request<AdminProviderState>('/api/check', 'POST', {
                  provider,
              })
            : await request<AdminProviderState>('/api/selection', 'PUT', {
                  selection,
              })
        if (!provider) {
            dirty.value = submittedVersion !== editVersion
            notice.value = dirty.value ? 'unsaved' : 'saved'
        }
        cancel()
        clearError()
        data.value = state
    } catch (reason) {
        problem.value = { reason }
    } finally {
        busy.value = false
    }
}
</script>
<template>
    <div class="stack">
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <template v-if="data">
            <section class="panel stack" aria-labelledby="provider-heading">
                <div class="spread">
                    <h2 id="provider-heading">{{ tProviders('heading') }}</h2>
                    <span
                        class="badge"
                        :class="{ good: data.world === 'ready' }"
                        >{{ readinessLabel(data.world) }}</span
                    >
                </div>
                <p class="muted">
                    {{ tProviders('intro') }}
                </p>
                <form class="stack" @submit.prevent="submit()">
                    <div class="split">
                        <fieldset
                            v-for="choice in choices"
                            :key="choice.name"
                            class="stack"
                            :class="{ active: byName.get(choice.name)?.active }"
                        >
                            <div class="spread">
                                <label class="row"
                                    ><input
                                        v-model="choice.enabled"
                                        @change="edited"
                                        type="checkbox"
                                        :name="choice.name + '.enabled'"
                                        :disabled="
                                            byName.get(choice.name)?.status
                                                .state === 'missing'
                                        "
                                    /><strong>{{
                                        byName.get(choice.name)?.label
                                    }}</strong></label
                                >
                                <button
                                    type="button"
                                    :disabled="
                                        busy ||
                                        ['checking', 'missing'].includes(
                                            byName.get(choice.name)?.status
                                                .state ?? 'missing'
                                        )
                                    "
                                    @click="submit(choice.name)"
                                >
                                    {{ tProviders('check') }}
                                </button>
                            </div>
                            <div
                                v-for="provider in [byName.get(choice.name)]"
                                :key="provider?.name"
                                class="stack tight"
                            >
                                <template v-if="provider">
                                    <div class="row">
                                        <span
                                            class="badge"
                                            :class="{
                                                good:
                                                    provider.status.state ===
                                                    'ready',
                                            }"
                                            >{{
                                                tProviders(
                                                    provider.status.state
                                                )
                                            }}</span
                                        ><small v-if="provider.active">{{
                                            tProviders('active')
                                        }}</small>
                                    </div>
                                    <p
                                        v-if="
                                            provider.status.state ===
                                                'missing' ||
                                            provider.status.state === 'failed'
                                        "
                                        class="warning"
                                    >
                                        {{
                                            tProviders(
                                                provider.status.state ===
                                                    'missing'
                                                    ? 'missingHint'
                                                    : 'failedHint'
                                            )
                                        }}
                                    </p>
                                    <label class="field"
                                        >{{ tProviders('model') }}
                                        <input
                                            type="text"
                                            v-model="choice.model"
                                            @input="edited"
                                            :name="choice.name + '.model'"
                                            :list="choice.name + '-models'"
                                            required
                                            autocomplete="off"
                                            spellcheck="false"
                                        />
                                    </label>
                                    <datalist :id="choice.name + '-models'">
                                        <option
                                            v-for="model in provider.models"
                                            :key="model"
                                            :value="model"
                                        />
                                    </datalist>
                                    <label class="field"
                                        >{{ tProviders('reasoning') }}
                                        <select
                                            v-model="choice.reasoningEffort"
                                            @change="edited"
                                            :name="
                                                choice.name + '.reasoningEffort'
                                            "
                                        >
                                            <option
                                                v-for="effort in provider.efforts"
                                                :key="effort"
                                                :value="effort"
                                            >
                                                {{ tProviders(effort) }}
                                            </option>
                                        </select>
                                    </label>
                                </template>
                            </div>
                        </fieldset>
                    </div>
                    <div class="row">
                        <button
                            type="submit"
                            class="accent"
                            :disabled="busy || !dirty"
                        >
                            {{ tAdmin('common.save') }}</button
                        ><span role="status" :class="{ warning: problem }">{{
                            problem
                                ? errorText(problem.reason)
                                : notice === 'saved'
                                  ? tAdmin('common.saved')
                                  : notice === 'unsaved'
                                    ? tProviders('unsaved')
                                    : ''
                        }}</span>
                    </div>
                </form>
            </section>
            <section class="panel stack">
                <h2>{{ tProviders('assignments') }}</h2>
                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th scope="col">NPC</th>
                                <th scope="col">{{ tProviders('role') }}</th>
                                <th scope="col">{{ tProviders('ai') }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                v-for="row in data.assignments"
                                :key="row.actorId"
                            >
                                <td>
                                    <a
                                        v-if="local"
                                        :href="characterHref(row.actorId)"
                                        class="mono"
                                        >{{ row.actorId }}</a
                                    ><code v-else>{{ row.actorId }}</code>
                                </td>
                                <td>{{ roleLabel(row.role) }}</td>
                                <td>
                                    {{
                                        row.provider
                                            ? byName.get(row.provider)?.label
                                            : '—'
                                    }}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <small v-if="!data.assignments.length">{{
                    tProviders('noAssignments')
                }}</small>
            </section>
        </template>
    </div>
</template>
<style scoped>
fieldset {
    border: 1px solid var(--line);
    padding: 16px;
    border-radius: var(--radius);
}
fieldset.active {
    border-color: #417765;
}
a.mono {
    color: var(--accent);
}
</style>
