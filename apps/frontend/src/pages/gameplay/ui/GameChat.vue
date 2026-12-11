<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

import type { ChatHistoryEntry } from '@/entities/chats'
import type { ChatInputState } from '@/game/runtime/chatInput'
import { focusWorldInput, publicChatOwnsKey } from '@/game/ui/keyboardOwnership'
import { ChatWidget } from '@/widgets/chats'

import { worldHudButtonAttrs } from '../model/uiKeyboard'

const props = defineProps<{ state: ChatInputState; entries: readonly ChatHistoryEntry[] }>()
const emit = defineEmits<{ draft: [value: string]; suspend: [] }>()
const collapsed = ref(true)

function handleChatTab(event: KeyboardEvent): void {
    if (!props.state.active || event.key !== 'Tab' || !publicChatOwnsKey(event)) return
    event.preventDefault()
    if (!(event.currentTarget instanceof HTMLElement)) return
    const editor = event.currentTarget.querySelector<HTMLInputElement>(
        'input[data-public-chat-input]'
    )
    if (editor !== document.activeElement) editor?.focus({ preventScroll: true })
}

function returnToGame(): void {
    if (props.state.active) emit('suspend')
    else focusWorldInput()
}

const historyAttrs = {
    listTabIndex: -1,
    onMousedown(event: MouseEvent): void {
        if (event.defaultPrevented) return
        // Let the browser select text first, even if the drag ends outside the history.
        window.addEventListener('mouseup', returnToGame, { capture: true, once: true })
    },
}
const composerAttrs = { autofocus: true, 'data-public-chat-input': '' }

onBeforeUnmount(() => window.removeEventListener('mouseup', returnToGame, true))
</script>
<template>
    <ChatWidget
        v-model:collapsed="collapsed"
        class="game-chat"
        :entries="entries"
        :draft="state.draft"
        :max-length="state.maxLength"
        :typing="state.active"
        :history-attrs="historyAttrs"
        :composer-attrs="composerAttrs"
        :button-attrs="worldHudButtonAttrs"
        @keydown.capture="handleChatTab"
        @pointerdown.stop
        @update:draft="emit('draft', $event)"
    />
</template>

<style scoped>
.game-chat {
    position: absolute;
    --game-chat-bottom: var(--game-hotbar-bottom, 16px);
    bottom: var(--game-chat-bottom);
    left: 12px;
    z-index: 5;
    width: min(370px, calc(100% - 24px));
    max-block-size: calc(100% - var(--game-chat-bottom) - 12px);
}

@media (max-width: 1140px) {
    .game-chat {
        --game-chat-bottom: var(--game-hotbar-top, 16px);
    }
}

@media (max-width: 740px) {
    .game-chat {
        width: min(300px, calc(100% - 24px));
    }
}
</style>
