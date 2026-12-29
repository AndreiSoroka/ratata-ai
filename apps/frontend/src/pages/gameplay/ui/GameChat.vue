<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

import type { ChatHistoryEntry } from '@/entities/chats'
import type { ChatInputState } from '@/game/runtime/chatInput'
import {
    focusWorldInput,
    publicChatOwnsKey,
    worldPointerBlocked,
} from '@/game/ui/keyboardOwnership'
import { tGame } from '@/shared/lib/i18n'
import { touchAction } from '@/shared/lib/input'
import { hudPanelButtonColors, UiButton } from '@/shared/ui/common'
import { ChatWidget } from '@/widgets/chats'

import { worldHudButtonAttrs } from '../model/uiKeyboard'

const props = defineProps<{ state: ChatInputState; entries: readonly ChatHistoryEntry[] }>()
const emit = defineEmits<{ draft: [value: string]; suspend: []; begin: [] }>()
const collapsed = ref(true)

const chatButton = {
    ...worldHudButtonAttrs,
    ...touchAction(() => {
        if (!worldPointerBlocked()) emit('begin')
    }),
}

watch(
    () => props.state.active,
    (active) => {
        if (window.matchMedia?.('(pointer: coarse)').matches) collapsed.value = !active
    }
)

function setCollapsed(value: boolean): void {
    collapsed.value = value
    if (value && props.state.active && window.matchMedia?.('(pointer: coarse)').matches)
        emit('suspend')
}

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
    <UiButton
        v-if="collapsed && !state.active"
        v-bind="chatButton"
        class="game-chat-open"
        appearance="panel"
        panel="panel-001"
        :colors="hudPanelButtonColors"
        :aria-label="tGame('game.conversation.expandChatHistory')"
    >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path
                fill-rule="evenodd"
                d="M2 3h20v15H11l-6 4v-4H2zm4 6v3h2V9zm5 0v3h2V9zm5 0v3h2V9z"
            />
        </svg>
    </UiButton>
    <ChatWidget
        :collapsed="collapsed"
        @update:collapsed="setCollapsed"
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
.game-chat-open {
    display: none;
}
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
@media (pointer: coarse) {
    .game-chat-open {
        position: absolute;
        z-index: 5;
        top: var(--game-hud-top);
        left: max(12px, env(safe-area-inset-left, 0px));
        --ui-button-panel-padding: 0;
        display: inline-flex;
        width: 48px;
        height: 48px;
        padding: 0;
    }
    .game-chat {
        top: var(--game-hud-top);
        left: max(12px, env(safe-area-inset-left, 0px));
        bottom: auto;
        z-index: 8;
        max-block-size: calc(100% - var(--game-hud-top) - 12px);
    }
    .game-chat.chat-frame--collapsed:not(:has(input)) {
        display: none;
    }
}
</style>
