<script setup lang="ts">
import './socialWindows.css'

import { nextTick, onMounted, ref, watch } from 'vue'

import { isConfirmationKey } from '@/game/ui/keyboardOwnership'
import {
    focusableControls,
    isUiAvailable,
    reservedShortcut,
    trapPanelTab,
} from '@/shared/lib/input'
import { DarkWindowFrame } from '@/shared/ui/common'

import { useEscapeOwner } from '../model/uiEscapeOwners'
import {
    activateFocusedButton,
    navigateDialogueActions,
    navigatePanelFocus,
} from '../model/uiKeyboard'

const props = defineProps<{
    title: string
    describedBy?: string | undefined
    modal?: boolean
    layout?: 'exchange' | 'quest' | 'shop'
    suspended?: boolean | undefined
}>()
const emit = defineEmits<{ close: [] }>()
defineSlots<{ default?: () => unknown; below?: () => unknown }>()
const panel = ref<HTMLElement>()
let suspendedFocus: HTMLElement | undefined
useEscapeOwner({
    active: () => !props.suspended,
    escape: () => emit('close'),
    element: panel,
    priority: props.modal ? 130 : 110,
})
function repeatConfirmation(event: KeyboardEvent): boolean {
    return (
        event.repeat &&
        isConfirmationKey(event) &&
        event.target instanceof HTMLElement &&
        event.target.closest('button') !== null
    )
}
function key(event: KeyboardEvent): void {
    if (reservedShortcut(event)) return
    if (props.layout === 'shop' && navigateDialogueActions(event, panel.value)) return
    if (activateFocusedButton(event, panel.value) || navigatePanelFocus(event, panel.value)) return
    if (repeatConfirmation(event)) {
        event.preventDefault()
        return
    }
    trapPanelTab(event, panel.value)
}
function focusFirstAvailableAction(): void {
    if (props.suspended) return
    const firstAction =
        props.layout === 'shop'
            ? focusableControls(panel.value, '[data-dialogue-action]')[0]
            : undefined
    ;(firstAction ?? panel.value)?.focus()
}
async function focusInitialAction(): Promise<void> {
    await nextTick()
    focusFirstAvailableAction()
}
watch(
    () => props.describedBy,
    async (descriptionId) => {
        const owner = panel.value
        const previous = document.activeElement
        if (!descriptionId || !previous || !owner?.contains(previous)) return

        await nextTick()
        const current = document.activeElement
        if (
            panel.value === owner &&
            !previous.isConnected &&
            (current === document.body || current === owner)
        ) {
            focusFirstAvailableAction()
        }
    }
)
onMounted(focusInitialAction)
watch(
    () => props.suspended,
    (suspended) => {
        const focused = document.activeElement
        if (suspended) {
            if (focused instanceof HTMLElement && panel.value?.contains(focused)) {
                suspendedFocus = focused
            }
            return
        }
        const restore = suspendedFocus
        suspendedFocus = undefined
        void nextTick(() => {
            if (props.suspended) return
            if (restore && isUiAvailable(restore)) restore.focus()
            else void focusInitialAction()
        })
    }
)
defineExpose({ focusInitialAction })
</script>
<template>
    <div
        v-show="!suspended"
        class="social-surface"
        :class="{
            'social-surface--modal': modal,
            'social-surface--exchange': layout === 'exchange',
            'social-surface--quest': layout === 'quest',
            'social-surface--shop': layout === 'shop',
        }"
        @pointerdown.self="modal && $event.preventDefault()"
    >
        <section
            ref="panel"
            class="social-window-stack"
            :class="{
                'social-window-stack--exchange': layout === 'exchange',
                'social-window-stack--shop': layout === 'shop',
                'quest-window': layout === 'quest',
            }"
            role="dialog"
            :aria-modal="modal || undefined"
            :aria-label="title"
            :aria-describedby="describedBy"
            tabindex="-1"
            @keydown.stop="key"
            @keyup.stop
        >
            <slot v-if="layout" />
            <DarkWindowFrame v-else :title="title" @close="emit('close')">
                <slot />
            </DarkWindowFrame>
            <slot name="below" />
        </section>
    </div>
</template>
