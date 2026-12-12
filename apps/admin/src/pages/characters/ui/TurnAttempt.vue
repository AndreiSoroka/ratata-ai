<script setup lang="ts">
import type { AdminTurnAttempt } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { number, time } from '@/shared/lib'
import { tAdmin } from '@/shared/lib/i18n'
import { DataBlock } from '@/shared/ui'

import { callKinds, modelText, statusLabels } from '../model/labels'
import { tCharacters as t } from '../model/messages'

const props = defineProps<{ call: AdminTurnAttempt; inPrompt: boolean }>()
defineEmits<{ compare: [] }>()
const sections = {
    events: 'callEvents',
    observation: 'observation',
    conversation: 'conversation',
    informationResults: 'callMemoryResults',
    knowledge: 'callKnowledgeResults',
    replyCorrection: 'draftCorrection',
    commandCapabilities: 'availableCommands',
    task: 'task',
} as const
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
            <h3>
                {{
                    t('callHeading', {
                        number: number(call.number),
                        kind: t(callKinds[call.kind]),
                    })
                }}
            </h3>
            <button type="button" @click="$emit('compare')">
                {{ t('chooseForComparison') }}
            </button>
        </div>
        <div class="row">
            <small>{{ time(call.startedAt) }}</small
            ><span class="badge">{{ t(statusLabels[call.status]) }}</span>
            <small v-if="call.durationMs !== null">{{
                tAdmin('common.milliseconds', {
                    value: number(call.durationMs),
                })
            }}</small>
            <small v-if="!call.sent" class="caution">
                {{ t('deliveryUnconfirmed') }}
            </small>
        </div>
        <p>{{ modelText(call.settings) }}</p>
        <div class="row">
            <small>{{ t('tokens') }}</small
            ><template v-if="call.usage"
                ><code v-for="(count, key) in call.usage" :key="key"
                    >{{ key }} {{ number(count) }}</code
                ></template
            ><small v-else>{{ t('providerNoUsage') }}</small>
        </div>
        <p v-if="call.error" class="warning">{{ call.error }}</p>
        <div
            v-for="(message, index) in messages"
            :key="index"
            class="stack tight"
        >
            <small>{{ t('requestFrom', { sender: message.senderId }) }}</small>
            <p>{{ message.text }}</p>
        </div>
        <template v-if="call.prompt">
            <DataBlock
                :title="t('callInstructions')"
                :value="call.prompt.instructions"
            />
            <DataBlock
                :title="t('callReplySchema')"
                :value="call.prompt.schema"
            />
            <DataBlock
                :title="t('cliInputText')"
                :value="call.prompt.inputPrefix + JSON.stringify(call.input)"
            />
        </template>
        <p v-else class="muted">{{ t('callTemplateUnavailable') }}</p>
        <DataBlock
            :title="t('callContextJson')"
            :value="call.input"
            :expanded="inPrompt"
        />
        <DataBlock
            v-for="[key, label] in relevant"
            :key="key"
            :title="t(label)"
            :value="call.input[key]"
        />
        <template v-if="call.reply">
            <p v-if="typeof call.reply['speech'] === 'string'" class="speech">
                «{{ call.reply['speech'] }}»
            </p>
            <DataBlock :title="t('modelReplyJson')" :value="call.reply" />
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
