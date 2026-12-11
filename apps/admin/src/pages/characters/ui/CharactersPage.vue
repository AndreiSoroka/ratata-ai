<script setup lang="ts">
import type { AdminNpcRoster } from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import { type AdminRoute, characterHref, sectionNames } from '@/shared/config'
import { contains, number } from '@/shared/lib'
import { LoadNotice } from '@/shared/ui'

import { modes, type Profile, role } from '../model/labels'
import CharacterIdentity from './CharacterIdentity.vue'
import CharacterKnowledge from './CharacterKnowledge.vue'
import CharacterMemory from './CharacterMemory.vue'
import CharacterOverview from './CharacterOverview.vue'
import CharacterRelationships from './CharacterRelationships.vue'
import CharacterTurns from './CharacterTurns.vue'

const props = defineProps<{ route: AdminRoute; historyRevision: number }>()
const {
    data: roster,
    error,
    refresh,
} = useResource<AdminNpcRoster>(() => debugPath('npcs'))
const query = ref('')
const location = ref('')
const actorRole = ref('')
const mode = ref('')
const actors = computed(() =>
    [...(roster.value?.actors ?? [])].sort(
        (a, b) =>
            Number(b.aiEnabled) - Number(a.aiEnabled) ||
            Number(b.canSpeak) - Number(a.canSpeak) ||
            a.name.localeCompare(b.name, 'ru')
    )
)
const locations = computed(
    () =>
        new Map(
            actors.value.map((actor) => [actor.locationId, actor.locationName])
        )
)
const roles = computed(() => new Set(actors.value.map(role)))
const filtered = computed(() =>
    actors.value.filter(
        (actor) =>
            contains(
                query.value,
                actor.name,
                actor.id,
                actor.identityName ?? ''
            ) &&
            (!location.value || actor.locationId === location.value) &&
            (!actorRole.value || role(actor) === actorRole.value) &&
            (!mode.value ||
                actor.mode === mode.value ||
                (mode.value === 'model' && actor.controlSource === 'model') ||
                (mode.value === 'script' && actor.controlSource === 'script'))
    )
)
const fallback = ref('')
watch(actors, (list) => {
    if (!fallback.value)
        fallback.value =
            (list.find((actor) => actor.aiEnabled) ?? list[0])?.id ?? ''
})
const selected = computed(() => props.route.actorId || fallback.value)
const {
    data: profile,
    error: failure,
    refresh: reload,
} = useResource<Profile>(() =>
    selected.value ? debugPath('npcs', { actorId: selected.value }) : undefined
)
const listOpen = ref(!props.route.actorId)
const vitalLabels = {
    health: 'Здоровье',
    energy: 'Энергия',
    mana: 'Мана',
    satiety: 'Сытость',
} as const

function vitalText(vital: Profile['vitals'][keyof Profile['vitals']]) {
    return vital === null
        ? 'Не применяется'
        : `${number(vital.current)} / ${number(vital.max)}`
}
</script>
<template>
    <div class="characters">
        <aside class="roster panel stack" :class="{ collapsed: !listOpen }">
            <button
                class="spread switch"
                type="button"
                :aria-expanded="listOpen"
                aria-controls="chooser"
                @click="listOpen = !listOpen"
            >
                {{ listOpen ? 'Скрыть список' : 'Выбрать персонажа' }}
                <span> {{ filtered.length }} {{ listOpen ? '⌃' : '⌄' }}</span>
            </button>
            <div id="chooser" class="stack tight">
                <div class="spread">
                    <h2>Список NPC</h2>
                    <small>{{ filtered.length }} из {{ actors.length }}</small>
                </div>
                <input
                    type="search"
                    v-model="query"
                    placeholder="Имя или ID"
                    aria-label="Имя или ID"
                />
                <select aria-label="Локация" v-model="location">
                    <option value="">Все локации</option>
                    <option
                        v-for="[id, name] in locations"
                        :key="id"
                        :value="id"
                    >
                        {{ name }} · {{ id }}
                    </option>
                </select>
                <div class="filters">
                    <select aria-label="Роль" v-model="actorRole">
                        <option value="">Все роли</option>
                        <option
                            v-for="label in roles"
                            :key="label"
                            :value="label"
                        >
                            {{ label }}
                        </option>
                    </select>
                    <select aria-label="Управление" v-model="mode">
                        <option value="">Управление</option>
                        <optgroup label="Режим">
                            <option
                                v-for="(label, key) in modes"
                                :key="key"
                                :value="key"
                            >
                                {{ label }}
                            </option>
                        </optgroup>
                        <optgroup label="Сейчас">
                            <option value="model">Модель</option>
                            <option value="script">Сценарий сейчас</option>
                        </optgroup>
                    </select>
                </div>
                <LoadNotice
                    :error="error"
                    :loading="!roster"
                    @retry="refresh"
                />
                <p v-if="roster && !filtered.length" class="notice">
                    Нет подходящих NPC.
                </p>
                <nav class="people" aria-label="Выбор NPC">
                    <a
                        v-for="actor in filtered"
                        :key="actor.id"
                        :href="characterHref(actor.id, route.section)"
                        :aria-current="
                            selected === actor.id ? 'true' : undefined
                        "
                        @click="listOpen = false"
                    >
                        <div class="spread">
                            <strong>{{ actor.name }}</strong
                            ><span
                                class="badge"
                                :class="{ good: actor.aiEnabled }"
                                >{{ actor.aiEnabled ? 'ИИ' : 'Сценарий' }}</span
                            >
                        </div>
                        <small
                            >{{ role(actor) }} · {{ actor.locationName }}</small
                        >
                        <code>{{ actor.id }}</code>
                    </a>
                </nav>
            </div>
        </aside>
        <article class="stack">
            <LoadNotice
                :error="failure"
                :loading="!!selected && !profile"
                @retry="reload"
            />
            <template v-if="profile">
                <header class="stack tight">
                    <div class="row">
                        <h2>{{ profile.name }}</h2>
                        <span :class="['badge', { good: profile.alive }]">{{
                            profile.alive ? 'Жив' : 'Погиб'
                        }}</span
                        ><span class="badge">{{
                            profile.aiEnabled
                                ? modes[profile.mode]
                                : 'Без модели'
                        }}</span>
                    </div>
                    <small
                        >{{ role(profile) }} · {{ profile.locationName }} ·
                        <code>{{ profile.id }}</code></small
                    >
                    <dl class="vitals" aria-label="Ресурсы NPC">
                        <div v-for="(label, key) in vitalLabels" :key="key">
                            <dt>{{ label }}</dt>
                            <dd>{{ vitalText(profile.vitals[key]) }}</dd>
                        </div>
                    </dl>
                </header>
                <nav class="tabs" aria-label="Карточка NPC">
                    <a
                        v-for="(label, key) in sectionNames"
                        :key="key"
                        :aria-current="
                            route.section === key ? 'page' : undefined
                        "
                        :href="
                            characterHref(profile.id, key, {
                                person: route.person,
                                turn: route.turn,
                            })
                        "
                        >{{ label }}</a
                    >
                </nav>
                <div :key="profile.id" class="stack">
                    <CharacterOverview
                        v-if="route.section === 'overview'"
                        :actor="profile"
                    />
                    <CharacterIdentity
                        v-else-if="route.section === 'identity'"
                        :actor="profile"
                    />
                    <CharacterRelationships
                        v-else-if="route.section === 'relationships'"
                        :actor="profile"
                        :person="route.person"
                    />
                    <CharacterMemory
                        v-else-if="route.section === 'memory'"
                        :actor="profile"
                        :person="route.person"
                    />
                    <CharacterKnowledge
                        v-else-if="route.section === 'knowledge'"
                        :actor="profile"
                    />
                    <CharacterTurns
                        v-else
                        :key="historyRevision"
                        :actor="profile"
                        :route="route"
                    />
                </div>
            </template>
        </article>
    </div>
</template>
<style scoped>
.vitals {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    margin: 4px 0 0;
}
.vitals dt {
    color: var(--muted);
    font-size: 0.875rem;
}
.vitals dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
}
.characters {
    display: grid;
    grid-template-columns: minmax(245px, 24%) minmax(0, 1fr);
    gap: clamp(18px, 2vw, 30px);
    align-items: start;
}
.roster {
    padding: 14px;
    position: sticky;
    top: 12px;
}
.switch {
    display: none;
}
.filters {
    display: grid;
    grid-template-columns: 0.94fr 1.06fr;
    gap: 6px;
}
.filters select {
    padding-inline: 6px;
    font-size: 13px;
}
.people {
    overflow: auto;
    max-height: calc(100dvh - 263px);
    margin-inline: -5px;
    padding: 3px;
    scrollbar-width: thin;
}
.people a {
    display: grid;
    gap: 3px;
    padding: 10px 9px;
    color: var(--ink);
    border-radius: var(--radius);
    text-decoration: none;
}
.people .spread {
    gap: 3px;
}
.people small {
    font-size: 12px;
}
.people code {
    font-size: 11px;
}
.people a:hover {
    background: var(--elevated);
}
.people a[aria-current] {
    background: var(--soft);
    color: var(--accent);
}
.tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    border-bottom: 1px solid var(--line);
}
.tabs a {
    font-weight: 550;
    color: var(--muted);
    font-size: 14px;
    padding: 5px 0 9px;
    border-bottom: 2px solid transparent;
}
.tabs a[aria-current],
.tabs a:hover {
    color: var(--accent);
    border-bottom-color: currentColor;
    text-decoration: none;
}
@media (max-width: 820px) {
    .characters {
        grid-template-columns: minmax(0, 1fr);
    }
    .roster {
        position: static;
        gap: 10px;
    }
    .switch {
        display: flex;
        width: 100%;
    }
    .collapsed {
        border: 0;
        padding: 0;
    }
    .collapsed #chooser {
        display: none;
    }
    .people {
        max-height: 290px;
    }
    .tabs {
        gap: 2px 13px;
    }
    .tabs a {
        font-size: 13px;
    }
}
</style>
