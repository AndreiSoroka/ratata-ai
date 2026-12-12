<script setup lang="ts">
import type {
    AdminPrompts,
    AdminTurnDetail,
    AdminTurnPage,
} from '@my-game-ratata/contracts'
import { computed, nextTick, ref, watch } from 'vue'

import { debugPath, useResource } from '@/shared/api'
import { type AdminRoute, characterHref } from '@/shared/config'
import { number, time } from '@/shared/lib'
import { DataBlock, LoadNotice } from '@/shared/ui'

import { compareContexts } from '../model/compareContexts'
import {
    callKinds,
    modelText,
    type Profile,
    promptKinds,
    statusLabels,
} from '../model/labels'
import { tCharacters as t } from '../model/messages'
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
const categories = {
    reply_accepted: 'replyAccepted',
    draft_rejected: 'draftRejected',
    action_started: 'actionStarted',
    action_completed: 'actionCompleted',
    action_rejected: 'actionRejected',
    action_failed: 'actionFailed',
    action_cancelled: 'actionCancelled',
    provider_error: 'providerError',
    task_limit: 'taskLimit',
    request_status: 'requestStatus',
    speech_delivered: 'speechDelivered',
    speech_undelivered: 'speechUndelivered',
    model_feedback: 'modelFeedback',
    draft_queued: 'draftQueued',
    advice_queued: 'adviceQueued',
    advice_accepted: 'adviceAccepted',
    advice_rejected: 'adviceRejected',
    advice_cancelled: 'adviceCancelled',
    ...statusLabels,
} as const

function categoryLabel(category: string) {
    return Object.hasOwn(categories, category)
        ? t(categories[category as keyof typeof categories])
        : category
}
</script>
<template>
    <section class="panel stack" v-if="inPrompt">
        <h3>{{ t('currentPrompt') }}</h3>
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
                        ? t('cliTemplateUnsupported')
                        : t('noOwnPrompt')
                }}
            </p>
            <div
                class="stack tight"
                v-for="prompt in prompts.data.value.prompts"
                :key="prompt.kind"
            >
                <h4>{{ t(promptKinds[prompt.kind]) }}</h4>
                <DataBlock
                    :title="t('instructions')"
                    :value="prompt.instructions"
                />
                <DataBlock
                    :title="t('requestPrefix')"
                    :value="prompt.inputPrefix"
                />
                <DataBlock :title="t('replySchema')" :value="prompt.schema" />
            </div>
        </template>
    </section>
    <section class="panel stack">
        <div class="spread">
            <h3>
                {{ inPrompt ? t('recordedCallContext') : t('decisionHistory') }}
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
                    {{ t('earlier') }}
                </button>
                <button
                    v-if="cursors.length"
                    type="button"
                    @click="cursors.pop()"
                >
                    {{ t('later') }}
                </button>
                <button
                    v-if="selected || cursors.length"
                    type="button"
                    @click="latest"
                >
                    {{ t('latest') }}
                </button>
            </div>
        </div>
        <LoadNotice :error="error" :loading="!page" @retry="refresh" />
        <p class="muted" v-if="page && !page.items.length">
            {{
                cursors.length
                    ? t('noEarlierRecords')
                    : actor.aiEnabled
                      ? t('noRecordedTurns')
                      : t('noScriptedTurns')
            }}
        </p>
        <nav
            ref="list"
            class="turns"
            :aria-label="t('recordedTurns')"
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
                    ><strong>{{ t(promptKinds[turn.kind]) }}</strong></span
                >
                <small
                    >{{ turn.model ?? '—' }} ·
                    {{
                        t('callCount', { count: number(turn.attemptCount) })
                    }}</small
                >
                <span
                    class="badge"
                    :class="{
                        good: ['accepted', 'completed'].includes(turn.status),
                    }"
                    >{{ t(statusLabels[turn.status]) }}</span
                >
            </a>
        </nav>
        <small v-if="page?.items.length && !selected">
            {{ t('inspectTurn') }}
        </small>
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
                    {{ t(promptKinds[detail.kind]) }} ·
                    {{ time(detail.startedAt) }}
                </h3>
                <span class="badge">{{ t(statusLabels[detail.status]) }}</span>
            </div>
            <dl class="meta">
                <dt>{{ t('turnId') }}</dt>
                <dd>{{ detail.id }}</dd>
                <dt>{{ t('source') }}</dt>
                <dd>{{ detail.sourceId ?? '—' }}</dd>
                <dt>{{ t('task') }}</dt>
                <dd>{{ detail.taskId ?? '—' }}</dd>
                <dt>{{ t('provider') }}</dt>
                <dd>
                    {{ detail.provider ?? '—' }} · {{ detail.model ?? '—' }}
                </dd>
            </dl>
            <DataBlock :title="t('entireTurnJson')" :value="detail" />
            <a
                :href="
                    characterHref(actor.id, inPrompt ? 'turns' : 'prompt', {
                        turn: detail.id,
                    })
                "
                >{{
                    inPrompt
                        ? t('openDecisionHistory')
                        : t('compareWithCurrentPrompt')
                }}
                →</a
            >
        </section>
        <section class="panel stack" v-if="first">
            <div class="spread">
                <h3>{{ t('compareContexts') }}</h3>
                <button type="button" @click="first = undefined">
                    {{ t('reset') }}
                </button>
            </div>
            <LoadNotice :error="baseError" @retry="retryBase" />
            <small>{{
                t('baselineCall', {
                    turn: pinned ? time(pinned.startedAt) : first.turnId,
                    number: number(first.number),
                })
            }}</small>
            <label class="field"
                >{{ t('compareAgainstSelectedTurn') }}
                <select v-model="second">
                    <option :value="undefined">{{ t('chooseCall') }}</option>
                    <option
                        v-for="call in detail.attempts"
                        :key="call.number"
                        :value="call.number"
                        :disabled="
                            first.turnId === detail.id &&
                            first.number === call.number
                        "
                    >
                        {{
                            t('callOption', {
                                number: number(call.number),
                                time: time(call.startedAt),
                                kind: t(callKinds[call.kind]),
                            })
                        }}
                    </option>
                </select>
            </label>
            <small v-if="!second">{{ t('compareOtherTurn') }}</small>
            <template v-if="changes">
                <p v-if="!changes.length">{{ t('contextsMatch') }}</p>
                <template v-else>
                    <small>{{
                        t('contextDiffExplanation', {
                            count: number(changes.length),
                        })
                    }}</small>
                    <DataBlock
                        :title="t('changedFieldsJson')"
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
            <h3>{{ t('serverOutcome') }}</h3>
            <p v-if="!detail.events.length" class="muted">
                {{ t('noServerOutcome') }}
            </p>
            <div
                v-for="(event, i) in detail.events"
                :key="i"
                class="stack tight"
            >
                <div class="row">
                    <small>{{ time(event.at) }}</small
                    ><strong :title="event.category">{{
                        categoryLabel(event.category)
                    }}</strong
                    ><span v-if="event.action">{{ event.action }}</span>
                </div>
                <p v-if="event.reason">{{ event.reason }}</p>
                <code v-if="event.receiptId"
                    >{{ t('receipt') }} · {{ event.receiptId }}</code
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
