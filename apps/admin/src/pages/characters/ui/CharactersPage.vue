<script setup lang="ts">
import { type AdminNpcRoster, npcDisplayName } from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import {
    type AdminRoute,
    characterHref,
    sectionLabel,
    sectionNames,
} from '@/shared/config'
import { contains, number } from '@/shared/lib'
import { adminLocale, adminLocationName, adminNpcName } from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import {
    actorRoleId,
    actorRoleLabel,
    modes,
    type Profile,
} from '../model/labels'
import { tCharacters as t } from '../model/messages'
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
const actorRole = ref<ReturnType<typeof actorRoleId> | ''>('')
const mode = ref('')
const actors = computed(() =>
    [...(roster.value?.actors ?? [])].sort(
        (a, b) =>
            Number(b.aiEnabled) - Number(a.aiEnabled) ||
            Number(b.canSpeak) - Number(a.canSpeak) ||
            adminNpcName(a.id, a.name).localeCompare(
                adminNpcName(b.id, b.name),
                adminLocale.value
            )
    )
)
const locations = computed(
    () =>
        new Map(
            actors.value.map((actor) => [actor.locationId, actor.locationName])
        )
)
const roles = computed(() => new Set(actors.value.map(actorRoleId)))
const filtered = computed(() =>
    actors.value.filter(
        (actor) =>
            contains(
                query.value,
                actor.name,
                npcDisplayName(actor.id, 'en') ?? '',
                actor.id,
                actor.identityName ?? ''
            ) &&
            (!location.value || actor.locationId === location.value) &&
            (!actorRole.value || actorRoleId(actor) === actorRole.value) &&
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
    health: 'health',
    energy: 'energy',
    mana: 'mana',
    satiety: 'satiety',
} as const

function vitalText(vital: Profile['vitals'][keyof Profile['vitals']]) {
    return vital === null
        ? t('notApplicable')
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
                {{ listOpen ? t('hideRoster') : t('chooseCharacter') }}
                <span>
                    {{ number(filtered.length) }}
                    {{ listOpen ? '⌃' : '⌄' }}</span
                >
            </button>
            <div id="chooser" class="stack tight">
                <div class="spread">
                    <h2>{{ t('npcRoster') }}</h2>
                    <small>{{
                        t('countOf', {
                            shown: number(filtered.length),
                            total: number(actors.length),
                        })
                    }}</small>
                </div>
                <input
                    type="search"
                    v-model="query"
                    :placeholder="t('nameOrId')"
                    :aria-label="t('nameOrId')"
                />
                <select :aria-label="t('location')" v-model="location">
                    <option value="">{{ t('allLocations') }}</option>
                    <option
                        v-for="[id, name] in locations"
                        :key="id"
                        :value="id"
                    >
                        {{ adminLocationName(id, name) }} · {{ id }}
                    </option>
                </select>
                <div class="filters">
                    <select :aria-label="t('role')" v-model="actorRole">
                        <option value="">{{ t('allRoles') }}</option>
                        <option
                            v-for="roleId in roles"
                            :key="roleId"
                            :value="roleId"
                        >
                            {{ actorRoleLabel(roleId) }}
                        </option>
                    </select>
                    <select :aria-label="t('control')" v-model="mode">
                        <option value="">{{ t('control') }}</option>
                        <optgroup :label="t('mode')">
                            <option
                                v-for="(label, key) in modes"
                                :key="key"
                                :value="key"
                            >
                                {{ t(label) }}
                            </option>
                        </optgroup>
                        <optgroup :label="t('currently')">
                            <option value="model">{{ t('model') }}</option>
                            <option value="script">
                                {{ t('scriptControlling') }}
                            </option>
                        </optgroup>
                    </select>
                </div>
                <LoadNotice
                    :error="error"
                    :loading="!roster"
                    @retry="refresh"
                />
                <p v-if="roster && !filtered.length" class="notice">
                    {{ t('noNpcMatch') }}
                </p>
                <nav class="people" :aria-label="t('selectNpc')">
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
                            <strong>{{
                                adminNpcName(actor.id, actor.name)
                            }}</strong
                            ><span
                                class="badge"
                                :class="{ good: actor.aiEnabled }"
                                >{{
                                    actor.aiEnabled ? t('ai') : t('scripted')
                                }}</span
                            >
                        </div>
                        <small
                            >{{ actorRoleLabel(actorRoleId(actor)) }} ·
                            {{
                                adminLocationName(
                                    actor.locationId,
                                    actor.locationName
                                )
                            }}</small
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
                        <h2>{{ adminNpcName(profile.id, profile.name) }}</h2>
                        <span :class="['badge', { good: profile.alive }]">{{
                            profile.alive ? t('alive') : t('dead')
                        }}</span
                        ><span class="badge">{{
                            profile.aiEnabled
                                ? t(modes[profile.mode])
                                : t('withoutModel')
                        }}</span>
                    </div>
                    <small
                        >{{ actorRoleLabel(actorRoleId(profile)) }} ·
                        {{
                            adminLocationName(
                                profile.locationId,
                                profile.locationName
                            )
                        }}
                        · <code>{{ profile.id }}</code></small
                    >
                    <dl class="vitals" :aria-label="t('npcResources')">
                        <div v-for="(label, key) in vitalLabels" :key="key">
                            <dt>{{ t(label) }}</dt>
                            <dd>{{ vitalText(profile.vitals[key]) }}</dd>
                        </div>
                    </dl>
                </header>
                <nav class="tabs" :aria-label="t('npcProfile')">
                    <a
                        v-for="(_, key) in sectionNames"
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
                        >{{ sectionLabel(key) }}</a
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
