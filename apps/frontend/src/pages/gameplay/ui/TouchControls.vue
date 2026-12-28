<script setup lang="ts">
import type { CharacterSnapshot, ClientMessage } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import type { QuickAction } from '@/entities/quick-actions'
import { hasOpenGameWindow, worldPointerBlocked } from '@/game/ui/keyboardOwnership'
import { tGame } from '@/shared/lib/i18n'
import { touchAction } from '@/shared/lib/input'
import { darkPanelButtonColors, UiButton } from '@/shared/ui/common'
import { KenneyMobileButton, KenneyMobileStick } from '@/shared/ui/external'

import { useTouchMovement } from '../model/touchMovement'

const props = defineProps<{
    player: CharacterSnapshot
    serverTime: number
    actionReceiptId: string | undefined
    primary: QuickAction | null | undefined
    prompt: string | undefined
    selected: boolean
}>()
const emit = defineEmits<{
    command: [message: ClientMessage]
    start: []
    turn: []
    primary: []
    cycle: [group: 'hostile' | 'non-hostile']
    interact: []
    sneak: []
    cancel: []
}>()
const sneaking = computed(() => props.player.movement?.mode === 'sneaking')
const dashCooldown = computed(() => props.player.movement?.dashCooldownMsLeft ?? 0)
const { stick, stunned, prepareCommand, observeStun } = useTouchMovement(
    props,
    (axis, starting) => {
        if (starting) emit('start')
        emit('command', { type: 'move_input', axis })
    },
    () => emit('turn')
)
const { thumb, offset, active, update, end, reset } = stick

function leaveSpeech() {
    // A touch on the controls prevents native focus transfer from a readable bubble.
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.matches('.speech-text') && !hasOpenGameWindow())
        focused.blur()
}

function start(event: PointerEvent) {
    // During stun no movement command will cancel a click-to-walk route.
    if (stick.start(event) && stunned.value) emit('start')
}

function touchButton(action: () => void) {
    return {
        'data-world-hud-button': '',
        tabindex: -1,
        ...touchAction(() => {
            if (!stunned.value && !worldPointerBlocked()) action()
        }),
    }
}

const sneak = touchButton(() => emit('sneak'))
const friendly = touchButton(() => emit('cycle', 'non-hostile'))
const hostile = touchButton(() => emit('cycle', 'hostile'))
const dash = touchButton(() => emit('command', { type: 'dash' }))
const usePrimary = touchButton(() => emit('primary'))
const cancel = touchButton(() => emit('cancel'))
const interact = touchButton(() => {
    reset()
    emit('interact')
})
defineExpose({ reset, prepareCommand, observeStun, stunned })
</script>
<template>
    <div
        class="touch-controls"
        role="group"
        :aria-label="tGame('game.world.touchControls')"
        @contextmenu.prevent
        @pointerdown.capture="leaveSpeech"
        @pointerdown.stop
    >
        <div
            class="touch-stick"
            role="group"
            :aria-label="tGame('game.world.touchStick')"
            @pointerdown.prevent="start"
            @pointermove="update"
            @pointerup="end"
            @pointercancel="end"
            @lostpointercapture="end"
        >
            <KenneyMobileStick
                v-bind="thumb"
                :active="active"
                :style="{ transform: `translate(${offset.x}px, ${offset.y}px)` }"
            />
        </div>
        <KenneyMobileButton
            v-bind="sneak"
            class="touch-sneak"
            :label="tGame('game.world.sneak')"
            :active="sneaking"
            :aria-pressed="sneaking"
            :disabled="stunned || (player.abilities?.casting?.walkWhileCasting && !sneaking)"
        >
            <svg viewBox="0 0 24 24" fill="currentColor">
                <path
                    d="M5 5c3-1 5 5 4 9H3C1 10 2 6 5 5Zm-2 11h6v2a3 3 0 0 1-6 0zm16-15c3 1 4 5 2 9h-6c-1-4 1-10 4-9zm-4 11h6v2a3 3 0 0 1-6 0z"
                />
            </svg>
        </KenneyMobileButton>
        <div class="touch-actions">
            <KenneyMobileButton
                v-bind="friendly"
                :disabled="stunned"
                class="touch-friendly"
                icon="search"
                :label="tGame('game.world.nextFriendly')"
            />
            <KenneyMobileButton
                v-bind="hostile"
                :disabled="stunned"
                class="touch-hostile"
                icon="crosshair"
                :label="tGame('game.world.nextHostile')"
            />
            <KenneyMobileButton
                v-bind="dash"
                class="touch-dash"
                icon="chevrons"
                :label="tGame('game.world.dash')"
                :disabled="stunned || dashCooldown > 0"
            >
                <template v-if="dashCooldown > 0" #default>{{
                    Math.ceil(dashCooldown / 1000)
                }}</template>
            </KenneyMobileButton>
            <KenneyMobileButton
                v-bind="usePrimary"
                :disabled="stunned"
                class="touch-primary"
                icon="sword"
                :label="primary?.label ?? tGame('game.world.assignSlotNumber', { number: 1 })"
                :active="primary?.active"
            >
                <template v-if="!primary" #default>+</template>
                <template v-else-if="primary.icon.kind === 'image'" #default>
                    <img :src="primary.icon.src" alt="" />
                </template>
                <template v-else-if="primary.icon.text !== '⚔'" #default>{{
                    primary.icon.text
                }}</template>
            </KenneyMobileButton>
        </div>
        <div v-if="prompt || selected" class="touch-context">
            <KenneyMobileButton
                v-if="prompt"
                v-bind="interact"
                :disabled="stunned"
                icon="hand"
                class="touch-interact"
                :label="prompt"
            />
            <UiButton
                v-if="prompt"
                v-bind="interact"
                :disabled="stunned"
                class="touch-label"
                size="small"
                :colors="darkPanelButtonColors"
            >
                <span>{{ prompt }}</span>
            </UiButton>
            <KenneyMobileButton
                v-if="selected"
                v-bind="cancel"
                :disabled="stunned"
                class="touch-cancel"
                :label="tGame('game.world.cancelTarget')"
                >×</KenneyMobileButton
            >
        </div>
    </div>
</template>
<style scoped src="./touchControls.css"></style>
