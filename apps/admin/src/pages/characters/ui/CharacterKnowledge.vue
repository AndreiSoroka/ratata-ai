<script setup lang="ts">
import type {
    AdminKnowledge,
    AdminSearchResult,
    AdminSearchScore,
} from '@my-game-ratata/contracts'
import { computed, onUnmounted, ref, shallowRef } from 'vue'

import { debugPath, errorText, request, useResource } from '@/shared/api'
import { contains, time } from '@/shared/lib'
import { formatAdminNumber } from '@/shared/lib/i18n'
import { LoadNotice } from '@/shared/ui'

import type { Profile } from '../model/labels'
import { tCharacters as t } from '../model/messages'

const props = defineProps<{ actor: Profile }>()
const { data, error, refresh } = useResource<AdminKnowledge>(() =>
    debugPath('knowledge', { actorId: props.actor.id })
)
const filter = ref('')
const group = ref('')
const query = ref('')
const searching = ref(false)
const result = shallowRef<AdminSearchResult>()
const failure = shallowRef<{ reason: unknown }>()
const problem = computed(() =>
    failure.value === undefined ? '' : errorText(failure.value.reason)
)
const controller = new AbortController()
onUnmounted(() => controller.abort())
const groups = computed(
    () => new Set(data.value?.entries.map((item) => item.group))
)
const entries = computed(
    () =>
        data.value?.entries.filter(
            (item) =>
                (!group.value || item.group === group.value) &&
                contains(
                    filter.value,
                    item.id,
                    item.text,
                    item.source,
                    ...(item.aliases ?? [])
                )
        ) ?? []
)
function scores(item: AdminSearchScore) {
    const score = (value: number) =>
        formatAdminNumber(value, {
            minimumFractionDigits: 3,
            maximumFractionDigits: 3,
        })
    return t('knowledgeScores', {
        overall: score(item.score),
        lexical: score(item.lexical),
        semantic: item.semantic == null ? '—' : score(item.semantic),
    })
}
async function search() {
    if (!query.value.trim() || searching.value) return
    searching.value = true
    failure.value = undefined
    result.value = undefined
    try {
        result.value = await request<AdminSearchResult>(
            debugPath('search'),
            'POST',
            { actorId: props.actor.id, query: query.value.trim() },
            controller.signal
        )
    } catch (reason) {
        failure.value = { reason }
    } finally {
        searching.value = false
    }
}
</script>
<template>
    <section class="panel stack">
        <h3>{{ t('previewSearch') }}</h3>
        <form class="row" @submit.prevent="search">
            <input
                v-model="query"
                type="search"
                required
                maxlength="300"
                :placeholder="t('knowledgeExample')"
                :aria-label="t('aiQuery')"
            />
            <button
                class="accent"
                type="submit"
                :disabled="!query.trim() || searching"
            >
                {{ searching ? t('searching') : t('preview') }}
            </button>
        </form>
        <p v-if="problem" role="alert" class="warning">{{ problem }}</p>
        <div v-if="result" class="stack">
            <div class="spread">
                <strong>«{{ result.query }}»</strong
                ><span class="badge good">{{
                    result.mode === 'hybrid'
                        ? t('hybridSearch')
                        : t('lexicalSearch')
                }}</span>
            </div>
            <small>{{
                t('knowledgeResultCounts', {
                    articles: formatAdminNumber(result.entries.length),
                    memories: formatAdminNumber(result.memories.length),
                })
            }}</small>
            <div v-for="entry in result.entries" :key="entry.id" class="entry">
                <strong>{{ entry.id }}</strong
                ><small>{{ entry.source }} · {{ entry.group }}</small>
                <p>{{ entry.text }}</p>
                <small class="good">{{ scores(entry) }}</small>
            </div>
            <div v-for="entry in result.memories" :key="entry.id" class="entry">
                <strong>{{
                    t('memoryResult', { time: time(entry.at) })
                }}</strong
                ><small
                    >{{ entry.senderId }} · {{ entry.source }} ·
                    {{ entry.id }}</small
                >
                <p>{{ entry.text }}</p>
                <small class="good">{{ scores(entry) }}</small>
            </div>
            <p
                v-if="!result.entries.length && !result.memories.length"
                class="muted"
            >
                {{ t('noSearchResults') }}
            </p>
        </div>
        <small>{{ t('searchPrivacy') }}</small>
    </section>
    <section class="panel stack">
        <h3>{{ t('availableKnowledge') }}</h3>
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <template v-if="data">
            <dl class="meta">
                <dt>{{ t('topics') }}</dt>
                <dd>{{ data.topics.join(', ') || '—' }}</dd>
                <dt>{{ t('expertise') }}</dt>
                <dd>{{ data.expertise.join(', ') || '—' }}</dd>
            </dl>
            <div class="row">
                <input
                    v-model="filter"
                    type="search"
                    :placeholder="t('searchCatalog')"
                    :aria-label="t('searchCatalog')"
                />
                <select v-model="group" :aria-label="t('knowledgeGroup')">
                    <option value="">{{ t('allKnowledgeGroups') }}</option>
                    <option v-for="name in groups" :key="name">
                        {{ name }}
                    </option>
                </select>
            </div>
            <small>{{
                t('knowledgeShown', {
                    shown: formatAdminNumber(entries.length),
                    total: formatAdminNumber(data.entries.length),
                })
            }}</small>
            <details
                v-for="entry in entries"
                :key="entry.id"
                class="data-block"
            >
                <summary>
                    {{ entry.text.split('\n')[0]?.slice(0, 95) || entry.id }}
                    <small>· {{ entry.group }}</small>
                </summary>
                <div class="entry">
                    <p>{{ entry.text }}</p>
                    <code>{{ entry.id }}</code>
                    <small
                        >{{ t('source') }} · {{ entry.source }}
                        {{ entry.locationId }}</small
                    >
                    <small v-if="entry.extends">{{
                        t('knowledgeExtends', { entry: entry.extends })
                    }}</small>
                    <small v-if="entry.aliases?.length"
                        >{{ t('knowledgeAliases') }} ·
                        {{ entry.aliases.join(', ') }}</small
                    >
                </div>
            </details>
        </template>
    </section>
</template>
<style scoped>
.row input {
    flex: 1 1 170px;
}
select {
    flex: 1 1 130px;
}
.entry {
    display: grid;
    gap: 7px;
    padding-top: 10px;
}
.entry p {
    white-space: pre-wrap;
}
</style>
