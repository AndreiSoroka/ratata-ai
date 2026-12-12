<script setup lang="ts">
import type {
    CharacterSnapshot,
    GameEventPayload,
    SpeechTranslationServerMessage,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { speechDisplayText } from '@/entities/chats'
import { characterName, gameLocale, tGame } from '@/shared/lib/i18n'
import { UiFrame } from '@/shared/ui/common'

import { chatDuration } from '../../../game/runtime/chatInput'
import type { RatataGame } from '../../../game/runtime/ratataGame'
import { returnFromSpeech } from '../model/dialogueSpeechKeys'
import { speechBubbleId } from '../model/speechReceipts'
import { useEscapeOwner } from '../model/uiEscapeOwners'
import { type BubbleSpeech, incomingWhisperBubble } from '../model/whisperBubbles'
const props = defineProps<{
    game?: Pick<RatataGame, 'projectCharacter'>
    snapshot?: WorldSnapshot
    player: CharacterSnapshot
}>()
const ambient = ref<BubbleSpeech[]>([])
const frame = ref(0)
const sizes = ref(new Map<string, { width: number; height: number }>())
const elements = new Map<string, HTMLElement>()
useEscapeOwner({
    priority: 90,
    active: () =>
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest('.speech-text') !== null,
    escape: () => document.querySelector<HTMLCanvasElement>('[data-game-canvas]')?.focus(),
})
const resize =
    typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver((entries) => {
              for (const entry of entries) measure(entry.target)
          })
function measure(element: Element): void {
    if (!elements.has(element.id)) return
    const { width, height } = element.getBoundingClientRect()
    const previous = sizes.value.get(element.id)
    if (width > 0 && height > 0 && (width !== previous?.width || height !== previous.height))
        sizes.value.set(element.id, { width, height })
}
function bindBubble(key: string, value: unknown): void {
    const previous = elements.get(key)
    if (!(value instanceof HTMLElement)) {
        if (previous) resize?.unobserve(previous)
        elements.delete(key)
        sizes.value.delete(key)
        return
    }
    if (previous !== value) {
        if (previous) resize?.unobserve(previous)
        elements.set(key, value)
        resize?.observe(value)
    }
    measure(value)
}
onBeforeUnmount(() => {
    resize?.disconnect()
    elements.clear()
})
const timer = window.setInterval(() => {
    frame.value++
    ambient.value = ambient.value.filter((entry) => entry.until > Date.now())
}, 50)
onBeforeUnmount(() => window.clearInterval(timer))
const dialogue = computed(() => props.snapshot?.adventure?.dialogue)
let fallbackReceipt = 0
const received = new Map<string, number>()
const receivedWhispers = new Set<string>()
watch([() => props.snapshot?.serverEpoch, () => props.player.id], () => {
    received.clear()
    receivedWhispers.clear()
    clear()
})
watch(
    () => [dialogue.value?.npcId, dialogue.value?.speechId],
    () => {
        ambient.value = ambient.value.filter((entry) => entry.id !== dialogue.value?.npcId)
        if (dialogue.value?.speechId !== undefined)
            received.set(dialogue.value.npcId, dialogue.value.speechId)
    },
    { immediate: true }
)
watch(
    () => props.snapshot?.social?.privateMessages,
    () => {
        if (props.snapshot) receiveWhispers(props.snapshot)
    },
    { immediate: true }
)
const speechActivity = computed(() => props.snapshot?.social?.speechActivity ?? [])
const pendingNpcReplies = computed(() => {
    const npcIds = new Set(
        props.snapshot?.characters
            .filter((actor) => actor.interactions?.dialogueMode)
            .map((actor) => actor.id)
    )
    return new Set(
        speechActivity.value.map(({ actorId }) => actorId).filter((id) => npcIds.has(id))
    )
})
const bubbles = computed(() => {
    void frame.value
    const conversation =
        dialogue.value?.kind === 'sign' ||
        dialogue.value?.kind === 'quest_board' ||
        dialogue.value?.kind === 'herb_lesson'
            ? undefined
            : dialogue.value
    const entries = ambient.value.filter((entry) => entry.id !== conversation?.npcId)
    if (conversation?.text.trim())
        entries.push({
            id: conversation.npcId,
            receipt: conversation.speechId ?? 'active',
            text: conversation.text,
            until: Infinity,
            ...(conversation.textMessage === undefined
                ? {}
                : { textMessage: conversation.textMessage }),
            ...(conversation.workerActivity === undefined
                ? {}
                : { workerActivity: conversation.workerActivity }),
        })
    return entries
        .filter(({ id, whisper }) => whisper || !pendingNpcReplies.value.has(id))
        .flatMap((entry) => {
            const anchor = props.game?.projectCharacter(entry.id)
            const character = props.snapshot?.characters.find(
                (candidate) => candidate.id === entry.id && (!entry.whisper || candidate.alive)
            )
            if (!anchor || !character) return []
            const maxWidth = Math.min(360, anchor.width - 24)
            const size = sizes.value.get(speechBubbleId(entry.id, entry.receipt)) ?? {
                width: maxWidth,
                height: 0,
            }
            const width = Math.min(maxWidth, size.width)
            const height = size.height
            const x = Math.max(12, Math.min(anchor.width - width - 12, anchor.x - width / 2))
            const below = anchor.y - height - 12 < 12 && 'lowerY' in anchor
            const y = Math.max(
                12,
                Math.min(
                    anchor.height - height - 12,
                    below ? anchor.lowerY + 12 : anchor.y - height - 12
                )
            )
            return [
                {
                    ...entry,
                    text: speechDisplayText(entry),
                    language: bubbleLanguage(entry),
                    name: characterName(character.id, character.nickname),
                    active: entry.id === conversation?.npcId,
                    below,
                    style: {
                        left: `${x}px`,
                        top: `${y}px`,
                        maxWidth: `${maxWidth}px`,
                        '--speech-tail': `${Math.max(14, Math.min(width - 14, anchor.x - x))}px`,
                    },
                },
            ]
        })
})
function bubbleLanguage(entry: BubbleSpeech) {
    return (
        entry.translation?.locale ??
        (entry.textMessage === undefined ? entry.language : gameLocale.value)
    )
}
const typing = computed(() => {
    void frame.value
    const speaking = new Set(bubbles.value.map((bubble) => bubble.id))
    return speechActivity.value.flatMap((entry) => {
        if (speaking.has(entry.actorId)) return []
        const actor = props.snapshot?.characters.find((character) => character.id === entry.actorId)
        const anchor = props.game?.projectCharacter(entry.actorId)
        if (!actor?.alive || !anchor) return []
        return [
            {
                ...entry,
                name: characterName(actor.id, actor.nickname),
                style: {
                    left: `${Math.max(14, Math.min(anchor.width - 48, anchor.x - 21))}px`,
                    top: `${Math.max(8, Math.min(anchor.height - 34, anchor.y - 34 >= 8 ? anchor.y - 34 : 'lowerY' in anchor ? anchor.lowerY + 8 : 8))}px`,
                },
            },
        ]
    })
})
function receive(event: GameEventPayload): void {
    if (event.kind !== 'chat' || !event.actorId || !event.text) return
    if (event.targetId && event.targetId !== props.player.id) return
    if (!acceptReceipt(event.actorId, event.speechId)) return
    if (dialogue.value?.npcId === event.actorId) return
    showAmbient({
        id: event.actorId,
        receipt: event.speechId ?? `local-${++fallbackReceipt}`,
        text: event.text,
        until: Date.now() + chatDuration(event.text),
        language: event.language,
        ...(event.textMessage === undefined ? {} : { textMessage: event.textMessage }),
        ...(event.workerActivity === undefined ? {} : { workerActivity: event.workerActivity }),
    })
}
function showAmbient(speech: BubbleSpeech): void {
    ambient.value = [...ambient.value.filter((entry) => entry.id !== speech.id), speech].slice(-8)
}
function receiveWhispers(world: WorldSnapshot): void {
    if (!props.player.alive) return
    for (const message of world.social?.privateMessages ?? []) {
        if (message.senderId === props.player.id) continue
        const speech = incomingWhisperBubble(message, receivedWhispers, world)
        if (speech && speech.id !== dialogue.value?.npcId) showAmbient(speech)
        if (!message.translation) continue
        const existing = ambient.value.find(
            ({ whisper, receipt }) => whisper && receipt === message.id
        )
        if (existing) existing.translation = message.translation
    }
}
function translate({ actorId, speechId, locale, text }: SpeechTranslationServerMessage): void {
    const entry = ambient.value.find(
        (speech) =>
            speech.id === actorId && speech.receipt === speechId && speech.until > Date.now()
    )
    if (entry) {
        entry.text = text
        entry.language = locale
    }
}
function acceptReceipt(actorId: string, receipt: number | undefined): boolean {
    if (receipt === undefined) return true
    if (receipt <= (received.get(actorId) ?? -1)) return false
    received.set(actorId, receipt)
    if (received.size > 128) received.delete(received.keys().next().value!)
    return true
}
function clear(): void {
    ambient.value = []
}
defineExpose({ receive, translate, clear })
</script>
<template>
    <div class="speech-layer">
        <div
            v-for="activity in typing"
            :key="`${activity.actorId}:${activity.id}`"
            class="speech-typing game-frame-host"
            :style="activity.style"
            :aria-label="
                tGame(activity.kind === 'thinking' ? 'game.chat.thinking' : 'game.chat.typing', {
                    name: activity.name,
                })
            "
            aria-live="off"
            role="img"
        >
            <UiFrame variant="speech" />
            <span class="speech-typing__dot" aria-hidden="true"></span
            ><span class="speech-typing__dot" aria-hidden="true"></span
            ><span class="speech-typing__dot" aria-hidden="true"></span>
        </div>
        <article
            v-for="bubble in bubbles"
            :id="speechBubbleId(bubble.id, bubble.receipt)"
            :key="speechBubbleId(bubble.id, bubble.receipt)"
            :ref="(element) => bindBubble(speechBubbleId(bubble.id, bubble.receipt), element)"
            class="speech-bubble game-frame-host"
            :class="{ 'speech-bubble--below': bubble.below }"
            :style="bubble.style"
            :aria-label="bubble.name"
            :aria-live="bubble.active ? 'polite' : 'off'"
            aria-atomic="true"
        >
            <UiFrame variant="speech" />
            <strong class="speech-speaker">{{ bubble.name }}</strong>
            <div
                :tabindex="bubble.active ? 0 : -1"
                :lang="bubble.language"
                class="speech-text"
                @keydown.stop="returnFromSpeech($event, speechBubbleId(bubble.id, bubble.receipt))"
                @keyup.stop
            >
                {{ bubble.text }}
            </div>
        </article>
    </div>
</template>
<style scoped src="./speechBubbles.css"></style>
