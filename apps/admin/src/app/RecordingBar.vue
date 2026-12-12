<script setup lang="ts">
import type { AdminRecording } from '@my-game-ratata/contracts'
import { ref, shallowRef } from 'vue'

import { debugPath, errorText, request, useResource } from '@/shared/api'
import { number } from '@/shared/lib'
import { tAdmin } from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import { tRecording as t } from './recordingMessages'

defineProps<{ scripted: boolean }>()
const emit = defineEmits<{ change: [cleared: boolean] }>()
const busy = ref(false)
const problem = shallowRef<{ reason: unknown }>()
const confirmClear = ref(false)
const { data, error, cancel, refresh } = useResource<AdminRecording>(() =>
    debugPath('recording')
)
function retry() {
    problem.value = undefined
    void refresh()
}
async function write(clear = false) {
    if (!data.value || busy.value) return
    const recording = !data.value.recording
    cancel()
    busy.value = true
    problem.value = undefined
    try {
        const result = clear
            ? await request<AdminRecording>(debugPath('turns'), 'DELETE')
            : await request<AdminRecording>(debugPath('recording'), 'PUT', {
                  recording,
              })
        cancel()
        data.value = result
        emit('change', clear)
    } catch (reason) {
        problem.value = { reason }
    } finally {
        busy.value = false
        confirmClear.value = false
    }
}
</script>
<template>
    <div class="recording">
        <LoadNotice
            :error="error || (problem ? errorText(problem.reason) : '')"
            @retry="retry"
        />
        <template v-if="data">
            <div class="row">
                <div class="row">
                    <i :class="['dot', { record: data.recording }]"></i
                    ><strong>{{
                        t(data.recording ? 'active' : 'inactive')
                    }}</strong>
                </div>
                <small
                    >{{ t('turns', { count: number(data.count) }, data.count) }}
                    ·
                    {{
                        t('capacity', {
                            used: number(data.bytes / 1048576),
                            total: number(data.maxBytes / 1048576),
                            limit: number(data.maxPerActor),
                        })
                    }}</small
                >
            </div>
            <div class="row">
                <template v-if="confirmClear">
                    <span>{{ t('confirmClear') }}</span>
                    <button
                        class="danger"
                        type="button"
                        :disabled="busy"
                        @click="write(true)"
                    >
                        {{ tAdmin('common.delete') }}
                    </button>
                    <button type="button" @click="confirmClear = false">
                        {{ tAdmin('common.cancel') }}
                    </button>
                </template>
                <template v-else>
                    <button
                        type="button"
                        class="accent"
                        :disabled="busy || scripted"
                        @click="write()"
                    >
                        {{ t(data.recording ? 'stop' : 'start') }}
                    </button>
                    <button
                        type="button"
                        class="subtle"
                        :disabled="busy || data.count === 0"
                        @click="confirmClear = true"
                    >
                        {{ t('clear') }}
                    </button>
                </template>
            </div>
        </template>
        <small v-if="scripted">{{ t('scripted') }}</small>
    </div>
</template>
<style scoped>
.recording {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 0 16px;
    border-bottom: 1px solid var(--line);
    margin-bottom: 22px;
    font-size: 13px;
}
.recording:empty {
    display: none;
}
.record {
    background: var(--red);
    box-shadow: 0 0 0 4px #ff89851c;
}
</style>
