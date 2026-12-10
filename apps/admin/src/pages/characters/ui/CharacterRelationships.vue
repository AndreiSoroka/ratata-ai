<script setup lang="ts">
import type { AdminNpcRelationships } from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import {
    characterHref,
    matrixHref,
    metricLabels,
    reputationLabels,
} from '@/shared/config'
import { contains, number } from '@/shared/lib'
import { LoadNotice, RelationshipPair } from '@/shared/ui'

import type { Profile } from '../model/labels'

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
                    person.id,
                    person.identityName ?? ''
                )
        )
        .map((person) => ({ person, row: rows.value.get(person.id) }))
)
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>Отношения с другими</h3>
            <a :href="matrixHref(actor.id, person)">Матрица отношений →</a>
        </div>
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <input
            type="search"
            v-model="query"
            aria-label="Искать персонажа для сравнения"
            placeholder="Найти по имени или ID, включая незнакомцев"
        />
        <div
            class="table-wrap"
            v-if="visible.length"
            tabindex="0"
            aria-label="Отношения и известная репутация"
        >
            <table>
                <thead>
                    <tr>
                        <th scope="col">К кому</th>
                        <th
                            v-for="metric in metricLabels"
                            :key="metric"
                            scope="col"
                        >
                            {{ metric }}
                        </th>
                        <th
                            v-for="label in reputationLabels"
                            :key="label"
                            scope="col"
                        >
                            {{ label }}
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
                                >{{ item.person.name }}</a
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
            query
                ? 'Никого не найдено.'
                : 'Пока нет известных связей. Для сравнения введите имя или ID.'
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
