<script setup lang="ts">
import { computed } from 'vue'

import { number, time } from '@/shared/lib'

import type { Profile } from '../model/labels'
import { tCharacters as t } from '../model/messages'
const props = defineProps<{ actor: Profile }>()
const identity = computed(() => props.actor.selfIdentity)
const names = {
    temper: 'temper',
    selfControl: 'selfControl',
    aggression: 'aggression',
    courage: 'courage',
    kindness: 'kindness',
    lawfulness: 'lawfulness',
    resentment: 'resentment',
    newsSharing: 'newsSharing',
    credulity: 'credulity',
    anger: 'anger',
    fear: 'fear',
    stress: 'stress',
    insult: 'insult',
    threat: 'threat',
    theft: 'theft',
    attack: 'attack',
} as const

function traitName(key: string) {
    return Object.hasOwn(names, key) ? t(names[key as keyof typeof names]) : key
}

const speechLabels = {
    kind: 'speechKind',
    cheerful: 'speechCheerful',
    direct: 'speechDirect',
    joker: 'speechJoker',
    liar: 'speechLiar',
    grumbler: 'speechGrumbler',
    pedant: 'speechPedant',
    dreamer: 'speechDreamer',
    reserved: 'speechReserved',
    sly: 'speechSly',
    conversational: 'speechConversational',
    business: 'speechBusiness',
    gentle: 'speechGentle',
    figurative: 'speechFigurative',
} as const
const identityLabels = {
    female: 'genderFemale',
    male: 'genderMale',
    sexless: 'genderSexless',
    feminine: 'referenceFeminine',
    masculine: 'referenceMasculine',
    neuter: 'referenceNeuter',
    start: 'interjectionStart',
    middle: 'interjectionMiddle',
    end: 'interjectionEnd',
} as const

function speechLabel(id: string, fallback: string) {
    return Object.hasOwn(speechLabels, id)
        ? t(speechLabels[id as keyof typeof speechLabels])
        : fallback
}

function identityLabel(id: string) {
    return Object.hasOwn(identityLabels, id)
        ? t(identityLabels[id as keyof typeof identityLabels])
        : id
}
</script>
<template>
    <section class="panel stack">
        <h3>{{ t('identity') }}</h3>
        <p>{{ actor.personality }}</p>
        <template v-if="identity">
            <h4>{{ identity.name }}</h4>
            <p>{{ identity.description }}</p>
            <h4>{{ t('backstory') }}</h4>
            <p>{{ identity.backstory }}</p>
            <h4>{{ t('responsibilities') }}</h4>
            <ul>
                <li v-for="text in identity.responsibilities" :key="text">
                    {{ text }}
                </li>
            </ul>
            <h4>{{ t('selfReference') }}</h4>
            <p>{{ identity.selfReferenceGuidance }}</p>
            <small
                >{{ identityLabel(identity.gender) }} ·
                {{ identityLabel(identity.selfReference) }}</small
            >
        </template>
        <small v-else>{{ t('noBackstory') }}</small>
    </section>
    <div class="split">
        <section class="panel stack">
            <h3>{{ t('personality') }}</h3>
            <div
                v-for="(value, key) in actor.traits"
                :key="key"
                class="attribute"
            >
                <div class="spread">
                    <span>{{ traitName(key) }}</span
                    ><strong>{{ number(value) }}</strong>
                </div>
                <meter
                    min="0"
                    max="100"
                    :value="value"
                    :aria-label="traitName(key)"
                />
            </div>
        </section>
        <section class="panel stack">
            <h3>{{ t('emotions') }}</h3>
            <div
                v-for="(emotion, key) in actor.emotions"
                :key="key"
                class="attribute"
            >
                <div class="spread">
                    <span>{{ traitName(key) }}</span
                    ><strong>{{ number(emotion.value) }}</strong>
                </div>
                <meter
                    min="0"
                    max="100"
                    :value="emotion.value"
                    :aria-label="traitName(key)"
                />
                <small v-if="emotion.reason"
                    >{{ traitName(emotion.reason.trigger) }} ·
                    {{ emotion.reason.sourceId }}
                    {{ emotion.changedAt ? time(emotion.changedAt) : '' }} ·
                    {{ emotion.reason.incidentId }}</small
                >
            </div>
        </section>
    </div>
    <section class="panel stack">
        <h3>{{ t('speech') }}</h3>
        <template v-if="actor.speechStyle">
            <div
                v-for="trait in [
                    actor.speechStyle.tone,
                    ...actor.speechStyle.traits,
                ]"
                :key="trait.id"
            >
                <h4>{{ speechLabel(trait.id, trait.label) }}</h4>
                <p class="muted">{{ trait.instruction }}</p>
            </div>
        </template>
        <template v-if="identity?.speechHabits">
            <h4>{{ t('speechHabits') }}</h4>
            <ul>
                <li v-for="text in identity.speechHabits.guidance" :key="text">
                    {{ text }}
                </li>
            </ul>
            <p v-if="identity.speechHabits.interjection">
                {{ identity.speechHabits.interjection.variants.join(' · ') }}
                <small
                    >({{
                        identity.speechHabits.interjection.positions
                            .map(identityLabel)
                            .join(', ')
                    }})</small
                >
            </p>
        </template>
        <p v-if="!actor.speechStyle && !identity?.speechHabits" class="muted">
            {{ t('noSpeechStyle') }}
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
