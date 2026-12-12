<script setup lang="ts">
import type {
    AdminNpcRelationships,
    AdminRelationshipPerson,
    AdminRelationshipRow,
} from '@my-game-ratata/contracts'
import { NPC_NAMES, npcDisplayName } from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import {
    type AdminRoute,
    matrixHref,
    metricLabel,
    metricLabels,
} from '@/shared/config'
import { contains, number, time } from '@/shared/lib'
import { adminLocale, adminLocationName, adminNpcName } from '@/shared/lib/i18n'
import { LoadNotice, RelationshipPair } from '@/shared/ui'

import { tRelationships as t } from '../model/messages'

const props = defineProps<{ route: AdminRoute }>()
const { data, error, refresh } = useResource<AdminNpcRelationships>(() =>
    debugPath('relationships')
)
const metric = ref<keyof typeof metricLabels>('liking')
const group = ref('')
const rowQuery = ref(props.route.from)
const columnQuery = ref(props.route.to)
const location = ref('')
const rowPage = ref(0)
const columnPage = ref(0)
const pageSize = 24
const locations = computed(
    () => new Set(data.value?.people.map((person) => person.locationId))
)
function personName(person: AdminRelationshipPerson) {
    return person.kind === 'npc'
        ? adminNpcName(person.id, person.name)
        : person.name
}
function rank(person: AdminRelationshipPerson) {
    return person.kind === 'player'
        ? 0
        : Object.hasOwn(NPC_NAMES, person.id)
          ? 1
          : 2
}
const people = computed(
    () =>
        data.value?.people
            .filter(
                (person) =>
                    (!group.value || person.kind === group.value) &&
                    (!location.value || person.locationId === location.value)
            )
            .sort(
                (a, b) =>
                    rank(a) - rank(b) ||
                    personName(a).localeCompare(
                        personName(b),
                        adminLocale.value
                    )
            ) ?? []
)
const rows = computed(() =>
    people.value.filter((person) =>
        contains(
            rowQuery.value,
            person.name,
            person.kind === 'npc'
                ? (npcDisplayName(person.id, 'en') ?? '')
                : '',
            person.id,
            person.identityName ?? ''
        )
    )
)
const columns = computed(() =>
    people.value.filter((person) =>
        contains(
            columnQuery.value,
            person.name,
            person.kind === 'npc'
                ? (npcDisplayName(person.id, 'en') ?? '')
                : '',
            person.id,
            person.identityName ?? ''
        )
    )
)
function page(list: AdminRelationshipPerson[], index: number) {
    return list.slice(index * pageSize, (index + 1) * pageSize)
}
const visibleRows = computed(() => page(rows.value, rowPage.value))
const visibleColumns = computed(() => page(columns.value, columnPage.value))
const index = computed(() => {
    const map = new Map<string, Map<string, AdminRelationshipRow>>()
    for (const row of data.value?.rows ?? []) {
        const targets =
            map.get(row.fromId) ?? new Map<string, AdminRelationshipRow>()
        targets.set(row.toId, row)
        map.set(row.fromId, targets)
    }
    return map
})
watch([rowQuery, location, group], () => {
    rowPage.value = 0
})
watch([columnQuery, location, group], () => {
    columnPage.value = 0
})
watch(rows, (list) => {
    if (rowPage.value * pageSize >= list.length) rowPage.value = 0
})
watch(columns, (list) => {
    if (columnPage.value * pageSize >= list.length) columnPage.value = 0
})
function cell(from: AdminRelationshipPerson, to: AdminRelationshipPerson) {
    const row = index.value.get(from.id)?.get(to.id)
    const value = row?.relationship[metric.value] ?? 0
    const known = row?.known ?? false
    const adjusted = metric.value === 'grudge' ? -value : value
    const magnitude = Math.abs(adjusted)
    const shade =
        magnitude >= 60 ? 'strong' : magnitude >= 20 ? 'medium' : 'light'
    const tone =
        adjusted > 0 ? 'positive' : adjusted < 0 ? 'negative' : 'neutral'
    const label = known || value !== 0 ? number(value) : '—'
    const title = [
        personName(from) +
            ' (' +
            from.id +
            ') → ' +
            personName(to) +
            ' (' +
            to.id +
            ')',
        metricLabel(metric.value) + ' ' + label,
        row?.acquainted
            ? t('acquainted')
            : known
              ? t('informationAvailable')
              : t('notAcquainted'),
    ].join(' · ')
    return {
        id: to.id,
        title,
        label,
        classes: [
            shade,
            tone,
            {
                unknown: !known,
                selected:
                    props.route.from === from.id && props.route.to === to.id,
            },
        ],
    }
}
const grid = computed(() =>
    visibleRows.value.map((person) => ({
        person,
        cells: visibleColumns.value.map((to) => cell(person, to)),
    }))
)
</script>
<template>
    <div class="stack">
        <section class="panel stack">
            <div class="spread">
                <div class="row">
                    <button
                        type="button"
                        v-for="(_, key) in metricLabels"
                        :key="key"
                        :aria-pressed="metric === key"
                        @click="metric = key"
                    >
                        {{ metricLabel(key) }}
                    </button>
                </div>
                <small v-if="data">{{
                    t('peopleCount', {
                        count: number(data.people.length),
                        time: time(data.at),
                    })
                }}</small>
            </div>
            <div class="filters">
                <input
                    type="search"
                    v-model="rowQuery"
                    :aria-label="t('from')"
                    :placeholder="t('fromNameOrId')"
                />
                <input
                    type="search"
                    v-model="columnQuery"
                    :aria-label="t('to')"
                    :placeholder="t('toNameOrId')"
                />
                <select v-model="group" :aria-label="t('people')">
                    <option value="">{{ t('npcsAndPlayers') }}</option>
                    <option value="npc">{{ t('npcsOnly') }}</option>
                    <option value="player">{{ t('playersOnly') }}</option>
                </select>
                <select v-model="location" :aria-label="t('location')">
                    <option value="">{{ t('allLocations') }}</option>
                    <option v-for="id in locations" :key="id" :value="id">
                        {{ adminLocationName(id) }} · {{ id }}
                    </option>
                </select>
            </div>
            <LoadNotice :error="error" :loading="!data" @retry="refresh" />
            <div
                class="spread"
                v-if="
                    rows.length &&
                    columns.length &&
                    (rows.length > pageSize || columns.length > pageSize)
                "
            >
                <div class="row" v-if="rows.length > pageSize">
                    <button
                        type="button"
                        :disabled="!rowPage"
                        :aria-label="t('previousRows')"
                        @click="rowPage--"
                    >
                        ↑
                    </button>
                    <small>{{
                        t('rowPageRange', {
                            first: number(rowPage * pageSize + 1),
                            last: number(
                                rowPage * pageSize + visibleRows.length
                            ),
                            total: number(rows.length),
                        })
                    }}</small>
                    <button
                        type="button"
                        :disabled="(rowPage + 1) * pageSize >= rows.length"
                        :aria-label="t('nextRows')"
                        @click="rowPage++"
                    >
                        ↓
                    </button>
                </div>
                <div class="row" v-if="columns.length > pageSize">
                    <button
                        type="button"
                        :disabled="!columnPage"
                        :aria-label="t('previousColumns')"
                        @click="columnPage--"
                    >
                        ←
                    </button>
                    <small>{{
                        t('columnPageRange', {
                            first: number(columnPage * pageSize + 1),
                            last: number(
                                columnPage * pageSize + visibleColumns.length
                            ),
                            total: number(columns.length),
                        })
                    }}</small>
                    <button
                        type="button"
                        :disabled="
                            (columnPage + 1) * pageSize >= columns.length
                        "
                        :aria-label="t('nextColumns')"
                        @click="columnPage++"
                    >
                        →
                    </button>
                </div>
            </div>
            <div
                v-if="grid.length && visibleColumns.length"
                class="matrix"
                tabindex="0"
                :aria-label="t('matrixLabel')"
            >
                <table>
                    <thead>
                        <tr>
                            <th scope="col">
                                {{ t('from') }} ↓<br />{{ t('to') }} →
                            </th>
                            <th
                                v-for="person in visibleColumns"
                                :key="person.id"
                                scope="col"
                                :title="person.id"
                            >
                                {{ personName(person)
                                }}<small>{{ person.id }}</small>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="{ person, cells } in grid" :key="person.id">
                            <th scope="row" :title="person.id">
                                {{ personName(person)
                                }}<small>{{ person.id }}</small>
                            </th>
                            <td v-for="item in cells" :key="item.id">
                                <span
                                    v-if="person.id === item.id"
                                    class="diagonal"
                                    :aria-label="t('sameCharacter')"
                                    >×</span
                                >
                                <a
                                    v-else
                                    :title="item.title"
                                    :aria-label="item.title"
                                    :class="item.classes"
                                    :href="matrixHref(person.id, item.id)"
                                    >{{ item.label }}</a
                                >
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <p v-else-if="data" class="muted">{{ t('noMatchingPeople') }}</p>
            <div class="row">
                <small>{{ t('unknownLegend') }}</small
                ><small>{{ t('neutralLegend') }}</small
                ><small class="good">{{ t('positiveLegend') }}</small
                ><small class="warning">{{ t('negativeLegend') }}</small>
            </div>
            <small>{{ t('chooseCell') }}</small>
        </section>
        <RelationshipPair
            v-if="data && route.from && route.to && route.from !== route.to"
            :from-id="route.from"
            :to-id="route.to"
            :people="data.people"
        />
    </div>
</template>
<style scoped>
.filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
    gap: 8px;
}
button[aria-pressed='true'] {
    color: var(--accent);
    background: var(--soft);
    border-color: var(--accent);
}
.matrix {
    overflow: auto;
    max-height: min(56vh, 650px);
    border-radius: 6px;
    border: 1px solid var(--line);
}
table {
    border-collapse: separate;
    border-spacing: 0;
    width: max-content;
    min-width: 100%;
    text-align: center;
}
th,
td {
    vertical-align: middle;
    border: 0;
    padding: 2px;
}
th {
    color: var(--ink);
    padding: 8px;
    font-weight: 550;
    background: var(--elevated);
    position: sticky;
    max-width: 116px;
}
thead th {
    top: 0;
    z-index: 2;
}
th:first-child {
    left: 0;
    z-index: 1;
    text-align: left;
    min-width: 118px;
    border-right: 1px solid var(--border);
}
thead th:first-child {
    z-index: 3;
    color: var(--muted);
}
th small {
    display: block;
    font: 11px/1.6 var(--mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
    width: clamp(90px, 100%, 12rem);
    margin-inline: auto;
}
th:first-child small {
    margin-inline-start: 0;
}
@media (max-width: 550px) {
    .filters {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    button[aria-pressed] {
        font-size: 12px;
        padding: 7px;
    }
}
td a,
.diagonal {
    display: grid;
    place-items: center;
    min-height: 44px;
    min-width: 54px;
    border-radius: 4px;
    background: var(--well);
    color: var(--muted);
}
td a:hover,
td a:focus-visible,
td a.selected {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    text-decoration: none;
}
a.neutral:not(.unknown) {
    background: #28313a;
    color: var(--ink);
}
.positive {
    background: #20433b;
    color: #beffe0;
}
.positive.medium {
    background: #26634e;
}
.positive.strong {
    background: #267650;
    color: white;
}
.negative {
    background: #482a2b;
    color: #ffd3cf;
}
.negative.medium {
    background: #743938;
}
.negative.strong {
    background: #a4403d;
    color: white;
}
@media (max-width: 550px) {
    th:first-child {
        min-width: 85px;
        max-width: 85px;
    }
    th small {
        width: 70px;
    }
    th {
        max-width: 93px;
        font-size: 12px;
        padding: 6px;
    }
}
</style>
