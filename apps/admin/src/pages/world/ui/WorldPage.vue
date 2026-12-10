<script setup lang="ts">
import {
    type AdminCapabilities,
    type AdminNpcRoster,
    isWorldEmptyMode,
    type WorldEmptyMode,
    worldEmptyModes,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { debugPath, request, useResource } from '@/shared/api'
import { readinessLabels } from '@/shared/config'
import { LoadNotice } from '@/shared/ui'

const props = defineProps<{ access: AdminCapabilities }>()
const labels: Record<WorldEmptyMode, [string, string]> = {
    online_ai: [
        'ИИ ждёт игрока',
        'Игровые действия и таймеры идут. ИИ планирует, пока кто-то в мире.',
    ],
    always: [
        'Мир живёт без игроков',
        'Игровые действия, таймеры и автономный ИИ продолжаются.',
    ],
    paused_when_empty: [
        'Мир на паузе без игроков',
        'Симуляция и игровые сроки продолжаются после входа игрока.',
    ],
}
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
        ['Всего NPC', actors.length],
        ['С моделью', model],
        ['По сценарию', actors.length - model],
        [
            'Локаций с NPC',
            new Set(actors.map((actor) => actor.locationId)).size,
        ],
    ]
})
const selected = ref<WorldEmptyMode>()
const saved = ref<WorldEmptyMode>()
const message = ref('')
const busy = ref(false)
const failed = ref(false)
watch(
    selected,
    () => {
        if (!busy.value) {
            failed.value = false
            message.value = ''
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
    message.value = save ? 'Сохраняем…' : 'Загружаем режим мира…'
    try {
        const result = await request<{ mode: WorldEmptyMode }>(
            '/api/world-mode',
            save ? 'PUT' : 'GET',
            save ? { mode: selected.value } : undefined
        )
        if (!isWorldEmptyMode(result.mode))
            throw new Error('Invalid world mode')
        selected.value = saved.value = result.mode
        message.value = save ? 'Сохранено' : ''
    } catch {
        failed.value = true
        message.value = save
            ? 'Не удалось сохранить режим мира.'
            : 'Не удалось загрузить режим мира.'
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
                <h2 id="overview-heading">Обзор мира</h2>
                <span class="badge" :class="{ good: access.world === 'ready' }"
                    >{{ readinessLabels[access.world] }} ·
                    {{
                        access.profile === 'standard'
                            ? 'Обычный мир'
                            : 'Полигон'
                    }}</span
                >
            </div>
            <LoadNotice :error="error" @retry="refresh" />
            <div v-if="roster" class="stats">
                <div v-for="[label, value] in stats" :key="label">
                    <small>{{ label }}</small
                    ><strong>{{ value }}</strong>
                </div>
            </div>
            <p v-else-if="access.world === 'ai_unavailable'" class="muted">
                Сервер повторит проверку ИИ через 30 секунд. Вы можете изменить
                выбор провайдеров.
            </p>
            <div class="row">
                <a href="#/characters">Открыть персонажей →</a>
            </div>
        </section>
        <section class="panel stack" aria-labelledby="world-heading">
            <h2 id="world-heading">Настройки мира</h2>
            <form class="stack" @submit.prevent="sync(true)">
                <fieldset :disabled="busy || !saved">
                    <legend>Когда в мире нет игроков</legend>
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
                        <label :for="mode">{{ labels[mode][0] }}</label>
                        <small :id="mode + '-hint'">{{
                            labels[mode][1]
                        }}</small>
                    </div>
                </fieldset>
                <div class="row">
                    <button
                        type="submit"
                        class="accent"
                        :disabled="busy || !selected || selected === saved"
                    >
                        Сохранить
                    </button>
                    <button
                        v-if="failed && !saved"
                        type="button"
                        @click="sync(false)"
                    >
                        Повторить
                    </button>
                    <span role="status" :class="failed ? 'warning' : 'good'">{{
                        message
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
