<script setup lang="ts">
import {
    type AdminNpcRelationships,
    npcDisplayName,
} from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import {
    characterHref,
    matrixHref,
    metricLabel,
    metricLabels,
    reputationLabel,
    reputationLabels,
} from '@/shared/config'
import { contains, number } from '@/shared/lib'
import { adminNpcName } from '@/shared/lib/i18n'
import { LoadNotice, RelationshipPair } from '@/shared/ui'

import type { Profile } from '../model/labels'
import { tCharacters as t } from '../model/messages'

const props = defineProps<{ actor: Profile; person: string }>()
const { data, error, refresh } = useResource<AdminNpcRelationships>(() =>
    debugPath('relationships')
)
const query = ref('')
const people = computed(
    () =>
        data.value?.people.filter((person) => person.id !== props.actor.id) ??
        []
)
const rows = computed(
    () =>
        new Map(
            data.value?.rows
                .filter((row) => row.fromId === props.actor.id)
                .map((row) => [row.toId, row])
        )
)
const visible = computed(() =>
    people.value
        .filter(
            (person) =>
                (query.value.trim() ||
                    rows.value.has(person.id) ||
                    person.id === props.person) &&
                contains(
                    query.value,
                    person.name,
                    person.kind === 'npc'
                        ? (npcDisplayName(person.id, 'en') ?? '')
                        : '',
                    person.id,
                    person.identityName ?? ''
                )
        )
        .map((person) => ({ person, row: rows.value.get(person.id) }))
)

function personName(person: AdminNpcRelationships['people'][number]) {
    return person.kind === 'npc'
        ? adminNpcName(person.id, person.name)
        : person.name
}
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>{{ t('relationshipsWithOthers') }}</h3>
            <a :href="matrixHref(actor.id, person)">
                {{ t('relationshipMatrixLink') }}
            </a>
        </div>
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <input
            type="search"
            v-model="query"
            :aria-label="t('searchComparison')"
            :placeholder="t('searchIncludingStrangers')"
        />
        <div
            class="table-wrap"
            v-if="visible.length"
            tabindex="0"
            :aria-label="t('relationshipAndReputation')"
        >
            <table>
                <thead>
                    <tr>
                        <th scope="col">{{ t('to') }}</th>
                        <th
                            v-for="(_, key) in metricLabels"
                            :key="key"
                            scope="col"
                        >
                            {{ metricLabel(key) }}
                        </th>
                        <th
                            v-for="(_, key) in reputationLabels"
                            :key="key"
                            scope="col"
                        >
                            {{ reputationLabel(key) }}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="item in visible"
                        :key="item.person.id"
                        :class="{ selected: item.person.id === person }"
                    >
                        <td>
                            <a
                                :href="
                                    characterHref(actor.id, 'relationships', {
                                        person: item.person.id,
                                    })
                                "
                                >{{ personName(item.person) }}</a
                            ><br /><small>{{ item.person.id }}</small>
                        </td>
                        <td v-for="(_, key) in metricLabels" :key="key">
                            {{
                                item.row?.known || item.row?.relationship[key]
                                    ? number(item.row.relationship[key])
                                    : '—'
                            }}
                        </td>
                        <td v-for="(_, key) in reputationLabels" :key="key">
                            {{
                                item.row?.known || item.row?.reputation[key]
                                    ? number(item.row.reputation[key])
                                    : '—'
                            }}
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <small v-else>{{
            query ? t('noPersonFound') : t('noKnownRelationships')
        }}</small>
    </section>
    <RelationshipPair
        v-if="data && person && person !== actor.id"
        :from-id="actor.id"
        :to-id="person"
        :people="data.people"
    />
</template>
<style scoped>
.selected {
    background: var(--soft);
}
.table-wrap {
    max-height: 390px;
}
th {
    white-space: nowrap;
    position: sticky;
    top: 0;
    background: var(--elevated);
    z-index: 2;
}
td:first-child {
    min-width: clamp(105px, 18vw, 150px);
    background: var(--panel);
}
td:first-child,
th:first-child {
    position: sticky;
    left: 0;
    border-right: 1px solid var(--line);
}
th:first-child {
    z-index: 3;
}
.selected td:first-child {
    background: var(--soft);
}
</style>
