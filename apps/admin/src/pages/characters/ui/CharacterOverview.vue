<script setup lang="ts">
import { computed } from 'vue'

import { characterHref } from '@/shared/config'
import { number, time } from '@/shared/lib'
import { adminLocationName, tAdmin } from '@/shared/lib/i18n'

import { modelText, type Profile } from '../model/labels'
import { tCharacters as t } from '../model/messages'
const props = defineProps<{ actor: Profile }>()
const runtime = computed(() => props.actor.runtime)
function wait(ms: number | null) {
    if (ms === null) return t('noDeadline')
    return ms > 0
        ? tAdmin('common.seconds', { value: number(ms / 1000) })
        : t('none')
}
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>{{ t('state') }}</h3>
            <small>{{ t('worldTime', { time: time(actor.at) }) }}</small>
        </div>
        <dl class="meta">
            <dt>{{ t('location') }}</dt>
            <dd>
                {{ adminLocationName(actor.locationId, actor.locationName) }} ·
                <code>{{ actor.locationId }}</code>
            </dd>
            <dt>{{ t('currentController') }}</dt>
            <dd>
                {{
                    actor.controlSource === 'model' ? t('model') : t('scripted')
                }}
            </dd>
            <dt>{{ t('speech') }}</dt>
            <dd>{{ actor.canSpeak ? t('canSpeak') : t('cannotSpeak') }}</dd>
            <dt>{{ t('creatureType') }}</dt>
            <dd>{{ t(actor.creatureType) }} · {{ t(actor.archetype) }}</dd>
            <template v-if="actor.settings">
                <dt>{{ t('aiSettings') }}</dt>
                <dd>{{ modelText(actor.settings) }}</dd>
                <dt>{{ t('timeout') }}</dt>
                <dd>
                    {{
                        tAdmin('common.seconds', {
                            value: number(actor.settings.timeoutMs / 1000),
                        })
                    }}
                </dd>
            </template>
        </dl>
        <p v-if="!actor.aiEnabled" class="muted">
            {{ t('noDedicatedController') }}
        </p>
        <a v-else :href="characterHref(actor.id, 'turns')">
            {{ t('decisionHistoryLink') }}
        </a>
    </section>
    <template v-if="runtime">
        <section class="panel stack">
            <div class="spread">
                <h3>{{ t('currentTask') }}</h3>
                <span class="badge" :class="{ good: runtime.thinking }">{{
                    runtime.thinking
                        ? t('modelResponding')
                        : runtime.tradePaused
                          ? t('tradePaused')
                          : runtime.awaitingFreshRequest
                            ? t('waitingForRequest')
                            : runtime.active
                              ? t('controllerRunning')
                              : t('controllerStopped')
                }}</span>
            </div>
            <template v-if="runtime.task">
                <p>{{ runtime.task.request }}</p>
                <small v-if="runtime.task.background">{{
                    runtime.task.background
                }}</small>
                <dl class="meta">
                    <dt>{{ t('taskId') }}</dt>
                    <dd>{{ runtime.task.id }}</dd>
                    <dt>{{ t('from') }}</dt>
                    <dd>{{ runtime.task.requesterId ?? t('autonomous') }}</dd>
                    <dt>{{ t('steps') }}</dt>
                    <dd>
                        {{
                            t('countOf', {
                                shown: number(runtime.task.steps),
                                total: number(runtime.maxDecisionsPerTask),
                            })
                        }}
                    </dd>
                    <template v-if="runtime.task.targetId"
                        ><dt>{{ t('target') }}</dt>
                        <dd>{{ runtime.task.targetId }}</dd></template
                    >
                    <template v-if="runtime.task.deadline"
                        ><dt>{{ t('deadline') }}</dt>
                        <dd>{{ time(runtime.task.deadline) }}</dd></template
                    >
                </dl>
            </template>
            <p v-else class="muted">{{ t('noActiveTask') }}</p>
            <dl class="meta">
                <dt>{{ t('action') }}</dt>
                <dd>{{ runtime.pendingAction ?? t('none') }}</dd>
                <dt>{{ t('wait') }}</dt>
                <dd>{{ wait(runtime.waitMs) }}</dd>
                <dt>{{ t('quotaWait') }}</dt>
                <dd>{{ wait(runtime.budgetWaitMs) }}</dd>
            </dl>
            <div v-if="runtime.budget.length" class="stack tight">
                <h4>{{ t('sharedCallLimits') }}</h4>
                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>{{ t('interval') }}</th>
                                <th>{{ t('total') }}</th>
                                <th>{{ t('background') }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                v-for="limit in runtime.budget"
                                :key="limit.windowMs"
                            >
                                <td>
                                    {{
                                        tAdmin('common.minutes', {
                                            value: number(
                                                limit.windowMs / 60000
                                            ),
                                        })
                                    }}
                                </td>
                                <td>
                                    {{ limit.calls }} / {{ limit.maxCalls }}
                                </td>
                                <td>
                                    {{ limit.background }} /
                                    {{ limit.maxBackground }}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </section>
        <section class="panel stack">
            <h3>{{ t('inbox', { count: number(runtime.inbox.length) }) }}</h3>
            <div v-if="runtime.dialogue" class="stack tight">
                <small
                    >{{ t('inProgress') }} · {{ runtime.dialogue.senderId }} ·
                    {{ time(runtime.dialogue.at) }}</small
                >
                <p>{{ runtime.dialogue.text }}</p>
            </div>
            <div v-for="event in runtime.inbox" :key="event.id">
                <small
                    >{{ time(event.at) }} · {{ event.senderId }} ·
                    {{
                        event.system
                            ? t('system')
                            : event.channel === 'whisper'
                              ? t('whisper')
                              : t('say')
                    }}</small
                >
                <p>{{ event.text }}</p>
            </div>
            <small v-if="!runtime.inbox.length">
                {{ t('noPendingRequests') }}
            </small>
        </section>
    </template>
</template>
