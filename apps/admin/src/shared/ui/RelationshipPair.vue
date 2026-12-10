<script setup lang="ts">
import type {
    AdminNpcPair,
    AdminRelationshipPerson,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import { characterHref, metricLabels, reputationLabels } from '@/shared/config'
import { number, time } from '@/shared/lib'

import LoadNotice from './LoadNotice.vue'

const props = defineProps<{
    fromId: string
    toId: string
    people: AdminRelationshipPerson[]
}>()
const { data, error, refresh } = useResource<AdminNpcPair>(() =>
    debugPath('relationships', { fromId: props.fromId, toId: props.toId })
)
const names = computed(
    () => new Map(props.people.map((item) => [item.id, item]))
)
function name(id: string) {
    return names.value.get(id)?.name ?? id
}
</script>
<template>
    <div class="stack">
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <div v-if="data" class="directions">
            <section
                v-for="row in [data.forward, data.reverse]"
                :key="row.fromId"
                class="panel stack"
            >
                <div class="stack tight">
                    <h3>{{ name(row.fromId) }} → {{ name(row.toId) }}</h3>
                    <code>{{ row.fromId }} → {{ row.toId }}</code>
                    <div class="row">
                        <span :class="['badge', { good: row.acquainted }]">{{
                            row.acquainted
                                ? 'Знакомы'
                                : row.known
                                  ? 'Есть сведения'
                                  : 'Не знакомы'
                        }}</span>
                    </div>
                </div>
                <div class="row">
                    <span
                        v-for="(label, key) in metricLabels"
                        :key="key"
                        class="score"
                        >{{ label }}
                        <strong>{{
                            number(row.relationship[key])
                        }}</strong></span
                    >
                </div>
                <h4>Известная репутация</h4>
                <div class="row">
                    <span
                        v-for="(label, key) in reputationLabels"
                        :key="key"
                        class="score"
                        >{{ label }}
                        <strong>{{ number(row.reputation[key]) }}</strong></span
                    >
                </div>
                <details class="data-block" :open="row.incidents.length > 0">
                    <summary>
                        События и слухи · {{ row.incidents.length }}
                    </summary>
                    <div
                        v-for="entry in row.incidents"
                        :key="entry.incidentId"
                        class="incident stack tight"
                    >
                        <div class="row">
                            <strong>{{ entry.kind }}</strong
                            ><span class="badge">{{
                                entry.firsthand ? 'Очевидец' : 'Слух'
                            }}</span
                            ><small>{{
                                entry.believed ? 'Верит' : 'Не верит'
                            }}</small>
                        </div>
                        <p>
                            {{ name(entry.actorId) }} →
                            {{ name(entry.targetId) }}
                        </p>
                        <small
                            >Событие {{ time(entry.at) }} ·
                            {{ entry.locationId }} · Узнал
                            {{ time(entry.learnedAt) }}</small
                        >
                        <small
                            >Свидетель {{ name(entry.witnessId) }} ·
                            {{ entry.witnessId }}</small
                        >
                        <small v-if="entry.heardFromId"
                            >Источник {{ name(entry.heardFromId) }} ·
                            {{ entry.heardFromId }}</small
                        >
                        <small
                            >Серьёзность {{ number(entry.severity) }} ·
                            Уверенность {{ number(entry.confidence) }}</small
                        >
                        <code>{{ entry.incidentId }}</code>
                    </div>
                    <small v-if="!row.incidents.length"
                        >Нет известных событий.</small
                    >
                </details>
                <a
                    v-if="names.get(row.fromId)?.kind === 'npc'"
                    :href="
                        characterHref(row.fromId, 'memory', {
                            person: row.toId,
                        })
                    "
                    >Чат и память · {{ name(row.fromId) }} →</a
                >
            </section>
        </div>
    </div>
</template>
<style scoped>
.directions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr));
    gap: 12px;
    align-items: start;
}
.score {
    display: inline-flex;
    gap: 8px;
    align-items: center;
    background: var(--well);
    border-radius: 5px;
    font-size: 13px;
    color: var(--muted);
    padding: 5px 8px;
}
.score strong {
    color: var(--ink);
}
.incident {
    padding-block: 12px;
    border-bottom: 1px solid var(--line);
}
</style>
