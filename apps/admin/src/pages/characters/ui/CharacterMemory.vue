<script setup lang="ts">
import type { AdminNpcMemory } from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import { characterHref, matrixHref } from '@/shared/config'
import { contains, time } from '@/shared/lib'
import { LoadNotice } from '@/shared/ui'

import type { Profile } from '../model/labels'
const props = defineProps<{ actor: Profile; person: string }>()
const sourceLabels = {
    heard: 'Услышано',
    seen: 'Наблюдение',
    authoritative: 'Подтверждено сервером',
}
const cursors = ref<string[]>([])
const query = ref('')
const channel = ref('')
const archive = ref('')
const source = ref('')
watch(
    () => props.person,
    () => {
        cursors.value = []
    }
)
const { data, error, refresh } = useResource<AdminNpcMemory>(() =>
    debugPath('memory', {
        actorId: props.actor.id,
        personId: props.person,
        before: cursors.value.at(-1),
    })
)
const {
    data: all,
    error: listError,
    refresh: reload,
} = useResource<AdminNpcMemory>(
    () =>
        props.person
            ? debugPath('memory', { actorId: props.actor.id })
            : undefined,
    false
)
const people = computed(() => all.value?.people ?? data.value?.people ?? [])
const messages = computed(
    () =>
        data.value?.messages.filter(
            (message) =>
                (!channel.value ||
                    (message.source !== 'seen' &&
                        channel.value === message.channel)) &&
                (!source.value || source.value === message.source) &&
                (!archive.value ||
                    (archive.value === 'archived') === message.archived) &&
                contains(
                    query.value,
                    message.text,
                    message.senderName,
                    message.senderId,
                    message.recipientId ?? '',
                    message.id
                )
        ) ?? []
)
function selectPerson(event: Event) {
    window.location.hash = characterHref(props.actor.id, 'memory', {
        person: (event.target as HTMLSelectElement).value,
    })
}
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>Чат и память</h3>
            <a v-if="person" :href="characterHref(actor.id, 'memory')"
                >Все собеседники</a
            >
        </div>
        <label class="field"
            >Собеседник
            <select :value="person" @change="selectPerson">
                <option value="">Все собеседники</option>
                <option
                    v-if="
                        person && !people.some((entry) => entry.id === person)
                    "
                    :value="person"
                >
                    {{ person }}
                </option>
                <option
                    v-for="entry in people"
                    :key="entry.id"
                    :value="entry.id"
                >
                    {{ entry.name }} · {{ entry.id }}
                    {{ entry.status === 'archived' ? '· Архив' : '' }}
                </option>
            </select>
        </label>
        <LoadNotice :error="listError" @retry="reload" />
        <LoadNotice :error="error" :loading="!data" @retry="refresh" />
        <button
            v-if="error && cursors.length"
            type="button"
            @click="cursors = []"
        >
            К последним сообщениям
        </button>
        <template v-if="data">
            <p v-if="data.memory">{{ data.memory }}</p>
            <details
                v-if="data.conversations.length"
                class="data-block"
                :open="!!person"
            >
                <summary>
                    Резюме разговоров · {{ data.conversations.length }}
                </summary>
                <div
                    v-for="conversation in data.conversations"
                    :key="conversation.key"
                    class="entry"
                >
                    <code>{{ conversation.key }}</code>
                    <p>{{ conversation.summary }}</p>
                </div>
            </details>
            <details
                v-if="data.people.length"
                class="data-block"
                :open="!!person"
            >
                <summary>
                    Долговременная память · {{ data.people.length }}
                </summary>
                <div
                    class="entry stack tight"
                    v-for="entry in data.people"
                    :key="entry.id"
                >
                    <div class="row">
                        <a
                            :href="
                                characterHref(actor.id, 'memory', {
                                    person: entry.id,
                                })
                            "
                            >{{ entry.name }}</a
                        >
                        <code>{{ entry.id }}</code
                        ><span class="badge" v-if="entry.compacted">Сжато</span
                        ><span class="badge" v-if="entry.status === 'archived'"
                            >Архив
                            {{
                                entry.retiredAt ? time(entry.retiredAt) : ''
                            }}</span
                        >
                    </div>
                    <p v-if="entry.summary">{{ entry.summary }}</p>
                    <p v-if="entry.lastStatement">
                        «{{ entry.lastStatement.text }}»
                        <small
                            >· {{ entry.lastStatement.sourceId }} ·
                            {{ time(entry.lastStatement.at) }}</small
                        >
                    </p>
                    <small v-if="entry.lastSeen"
                        >Последняя встреча · {{ time(entry.lastSeen.at) }} ·
                        {{ entry.lastSeen.locationId }} ({{
                            entry.lastSeen.position.x
                        }}, {{ entry.lastSeen.position.y }})</small
                    >
                    <small v-if="entry.sourceMessageIds.length"
                        >Источники ·
                        {{ entry.sourceMessageIds.join(', ') }}</small
                    >
                    <a
                        v-if="
                            entry.status === 'active' && entry.id !== actor.id
                        "
                        :href="matrixHref(actor.id, entry.id)"
                        >Отношения в обе стороны →</a
                    >
                </div>
            </details>
            <h3>История сообщений</h3>
            <input
                type="search"
                aria-label="Поиск по сообщениям"
                placeholder="Поиск по текущей странице"
                v-model="query"
            />
            <div class="filters">
                <select v-model="channel" aria-label="Канал">
                    <option value="">Все каналы</option>
                    <option value="say">Вслух</option>
                    <option value="whisper">Шёпот</option>
                </select>
                <select v-model="source" aria-label="Источник">
                    <option value="">Все источники</option>
                    <option
                        v-for="(label, key) in sourceLabels"
                        :key="key"
                        :value="key"
                    >
                        {{ label }}
                    </option>
                </select>
                <select v-model="archive" aria-label="Статус памяти">
                    <option value="">Вся история</option>
                    <option value="active">Активные</option>
                    <option value="archived">Архив</option>
                </select>
            </div>
            <div v-if="data.nextBefore || cursors.length" class="row">
                <button
                    type="button"
                    :disabled="!data.nextBefore"
                    @click="data.nextBefore && cursors.push(data.nextBefore)"
                >
                    Ранее
                </button>
                <button
                    type="button"
                    :disabled="!cursors.length"
                    @click="cursors.pop()"
                >
                    Позже
                </button>
                <button
                    type="button"
                    v-if="cursors.length > 1"
                    @click="cursors = []"
                >
                    К последним
                </button>
            </div>
            <p v-if="!messages.length" class="muted">
                {{
                    data.messages.length
                        ? 'Нет совпадений на этой странице.'
                        : 'Нет сохранённых сообщений.'
                }}
            </p>
            <div
                v-for="message in messages"
                :key="message.id"
                class="message stack tight"
            >
                <div class="row">
                    <small>{{ time(message.at) }}</small>
                    <strong :class="{ good: message.senderId === actor.id }">{{
                        message.senderName
                    }}</strong>
                    <span v-if="message.source !== 'seen'" class="badge">{{
                        message.channel === 'whisper' ? 'Шёпот' : 'Вслух'
                    }}</span>
                    <small>{{ sourceLabels[message.source] }}</small>
                    <span class="badge" v-if="message.archived">Архив</span>
                </div>
                <p>{{ message.text }}</p>
                <small
                    >{{ message.senderId }}
                    <template v-if="message.source !== 'seen'"
                        >→ {{ message.recipientId ?? 'Все рядом' }}</template
                    >
                    <template v-if="message.conversationPartnerId"
                        >· Собеседник
                        {{ message.conversationPartnerId }}</template
                    ></small
                >
                <small>{{ message.locationId }} · {{ message.id }}</small>
            </div>
        </template>
    </section>
</template>
<style scoped>
.entry,
.message {
    padding-block: 12px;
    border-bottom: 1px solid var(--line);
}
.entry:last-child,
.message:last-child {
    border-bottom: 0;
    padding-bottom: 0;
}
.message {
    padding-top: 0;
}
.message p {
    white-space: pre-wrap;
}
.filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
    gap: 8px;
}
</style>
