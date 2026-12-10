<script setup lang="ts">
import type {
    AdminPrompts,
    AdminTurnDetail,
    AdminTurnPage,
} from '@my-game-ratata/contracts'
import { computed, nextTick, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import { type AdminRoute, characterHref } from '@/shared/config'
import { time } from '@/shared/lib'
import { DataBlock, LoadNotice } from '@/shared/ui'

import { compareContexts } from '../model/compareContexts'
import {
    modelText,
    type Profile,
    promptKinds,
    statusLabels,
} from '../model/labels'
import TurnAttempt from './TurnAttempt.vue'

const props = defineProps<{ actor: Profile; route: AdminRoute }>()
const cursors = ref<string[]>([])
const list = ref<HTMLElement>()
const inPrompt = computed(() => props.route.section === 'prompt')
function path(turnId?: string, before?: string) {
    return debugPath('turns', { actorId: props.actor.id, turnId, before })
}
const prompts = useResource<AdminPrompts>(
    () =>
        inPrompt.value
            ? debugPath('prompts', { actorId: props.actor.id })
            : undefined,
    false
)
watch(() => JSON.stringify(props.actor.settings), prompts.refresh)
const {
    data: page,
    error,
    refresh,
} = useResource<AdminTurnPage>(() => path(undefined, cursors.value.at(-1)))
const selected = computed(() => props.route.turn)
function latest() {
    cursors.value = []
    if (list.value) list.value.scrollTop = 0
    window.location.hash = characterHref(props.actor.id, props.route.section)
}
// Keep the same visible row under the reader's eyes when another turn arrives above it.
watch(page, async (next, previous) => {
    const element = list.value
    if (
        !element ||
        !next ||
        !previous ||
        element.scrollTop === 0 ||
        next.items[0]?.id === previous.items[0]?.id
    )
        return
    const top = element.getBoundingClientRect().top
    const anchor = Array.from(element.children).find(
        (row) => row.getBoundingClientRect().bottom > top
    )
    if (!anchor) return
    const before = anchor.getBoundingClientRect().top
    await nextTick()
    if (element.contains(anchor))
        element.scrollTop += anchor.getBoundingClientRect().top - before
})
function useTurn(id: () => string | undefined) {
    const turn = useResource<AdminTurnDetail>(
        () => (id() ? path(id()) : undefined),
        false
    )
    watch(page, (current) => {
        if (!current || !id()) return
        const summary = current.items.find((item) => item.id === id())
        // An off-page turn may have been evicted even though its page cursor still exists.
        if (
            !summary ||
            summary.updatedAt !== turn.data.value?.updatedAt ||
            summary.status !== turn.data.value.status ||
            summary.attemptCount !== turn.data.value.attemptCount
        )
            void turn.refresh()
    })
    return turn
}
const {
    data: detail,
    error: problem,
    refresh: reload,
} = useTurn(() => selected.value)
const first = ref<{ turnId: string; number: number }>()
const second = ref<number>()
const {
    data: baseline,
    error: baseError,
    refresh: retryBase,
} = useTurn(() =>
    first.value && first.value.turnId !== selected.value
        ? first.value.turnId
        : undefined
)
const pinned = computed(() =>
    first.value?.turnId === selected.value ? detail.value : baseline.value
)
const changes = computed(() => {
    const a = pinned.value?.attempts.find(
        (attempt) => attempt.number === first.value?.number
    )
    const b = detail.value?.attempts.find(
        (attempt) => attempt.number === second.value
    )
    return a && b ? compareContexts(a.input, b.input) : undefined
})
function pin(value: number) {
    first.value = { turnId: selected.value, number: value }
    second.value = undefined
}
watch(selected, () => {
    second.value = undefined
})
const categories: Record<string, string> = {
    reply_accepted: 'Ответ принят',
    draft_rejected: 'Черновик отклонён',
    action_started: 'Начато действие',
    action_completed: 'Действие выполнено',
    action_rejected: 'Действие отклонено',
    action_failed: 'Ошибка действия',
    action_cancelled: 'Действие отменено',
    request_status: 'Состояние обращения',
    speech_delivered: 'Реплика прозвучала',
    speech_undelivered: 'Реплика не доставлена',
    model_feedback: 'Обратная связь модели',
    draft_queued: 'Черновик в очереди',
    advice_queued: 'Совет в очереди',
    advice_accepted: 'Совет принят',
    advice_rejected: 'Совет отклонён',
    advice_cancelled: 'Совет отменён',
    ...statusLabels,
}
</script>
<template>
    <section class="panel stack" v-if="inPrompt">
        <h3>Текущий промпт</h3>
        <LoadNotice
            :error="prompts.error.value"
            :loading="!prompts.data.value"
            @retry="prompts.refresh"
        />
        <template v-if="prompts.data.value">
            <p v-if="prompts.data.value.settings">
                {{ modelText(prompts.data.value.settings) }}
            </p>
            <p class="muted" v-if="!prompts.data.value.prompts.length">
                {{
                    actor.aiEnabled
                        ? 'Провайдер не предоставляет шаблон CLI.'
                        : 'Нет собственной модели и промпта.'
                }}
            </p>
            <div
                class="stack tight"
                v-for="prompt in prompts.data.value.prompts"
                :key="prompt.kind"
            >
                <h4>{{ promptKinds[prompt.kind] }}</h4>
                <DataBlock title="Инструкции" :value="prompt.instructions" />
                <DataBlock
                    title="Префикс запроса"
                    :value="prompt.inputPrefix"
                />
                <DataBlock title="Схема ответа" :value="prompt.schema" />
            </div>
        </template>
    </section>
    <section class="panel stack">
        <div class="spread">
            <h3>
                {{
                    inPrompt ? 'Контекст записанного вызова' : 'История решений'
                }}
            </h3>
            <div
                class="row"
                v-if="page?.nextBefore || cursors.length || selected"
            >
                <button
                    v-if="page?.nextBefore || cursors.length"
                    type="button"
                    :disabled="!page?.nextBefore"
                    @click="page?.nextBefore && cursors.push(page.nextBefore)"
                >
                    Ранее
                </button>
                <button
                    v-if="cursors.length"
                    type="button"
                    @click="cursors.pop()"
                >
                    Позже
                </button>
                <button
                    v-if="selected || cursors.length"
                    type="button"
                    @click="latest"
                >
                    К последним
                </button>
            </div>
        </div>
        <LoadNotice :error="error" :loading="!page" @retry="refresh" />
        <p class="muted" v-if="page && !page.items.length">
            {{
                cursors.length
                    ? 'Более ранних записей нет.'
                    : actor.aiEnabled
                      ? 'Записанных ходов пока нет. Включите запись и обратитесь к NPC.'
                      : 'У сценарного NPC нет собственных вызовов модели. Записанных ходов нет.'
            }}
        </p>
        <nav
            ref="list"
            class="turns"
            aria-label="Записанные ходы"
            v-if="page?.items.length"
        >
            <a
                v-for="turn in page.items"
                :key="turn.id"
                :href="
                    characterHref(actor.id, route.section, { turn: turn.id })
                "
                :aria-current="selected === turn.id ? 'true' : undefined"
            >
                <span class="row"
                    ><time>{{ time(turn.startedAt) }}</time
                    ><strong>{{ promptKinds[turn.kind] }}</strong></span
                >
                <small
                    >{{ turn.model ?? '—' }} · Вызовов
                    {{ turn.attemptCount }}</small
                >
                <span
                    class="badge"
                    :class="{
                        good: ['accepted', 'completed'].includes(turn.status),
                    }"
                    >{{ statusLabels[turn.status] }}</span
                >
            </a>
        </nav>
        <small v-if="page?.items.length && !selected"
            >Выберите ход для просмотра входных данных, ответа и
            результата.</small
        >
    </section>
    <LoadNotice
        :error="problem"
        :loading="!!selected && !detail"
        @retry="reload"
    />
    <template v-if="detail">
        <section class="panel stack">
            <div class="spread">
                <h3>
                    {{ promptKinds[detail.kind] }} ·
                    {{ time(detail.startedAt) }}
                </h3>
                <span class="badge">{{ statusLabels[detail.status] }}</span>
            </div>
            <dl class="meta">
                <dt>ID хода</dt>
                <dd>{{ detail.id }}</dd>
                <dt>Источник</dt>
                <dd>{{ detail.sourceId ?? '—' }}</dd>
                <dt>Задача</dt>
                <dd>{{ detail.taskId ?? '—' }}</dd>
                <dt>Провайдер</dt>
                <dd>
                    {{ detail.provider ?? '—' }} · {{ detail.model ?? '—' }}
                </dd>
            </dl>
            <DataBlock title="Весь ход · JSON" :value="detail" />
            <a
                :href="
                    characterHref(actor.id, inPrompt ? 'turns' : 'prompt', {
                        turn: detail.id,
                    })
                "
                >{{
                    inPrompt
                        ? 'Открыть историю решений'
                        : 'Сопоставить с текущим промптом'
                }}
                →</a
            >
        </section>
        <section class="panel stack" v-if="first">
            <div class="spread">
                <h3>Сравнение контекстов</h3>
                <button type="button" @click="first = undefined">
                    Сбросить
                </button>
            </div>
            <LoadNotice :error="baseError" @retry="retryBase" />
            <small
                >Первый вызов ·
                {{ pinned ? time(pinned.startedAt) : first.turnId }} · №
                {{ first.number }}</small
            >
            <label class="field"
                >Сравнить с вызовом выбранного хода
                <select v-model="second">
                    <option :value="undefined">Выберите вызов</option>
                    <option
                        v-for="call in detail.attempts"
                        :key="call.number"
                        :value="call.number"
                        :disabled="
                            first.turnId === detail.id &&
                            first.number === call.number
                        "
                    >
                        № {{ call.number }} · {{ time(call.startedAt) }} ·
                        {{ call.kind }}
                    </option>
                </select>
            </label>
            <small v-if="!second"
                >Для сравнения с другим ходом выберите его в списке выше.</small
            >
            <template v-if="changes">
                <p v-if="!changes.length">Контексты совпадают.</p>
                <template v-else>
                    <small
                        >Отличий {{ changes.length }}. В каждой записи показаны
                        путь к полю, исходное и новое значения. Отсутствующий
                        ключ означает, что поля не было.</small
                    >
                    <DataBlock
                        title="Изменённые поля · JSON"
                        :value="changes"
                        expanded
                    />
                </template>
            </template>
        </section>
        <TurnAttempt
            v-for="call in detail.attempts"
            :key="detail.id + '-' + call.number"
            :call="call"
            :in-prompt="inPrompt"
            @compare="pin(call.number)"
        />
        <section class="panel stack" v-if="!inPrompt">
            <h3>Результат на сервере</h3>
            <p v-if="!detail.events.length" class="muted">
                Сервер пока не зафиксировал результат.
            </p>
            <div
                v-for="(event, i) in detail.events"
                :key="i"
                class="stack tight"
            >
                <div class="row">
                    <small>{{ time(event.at) }}</small
                    ><strong :title="event.category">{{
                        categories[event.category] ?? event.category
                    }}</strong
                    ><span v-if="event.action">{{ event.action }}</span>
                </div>
                <p v-if="event.reason">{{ event.reason }}</p>
                <code v-if="event.receiptId"
                    >Подтверждение · {{ event.receiptId }}</code
                >
            </div>
        </section>
    </template>
</template>
<style scoped>
.turns {
    display: grid;
    max-height: 260px;
    overflow: auto;
}
.turns a {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
    padding: 10px;
    border-radius: var(--radius);
    color: var(--ink);
    text-decoration: none;
    font-size: 14px;
}
.turns a:hover {
    background: var(--elevated);
}
.turns a[aria-current] {
    background: var(--soft);
    color: var(--accent);
}
time {
    font: 13px var(--mono);
}
</style>
