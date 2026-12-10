<script setup lang="ts">
import type { AdminTurnAttempt } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { number, time } from '@/shared/lib'
import { DataBlock } from '@/shared/ui'

import { modelText, statusLabels } from '../model/labels'

const props = defineProps<{ call: AdminTurnAttempt; inPrompt: boolean }>()
defineEmits<{ compare: [] }>()
const kinds = {
    initial: 'Первый вызов',
    knowledge_search: 'Поиск знаний',
    deep_memory: 'Запрос памяти',
    savva_persuasion: 'Убеждение Саввы',
    correction: 'Исправление ответа',
}
const sections: Record<string, string> = {
    events: 'Обращение и события',
    observation: 'Наблюдение',
    conversation: 'Разговор',
    informationResults: 'Воспоминания по запросу',
    knowledge: 'Результаты поиска',
    replyCorrection: 'Исправление черновика',
    commandCapabilities: 'Доступные команды',
    task: 'Задача',
}
const relevant = computed(() =>
    Object.entries(sections).filter(([key]) => props.call.input[key] != null)
)
const messages = computed(() => {
    const events: unknown = props.call.input['events']
    if (!Array.isArray(events)) return []
    return events.filter(
        (event): event is { kind: 'message'; text: string; senderId: string } =>
            event?.kind === 'message' &&
            typeof event.text === 'string' &&
            typeof event.senderId === 'string'
    )
})
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>Вызов {{ call.number }} · {{ kinds[call.kind] }}</h3>
            <button type="button" @click="$emit('compare')">
                Выбрать для сравнения
            </button>
        </div>
        <div class="row">
            <small>{{ time(call.startedAt) }}</small
            ><span class="badge">{{ statusLabels[call.status] }}</span>
            <small v-if="call.durationMs !== null"
                >{{ number(call.durationMs) }} мс</small
            >
            <small v-if="!call.sent" class="caution"
                >Отправка не подтверждена</small
            >
        </div>
        <p>{{ modelText(call.settings) }}</p>
        <div class="row">
            <small>Токены</small
            ><template v-if="call.usage"
                ><code v-for="(count, key) in call.usage" :key="key"
                    >{{ key }} {{ number(count) }}</code
                ></template
            ><small v-else>Провайдер не передал данные</small>
        </div>
        <p v-if="call.error" class="warning">{{ call.error }}</p>
        <div
            v-for="(message, index) in messages"
            :key="index"
            class="stack tight"
        >
            <small>Обращение · {{ message.senderId }}</small>
            <p>{{ message.text }}</p>
        </div>
        <template v-if="call.prompt">
            <DataBlock
                title="Инструкции этого вызова"
                :value="call.prompt.instructions"
            />
            <DataBlock
                title="Схема ответа этого вызова"
                :value="call.prompt.schema"
            />
            <DataBlock
                title="Входной текст CLI"
                :value="call.prompt.inputPrefix + JSON.stringify(call.input)"
            />
        </template>
        <p v-else class="muted">Шаблон CLI для этого вызова недоступен.</p>
        <DataBlock
            title="Контекст вызова · JSON"
            :value="call.input"
            :expanded="inPrompt"
        />
        <DataBlock
            v-for="[key, label] in relevant"
            :key="key"
            :title="label"
            :value="call.input[key]"
        />
        <template v-if="call.reply">
            <p v-if="typeof call.reply['speech'] === 'string'" class="speech">
                «{{ call.reply['speech'] }}»
            </p>
            <DataBlock title="Ответ модели · JSON" :value="call.reply" />
        </template>
    </section>
</template>
<style scoped>
.speech {
    padding-inline-start: 14px;
    border-inline-start: 2px solid var(--accent);
    font-size: 16px;
}
</style>
