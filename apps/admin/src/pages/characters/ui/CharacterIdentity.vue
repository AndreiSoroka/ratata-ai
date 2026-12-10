<script setup lang="ts">
import { computed } from 'vue'

import { number, time } from '@/shared/lib'

import type { Profile } from '../model/labels'
const props = defineProps<{ actor: Profile }>()
const identity = computed(() => props.actor.selfIdentity)
const names: Record<string, string> = {
    temper: 'Вспыльчивость',
    selfControl: 'Самоконтроль',
    aggression: 'Агрессия',
    courage: 'Смелость',
    kindness: 'Доброта',
    lawfulness: 'Законопослушность',
    resentment: 'Злопамятность',
    newsSharing: 'Общительность',
    credulity: 'Доверчивость',
    anger: 'Гнев',
    fear: 'Страх',
    stress: 'Стресс',
    insult: 'Оскорбление',
    threat: 'Угроза',
    theft: 'Кража',
    attack: 'Нападение',
}
</script>
<template>
    <section class="panel stack">
        <h3>Личность</h3>
        <p>{{ actor.personality }}</p>
        <template v-if="identity">
            <h4>{{ identity.name }}</h4>
            <p>{{ identity.description }}</p>
            <h4>Предыстория</h4>
            <p>{{ identity.backstory }}</p>
            <h4>Обязанности</h4>
            <ul>
                <li v-for="text in identity.responsibilities" :key="text">
                    {{ text }}
                </li>
            </ul>
            <h4>Как говорит о себе</h4>
            <p>{{ identity.selfReferenceGuidance }}</p>
            <small>{{ identity.gender }} · {{ identity.selfReference }}</small>
        </template>
        <small v-else>Отдельная предыстория не задана.</small>
    </section>
    <div class="split">
        <section class="panel stack">
            <h3>Характер</h3>
            <div
                v-for="(value, key) in actor.traits"
                :key="key"
                class="attribute"
            >
                <div class="spread">
                    <span>{{ names[key] ?? key }}</span
                    ><strong>{{ number(value) }}</strong>
                </div>
                <meter
                    min="0"
                    max="100"
                    :value="value"
                    :aria-label="names[key] ?? key"
                />
            </div>
        </section>
        <section class="panel stack">
            <h3>Эмоции</h3>
            <div
                v-for="(emotion, key) in actor.emotions"
                :key="key"
                class="attribute"
            >
                <div class="spread">
                    <span>{{ names[key] }}</span
                    ><strong>{{ number(emotion.value) }}</strong>
                </div>
                <meter
                    min="0"
                    max="100"
                    :value="emotion.value"
                    :aria-label="names[key]"
                />
                <small v-if="emotion.reason"
                    >{{
                        names[emotion.reason.trigger] ?? emotion.reason.trigger
                    }}
                    · {{ emotion.reason.sourceId }}
                    {{ emotion.changedAt ? time(emotion.changedAt) : '' }} ·
                    {{ emotion.reason.incidentId }}</small
                >
            </div>
        </section>
    </div>
    <section class="panel stack">
        <h3>Речь</h3>
        <template v-if="actor.speechStyle">
            <div
                v-for="trait in [
                    actor.speechStyle.tone,
                    ...actor.speechStyle.traits,
                ]"
                :key="trait.id"
            >
                <h4>{{ trait.label }}</h4>
                <p class="muted">{{ trait.instruction }}</p>
            </div>
        </template>
        <template v-if="identity?.speechHabits">
            <h4>Речевые привычки</h4>
            <ul>
                <li v-for="text in identity.speechHabits.guidance" :key="text">
                    {{ text }}
                </li>
            </ul>
            <p v-if="identity.speechHabits.interjection">
                {{ identity.speechHabits.interjection.variants.join(' · ') }}
                <small
                    >({{
                        identity.speechHabits.interjection.positions.join(', ')
                    }})</small
                >
            </p>
        </template>
        <p v-if="!actor.speechStyle && !identity?.speechHabits" class="muted">
            Нет индивидуальных настроек речи.
        </p>
    </section>
</template>
<style scoped>
.attribute {
    font-size: 14px;
}
meter {
    display: block;
    width: 100%;
    height: 10px;
}
meter::-webkit-meter-bar {
    background: var(--line);
    border: none;
}
meter::-webkit-meter-optimum-value {
    background: var(--accent);
}
</style>
