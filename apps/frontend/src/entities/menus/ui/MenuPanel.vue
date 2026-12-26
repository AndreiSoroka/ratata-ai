<script setup lang="ts">
import './menuPanel.css'

import { computed, useId } from 'vue'

import { tGame } from '@/shared/lib/i18n'
import { UiButton } from '@/shared/ui/common'
import {
    FantasyBorder,
    FantasyDivider,
    isKenneyKeyboardIcon,
    KenneyInputPrompt,
} from '@/shared/ui/external'
import { lightUiColors } from '@/shared/ui/theme'

import type { MenuItem } from '../model/menu'
import type { MenuPanelHandle, MenuPanelProps } from './menuPanel'
import { useMenuHighlight } from './useMenuHighlight'
import { useMenuNavigation } from './useMenuNavigation'

const props = defineProps<MenuPanelProps>()
const heading = computed(() => props.title ?? tGame('game.menu.dialog'))
const hint = computed(() => props.description ?? tGame('game.world.liveWorldHint'))
const emit = defineEmits<{ action: [id: string] }>()
const instanceId = useId()
const highlight = useMenuHighlight(() => props.items)
const { root, highlighted } = highlight
const navigation = useMenuNavigation(root, () => props.items, highlight.takeControl)
defineExpose<MenuPanelHandle>(navigation)
function activate(item: MenuItem): void {
    if (!item.disabled) emit('action', item.id)
}
function hintId(index: number): string {
    return `${instanceId}-menu-hint-${index}`
}
function buttonLabel(item: MenuItem): string {
    return item.key ? `${item.label} · ${item.key}` : item.label
}
</script>

<template>
    <div
        ref="root"
        class="menu-panel"
        @keydown.capture="highlight.keyboard"
        @pointerdown.capture="highlight.pointerDown"
        @focusin="highlight.focus"
        @focusout="highlight.blur"
    >
        <FantasyBorder
            border="border-015"
            :color="lightUiColors.border.wood"
            class="menu-panel__outer"
        >
            <FantasyBorder
                border="border-014"
                :color="lightUiColors.border.wood"
                class="menu-panel__inner"
            >
                <div class="menu-panel__scroll">
                    <header class="menu-panel__header">
                        <h2>{{ heading }}</h2>
                        <p v-if="hint">{{ hint }}</p>
                    </header>
                    <nav
                        class="menu-panel__actions"
                        :aria-label="heading"
                        @pointerenter="highlight.pointerEnter"
                        @pointermove="highlight.pointerMove"
                        @pointerleave="highlight.pointerLeave"
                        @pointercancel="highlight.reset"
                    >
                        <div v-for="(item, index) in items" :key="item.id" class="menu-panel__item">
                            <FantasyDivider
                                v-if="item.dividerBefore"
                                divider="divider-000"
                                ends="both"
                                :fade="false"
                                :color="lightUiColors.border.wood"
                                class="menu-panel__divider"
                            />
                            <UiButton
                                appearance="ghost"
                                border="border-026"
                                :focus-ring="false"
                                :variant="item.variant"
                                :disabled="item.disabled"
                                :highlighted="highlighted === item.id"
                                :aria-label="
                                    item.ariaLabel ?? (item.key ? buttonLabel(item) : undefined)
                                "
                                :aria-keyshortcuts="item.key === 'Esc' ? 'Escape' : item.key"
                                :aria-pressed="item.pressed"
                                :aria-describedby="item.hint ? hintId(index) : undefined"
                                :data-dialog-action="item.id"
                                :data-menu-item="item.id"
                                :data-menu-highlighted="highlighted === item.id"
                                @pointerenter="highlight.enterButton($event, item)"
                                @click="activate(item)"
                            >
                                <span
                                    v-if="item.key && isKenneyKeyboardIcon(item.key)"
                                    class="menu-panel__label"
                                >
                                    {{ item.label }}
                                    <KenneyInputPrompt :icon="item.key" :size="24" label="" />
                                </span>
                                <template v-else>{{ buttonLabel(item) }}</template>
                            </UiButton>
                            <p v-if="item.hint" :id="hintId(index)" class="menu-panel__hint">
                                {{ item.hint }}
                            </p>
                        </div>
                    </nav>
                </div>
            </FantasyBorder>
        </FantasyBorder>
    </div>
</template>
