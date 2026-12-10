<script setup lang="ts">
import type {
    AdminKnowledge,
    AdminSearchResult,
    AdminSearchScore,
} from '@my-game-ratata/contracts'
import { computed, onUnmounted, ref, shallowRef } from 'vue'

import { debugPath, errorText, request, useResource } from '@/shared/api'
import { contains, time } from '@/shared/lib'
import { LoadNotice } from '@/shared/ui'

import type { Profile } from '../model/labels'

const props = defineProps<{ actor: Profile }>()
const { data, error, refresh } = useResource<AdminKnowledge>(() =>
    debugPath('knowledge', { actorId: props.actor.id })
)
const filter = ref('')
const group = ref('')
const query = ref('')
const searching = ref(false)
const result = shallowRef<AdminSearchResult>()
const problem = ref('')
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
    return (
        'Итог ' +
        item.score.toFixed(3) +
        ' · Лексика ' +
        item.lexical.toFixed(3) +
        ' · Семантика ' +
        (item.semantic?.toFixed(3) ?? '—')
    )
}
async function search() {
    if (!query.value.trim() || searching.value) return
    searching.value = true
    problem.value = ''
    result.value = undefined
    try {
        result.value = await request<AdminSearchResult>(
            debugPath('search'),
            'POST',
            { actorId: props.actor.id, query: query.value.trim() },
            controller.signal
        )
    } catch (reason) {
        problem.value = errorText(reason)
    } finally {
        searching.value = false
    }
}
</script>
<template>
    <section class="panel stack">
        <h3>Проверить, что найдёт ИИ</h3>
        <form class="row" @submit.prevent="search">
            <input
                v-model="query"
                type="search"
                required
                maxlength="300"
                placeholder="Например, где купить травы?"
                aria-label="Запрос для ИИ"
            />
            <button
                class="accent"
                type="submit"
                :disabled="!query.trim() || searching"
            >
                {{ searching ? 'Ищем…' : 'Проверить' }}
            </button>
        </form>
        <p v-if="problem" role="alert" class="warning">{{ problem }}</p>
        <div v-if="result" class="stack">
            <div class="spread">
                <strong>«{{ result.query }}»</strong
                ><span class="badge good">{{
                    result.mode === 'hybrid'
                        ? 'Гибридный поиск'
                        : 'Лексический поиск'
                }}</span>
            </div>
            <small
                >Статей {{ result.entries.length }} · Воспоминаний
                {{ result.memories.length }}</small
            >
            <div v-for="entry in result.entries" :key="entry.id" class="entry">
                <strong>{{ entry.id }}</strong
                ><small>{{ entry.source }} · {{ entry.group }}</small>
                <p>{{ entry.text }}</p>
                <small class="good">{{ scores(entry) }}</small>
            </div>
            <div v-for="entry in result.memories" :key="entry.id" class="entry">
                <strong>Воспоминание · {{ time(entry.at) }}</strong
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
                Совпадений нет.
            </p>
        </div>
        <small
            >Пробный поиск не вызывает модель и не меняет память
            персонажа.</small
        >
    </section>
    <section class="panel stack">
        <h3>Доступные знания</h3>
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <template v-if="data">
            <dl class="meta">
                <dt>Темы</dt>
                <dd>{{ data.topics.join(', ') || '—' }}</dd>
                <dt>Специализация</dt>
                <dd>{{ data.expertise.join(', ') || '—' }}</dd>
            </dl>
            <div class="row">
                <input
                    v-model="filter"
                    type="search"
                    placeholder="Поиск по каталогу"
                    aria-label="Поиск по каталогу"
                />
                <select v-model="group" aria-label="Группа знаний">
                    <option value="">Все группы</option>
                    <option v-for="name in groups" :key="name">
                        {{ name }}
                    </option>
                </select>
            </div>
            <small
                >Показано {{ entries.length }} из {{ data.entries.length }}.
                Статья доступна по запросу. Переданный модели текст можно
                проверить в истории решений.</small
            >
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
                        >Источник · {{ entry.source }}
                        {{ entry.locationId }}</small
                    >
                    <small v-if="entry.extends"
                        >Дополнение к {{ entry.extends }}</small
                    >
                    <small v-if="entry.aliases?.length"
                        >Также · {{ entry.aliases.join(', ') }}</small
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
