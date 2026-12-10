<script setup lang="ts">
import type { AdminRecording } from '@my-game-ratata/contracts'
import { ref } from 'vue'

import { debugPath, errorText, request, useResource } from '@/shared/api'
import { number } from '@/shared/lib'
import { LoadNotice } from '@/shared/ui'

defineProps<{ scripted: boolean }>()
const emit = defineEmits<{ change: [cleared: boolean] }>()
const busy = ref(false)
const problem = ref('')
const confirmClear = ref(false)
const { data, error, cancel, refresh } = useResource<AdminRecording>(() =>
    debugPath('recording')
)
function retry() {
    problem.value = ''
    void refresh()
}
async function write(clear = false) {
    if (!data.value || busy.value) return
    const recording = !data.value.recording
    cancel()
    busy.value = true
    problem.value = ''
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
        problem.value = errorText(reason)
    } finally {
        busy.value = false
        confirmClear.value = false
    }
}
</script>
<template>
    <div class="recording">
        <LoadNotice :error="error || problem" @retry="retry" />
        <template v-if="data">
            <div class="row">
                <div class="row">
                    <i :class="['dot', { record: data.recording }]"></i
                    ><strong>{{
                        data.recording ? 'Идёт запись' : 'Запись выключена'
                    }}</strong>
                </div>
                <small
                    >Ходов {{ data.count }} ·
                    {{ number(data.bytes / 1048576) }} из
                    {{ number(data.maxBytes / 1048576) }} МБ · до
                    {{ data.maxPerActor }} на NPC</small
                >
            </div>
            <div class="row">
                <template v-if="confirmClear">
                    <span>Удалить историю всех NPC?</span>
                    <button
                        class="danger"
                        type="button"
                        :disabled="busy"
                        @click="write(true)"
                    >
                        Удалить
                    </button>
                    <button type="button" @click="confirmClear = false">
                        Отмена
                    </button>
                </template>
                <template v-else>
                    <button
                        type="button"
                        class="accent"
                        :disabled="busy || scripted"
                        @click="write()"
                    >
                        {{ data.recording ? 'Остановить' : 'Начать запись' }}
                    </button>
                    <button
                        type="button"
                        class="subtle"
                        :disabled="busy || data.count === 0"
                        @click="confirmClear = true"
                    >
                        Очистить историю
                    </button>
                </template>
            </div>
        </template>
        <small v-if="scripted"
            >На полигоне действуют только сценарии. Для записи ходов ИИ
            запустите обычный мир.</small
        >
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
