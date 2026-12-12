<script setup lang="ts">
import type { AdminCapabilities } from '@my-game-ratata/contracts'
import { computed, onUnmounted, provide, ref } from 'vue'

import { CharactersPage } from '@/pages/characters'
import { ProvidersPage } from '@/pages/providers'
import { RelationshipsPage } from '@/pages/relationships'
import { WorldPage } from '@/pages/world'
import { refreshKey, useResource } from '@/shared/api'
import { characterHref, parseRoute, readinessLabel } from '@/shared/config'
import {
    adminLocale,
    adminLocaleNames,
    adminLocales,
    isAdminLocale,
    setAdminLocale,
    tAdmin,
} from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import RecordingBar from './RecordingBar.vue'

const tick = ref(0)
const paused = ref(false)
provide(refreshKey, tick)
const route = ref(parseRoute(window.location.hash))
const historyRevision = ref(0)
function recordingChanged(cleared: boolean) {
    if (cleared) {
        historyRevision.value++
        const { page, actorId, section, person, turn } = route.value
        if (page === 'characters' && actorId && turn) {
            window.history.replaceState(
                null,
                '',
                characterHref(actorId, section, { person })
            )
            navigate()
        }
    }
    tick.value++
}
function navigate() {
    route.value = parseRoute(window.location.hash)
}
function changeLanguage(event: Event) {
    const selection = event.currentTarget
    if (
        selection instanceof HTMLSelectElement &&
        isAdminLocale(selection.value)
    )
        setAdminLocale(selection.value)
}
window.addEventListener('hashchange', navigate)
const capabilities = useResource<AdminCapabilities>(
    () => '/api/capabilities',
    false
)
const { data: access, error, refresh } = capabilities
function togglePause() {
    paused.value = !paused.value
    update()
}
function refreshAll() {
    tick.value++
    void refresh()
}
function update() {
    if (!paused.value && !document.hidden) {
        void refresh()
        tick.value++
    }
}
const timer = window.setInterval(update, 4000)
document.addEventListener('visibilitychange', update)
onUnmounted(() => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', update)
    window.removeEventListener('hashchange', navigate)
})
const menu = computed(() =>
    [
        {
            key: 'world',
            title: tAdmin('shell.world'),
            show: access.value?.local,
            icon: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0 -20 M2 12h20 M12 2c-5 6-5 14 0 20c5-6 5-14 0-20',
        },
        {
            key: 'ai',
            title: tAdmin('shell.ai'),
            show: access.value?.providers,
            icon: 'M3 7h4m4 0h10M3 17h10m4 0h4 M7 5h4v4H7z M13 15h4v4h-4z',
        },
        {
            key: 'characters',
            title: tAdmin('shell.characters'),
            show: access.value?.local,
            icon: 'M10 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8 M3 20v-1c0-6 14-6 14 0v1 M16 4q6 4 0 8 M18 15q4 1 3 5',
        },
        {
            key: 'relationships',
            title: tAdmin('shell.relationships'),
            show: access.value?.local,
            icon: 'M3 3h18v18H3z M3 9h18M3 15h18M9 3v18M15 3v18',
        },
    ].filter((link) => link.show)
)
const page = computed(
    () =>
        menu.value.find((item) => item.key === route.value.page) ??
        menu.value[0]
)
</script>
<template>
    <div class="shell">
        <aside class="rail">
            <div class="brand">
                <svg
                    viewBox="0 0 32 32"
                    width="32"
                    height="32"
                    aria-hidden="true"
                    fill="currentColor"
                >
                    <path
                        d="M14 1h4v5h4v4h4v4h5v4h-5v4h-4v4h-4v5h-4v-5h-4v-4H6v-4H1v-4h5v-4h4V6h4z"
                    />
                    <path
                        fill="var(--bg)"
                        d="M14 10h4v4h4v4h-4v4h-4v-4h-4v-4h4z"
                    />
                </svg>
                <strong>Ratata</strong><span>{{ tAdmin('shell.brand') }}</span>
            </div>
            <nav :aria-label="tAdmin('shell.navigation')">
                <a
                    v-for="item in menu"
                    :key="item.key"
                    :href="'#/' + item.key"
                    :aria-current="item.key === page?.key ? 'page' : undefined"
                >
                    <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <path :d="item.icon" />
                    </svg>
                    {{ item.title }}
                </a>
            </nav>
            <div class="server" v-if="access">
                <div class="row">
                    <i
                        :class="[
                            'dot',
                            { on: access.world === 'ready' && !error },
                        ]"
                    ></i
                    >{{
                        error
                            ? tAdmin('shell.disconnected')
                            : readinessLabel(access.world)
                    }}
                </div>
                <small
                    >{{
                        tAdmin(
                            access.profile === 'debug'
                                ? 'shell.debugWorld'
                                : 'shell.standardWorld'
                        )
                    }}
                    ·
                    {{
                        tAdmin(access.local ? 'shell.local' : 'shell.remote')
                    }}</small
                >
            </div>
        </aside>
        <main>
            <header class="heading">
                <h1>
                    {{
                        page?.key === 'world'
                            ? tAdmin('shell.advancedSettings')
                            : (page?.title ?? tAdmin('shell.advancedSettings'))
                    }}
                </h1>
                <div class="row">
                    <select
                        :aria-label="tAdmin('shell.language')"
                        :value="adminLocale"
                        @change="changeLanguage"
                    >
                        <option
                            v-for="locale in adminLocales"
                            :key="locale"
                            :lang="locale"
                            :value="locale"
                        >
                            {{ adminLocaleNames[locale] }}
                        </option>
                    </select>
                    <button
                        type="button"
                        class="subtle"
                        :aria-pressed="paused"
                        @click="togglePause"
                    >
                        {{ tAdmin(paused ? 'shell.resume' : 'shell.pause') }}
                        <span class="muted"
                            >· {{ tAdmin('shell.autoRefresh') }}</span
                        >
                    </button>
                    <button type="button" @click="refreshAll">
                        {{ tAdmin('common.refresh') }}
                    </button>
                </div>
            </header>
            <LoadNotice :error="error" :loading="!access" @retry="refresh" />
            <template v-if="access">
                <RecordingBar
                    v-if="access.local && access.world === 'ready'"
                    :scripted="access.profile === 'debug'"
                    @change="recordingChanged"
                />
                <WorldPage v-if="page?.key === 'world'" :access="access" />
                <ProvidersPage
                    v-else-if="page?.key === 'ai'"
                    :local="access.local"
                />
                <div v-else-if="!page" class="notice">
                    {{ tAdmin('shell.noAccess') }}
                </div>
                <div
                    v-else-if="access.world !== 'ready'"
                    class="notice"
                    role="status"
                >
                    {{ readinessLabel(access.world) }}.
                    {{ tAdmin('shell.charactersNotReady') }}
                </div>
                <CharactersPage
                    v-else-if="page.key === 'characters'"
                    :route="route"
                    :history-revision="historyRevision"
                />
                <RelationshipsPage
                    v-else-if="page.key === 'relationships'"
                    :route="route"
                />
            </template>
        </main>
    </div>
</template>
<style scoped>
.shell {
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    max-width: 1900px;
    margin-inline: auto;
}
.rail {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 32px;
    height: 100dvh;
    border-inline-end: 1px solid var(--line);
    background: var(--rail);
    padding: 26px 14px;
}
.brand {
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--accent);
    padding-inline: 8px;
}
.brand strong {
    font-size: 21px;
    letter-spacing: -0.6px;
    color: var(--ink);
}
.brand span {
    font-size: 12px;
    color: var(--muted);
    margin-top: 4px;
}
nav {
    display: grid;
    gap: 5px;
}
nav a {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 10px;
    text-decoration: none;
    font-weight: 540;
    font-size: 14px;
    color: var(--muted);
    border-radius: var(--radius);
}
nav a:hover {
    color: var(--ink);
    background: var(--elevated);
}
nav a[aria-current] {
    background: var(--soft);
    color: var(--accent);
}
nav svg {
    flex-shrink: 0;
}
.server {
    margin-top: auto;
    padding: 16px 8px 0;
    border-top: 1px solid var(--line);
    font-size: 14px;
}
.server small {
    display: block;
    margin: 4px 0 0 17px;
}
main {
    padding: 26px clamp(16px, 2vw, 36px) 72px;
}
.heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 24px;
}
@media (max-width: 1050px) {
    .shell {
        display: block;
    }
    .rail {
        position: static;
        height: auto;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        padding: 14px 16px 8px;
        gap: 12px;
        border-inline-end: 0;
        border-bottom: 1px solid var(--line);
    }
    .brand {
        padding: 0;
    }
    .server {
        grid-column: 2;
        grid-row: 1;
        margin: 0;
        padding: 0;
        border: 0;
        font-size: 12px;
    }
    .server small {
        display: none;
    }
    nav {
        grid-column: 1/-1;
        display: flex;
        overflow-x: auto;
        gap: 3px;
    }
    nav a {
        flex-shrink: 0;
        padding: 8px 10px;
    }
    main {
        padding-top: 20px;
    }
}
@media (max-width: 620px) {
    nav {
        display: grid;
        grid-template-columns: minmax(0, 0.86fr) minmax(0, 1.14fr);
    }
    nav a {
        font-size: 13px;
        padding: 8px 6px;
        gap: 6px;
    }
    nav a:last-child:nth-child(3) {
        grid-column: 1/-1;
    }
    .brand span {
        display: none;
    }
    .heading {
        margin-bottom: 14px;
    }
}
</style>
