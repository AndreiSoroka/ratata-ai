<script setup lang="ts">
import { computed } from 'vue'

import { characterHref } from '@/shared/config'
import { number, time } from '@/shared/lib'

import { modelText, type Profile } from '../model/labels'
const props = defineProps<{ actor: Profile }>()
const runtime = computed(() => props.actor.runtime)
function wait(ms: number | null) {
    if (ms === null) return 'Без срока'
    return ms > 0 ? number(ms / 1000) + ' с' : 'Нет'
}
</script>
<template>
    <section class="panel stack">
        <div class="spread">
            <h3>Состояние</h3>
            <small>Время мира {{ time(actor.at) }}</small>
        </div>
        <dl class="meta">
            <dt>Локация</dt>
            <dd>
                {{ actor.locationName }} · <code>{{ actor.locationId }}</code>
            </dd>
            <dt>Сейчас управляет</dt>
            <dd>
                {{ actor.controlSource === 'model' ? 'Модель' : 'Сценарий' }}
            </dd>
            <dt>Речь</dt>
            <dd>{{ actor.canSpeak ? 'Может говорить' : 'Не говорит' }}</dd>
            <dt>Тип существа</dt>
            <dd>{{ actor.creatureType }} · {{ actor.archetype }}</dd>
            <template v-if="actor.settings">
                <dt>Настройки ИИ</dt>
                <dd>{{ modelText(actor.settings) }}</dd>
                <dt>Тайм-аут</dt>
                <dd>{{ number(actor.settings.timeoutMs / 1000) }} с</dd>
            </template>
        </dl>
        <p v-if="!actor.aiEnabled" class="muted">
            У персонажа нет собственного модельного контроллера.
        </p>
        <a v-else :href="characterHref(actor.id, 'turns')">История решений →</a>
    </section>
    <template v-if="runtime">
        <section class="panel stack">
            <div class="spread">
                <h3>Текущая задача</h3>
                <span class="badge" :class="{ good: runtime.thinking }">{{
                    runtime.thinking
                        ? 'Модель отвечает'
                        : runtime.tradePaused
                          ? 'Пауза на обмен'
                          : runtime.awaitingFreshRequest
                            ? 'Ждёт обращения'
                            : runtime.active
                              ? 'Контроллер запущен'
                              : 'Контроллер выключен'
                }}</span>
            </div>
            <template v-if="runtime.task">
                <p>{{ runtime.task.request }}</p>
                <small v-if="runtime.task.background">{{
                    runtime.task.background
                }}</small>
                <dl class="meta">
                    <dt>ID задачи</dt>
                    <dd>{{ runtime.task.id }}</dd>
                    <dt>От кого</dt>
                    <dd>{{ runtime.task.requesterId ?? 'Автономно' }}</dd>
                    <dt>Шаги</dt>
                    <dd>
                        {{ runtime.task.steps }} из
                        {{ runtime.maxDecisionsPerTask }}
                    </dd>
                    <template v-if="runtime.task.targetId"
                        ><dt>Цель</dt>
                        <dd>{{ runtime.task.targetId }}</dd></template
                    >
                    <template v-if="runtime.task.deadline"
                        ><dt>Срок</dt>
                        <dd>{{ time(runtime.task.deadline) }}</dd></template
                    >
                </dl>
            </template>
            <p v-else class="muted">Нет активной задачи.</p>
            <dl class="meta">
                <dt>Действие</dt>
                <dd>{{ runtime.pendingAction ?? 'Нет' }}</dd>
                <dt>Ожидание</dt>
                <dd>{{ wait(runtime.waitMs) }}</dd>
                <dt>Ожидание из-за лимита</dt>
                <dd>{{ wait(runtime.budgetWaitMs) }}</dd>
            </dl>
            <div v-if="runtime.budget.length" class="stack tight">
                <h4>Общие лимиты вызовов</h4>
                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Интервал</th>
                                <th>Всего</th>
                                <th>Фоновые</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                v-for="limit in runtime.budget"
                                :key="limit.windowMs"
                            >
                                <td>
                                    {{ number(limit.windowMs / 60000) }} мин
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
            <h3>Очередь обращений · {{ runtime.inbox.length }}</h3>
            <div v-if="runtime.dialogue" class="stack tight">
                <small
                    >В работе · {{ runtime.dialogue.senderId }} ·
                    {{ time(runtime.dialogue.at) }}</small
                >
                <p>{{ runtime.dialogue.text }}</p>
            </div>
            <div v-for="event in runtime.inbox" :key="event.id">
                <small
                    >{{ time(event.at) }} · {{ event.senderId }} ·
                    {{
                        event.system
                            ? 'Система'
                            : event.channel === 'whisper'
                              ? 'Шёпот'
                              : 'Вслух'
                    }}</small
                >
                <p>{{ event.text }}</p>
            </div>
            <small v-if="!runtime.inbox.length">Новых обращений нет.</small>
        </section>
    </template>
</template>
