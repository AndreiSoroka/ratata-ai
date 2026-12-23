<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

import { type GameMessageKey, tGame } from '@/shared/lib/i18n'
import { darkPanelButtonColors, UiButton, UiFrame } from '@/shared/ui/common'

import type { ConnectionRecoveryState } from '../model/connectionRecovery'
import { dialogActionKeys } from '../model/dialogActionKeys'
import { useEscapeOwner } from '../model/uiEscapeOwners'

const props = defineProps<{ state: ConnectionRecoveryState }>()
const emit = defineEmits<{ retry: []; cancel: [] }>()
const messages = {
    reconnecting: 'game.canvas.reconnecting',
    failed: 'game.canvas.reconnectFailed',
    busy: 'game.canvas.resumeBusy',
    unavailable: 'game.canvas.resumeUnavailable',
    invalid: 'game.canvas.resumeRejected',
    incompatible: 'game.canvas.resumeIncompatible',
} as const satisfies Record<ConnectionRecoveryState, GameMessageKey>
const dialog = ref<HTMLDialogElement>()
const headingId = useId()
const detailId = useId()

function focusAction(): void {
    dialog.value?.querySelector<HTMLButtonElement>('button:enabled')?.focus()
}

useEscapeOwner({ active: () => true, escape: focusAction, element: dialog, priority: 250 })
onMounted(async () => {
    await nextTick()
    const panel = dialog.value
    if (!panel) return
    if (panel.showModal && panel.isConnected) panel.showModal()
    else panel.open = true
    focusAction()
})
watch(() => props.state, focusAction, { flush: 'post' })
onBeforeUnmount(() => dialog.value?.close?.())
</script>

<template>
    <dialog
        ref="dialog"
        class="connection-recovery"
        :data-state="state"
        :aria-labelledby="headingId"
        :aria-describedby="detailId"
        @cancel.prevent
        @keydown.stop="dialogActionKeys($event, dialog, focusAction)"
        @keyup.stop
    >
        <div class="game-frame-host">
            <UiFrame variant="window" />
            <h2 :id="headingId">{{ tGame('game.canvas.connectionLost') }}</h2>
            <p :id="detailId" role="status">{{ tGame(messages[state]) }}</p>
            <UiButton
                v-if="state === 'reconnecting' || state === 'failed' || state === 'busy'"
                data-dialog-action="retry"
                variant="primary"
                :disabled="state === 'reconnecting'"
                @click="emit('retry')"
            >
                {{ tGame('game.canvas.reconnect') }}
            </UiButton>
            <UiButton
                data-dialog-action="cancel"
                :colors="darkPanelButtonColors"
                @click="emit('cancel')"
            >
                {{ tGame('game.canvas.backToSignIn') }}
            </UiButton>
        </div>
    </dialog>
</template>

<style scoped>
.connection-recovery {
    width: min(420px, 100vw - 24px);
    max-width: none;
    max-height: calc(100dvh - 24px);
    margin: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-dark-panel-text);
    text-align: center;
    overflow-wrap: anywhere;
}
.connection-recovery::backdrop {
    background: var(--ui-character-scrim);
}
.game-frame-host {
    display: grid;
    gap: 12px;
    padding: clamp(20px, 5vw, 28px);
}
h2 {
    margin: 0;
    color: var(--ui-dark-panel-title);
    font: 600 24px/1.2 var(--game-ui-control-font);
}
p {
    display: grid;
    align-items: center;
    margin: 0 0 4px;
    font:
        16px/1.45 system-ui,
        sans-serif;
    min-height: 2lh;
}
@media (max-width: 430px) {
    p {
        min-height: 3lh;
    }
}
</style>
