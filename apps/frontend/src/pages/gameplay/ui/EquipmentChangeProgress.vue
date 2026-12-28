<script setup lang="ts">
import type { CharacterSnapshot } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { itemName, tGame } from '@/shared/lib/i18n'
import { touchAction } from '@/shared/lib/input'
import { GameBar, UiButton } from '@/shared/ui/common'
import { darkPanelThemeStyle, useDarkPanelTheme } from '@/shared/ui/theme'

const props = defineProps<{
    change: NonNullable<CharacterSnapshot['equipmentChange']>
    serverTime?: number
}>()
const emit = defineEmits<{ cancel: [] }>()
const cancel = touchAction(() => emit('cancel'))
const theme = useDarkPanelTheme()
const actionLabels = {
    equip: 'game.character.equipmentEquipping',
    unequip: 'game.character.equipmentUnequipping',
    swap: 'game.character.equipmentSwapping',
} as const
const label = computed(() =>
    tGame(actionLabels[props.change.action], { item: itemName(props.change.itemId) })
)
const now = computed(() => props.serverTime ?? props.change.startedAt)
const seconds = computed(() =>
    Math.max(0, Math.ceil((props.change.completesAt - now.value) / 1000))
)
const percent = computed(() => {
    const duration = props.change.completesAt - props.change.startedAt
    const elapsed = now.value - props.change.startedAt
    return duration > 0 ? Math.round((elapsed / duration) * 100) : 0
})
</script>

<template>
    <div
        class="equipment-change-progress"
        data-game-input-owner
        :style="darkPanelThemeStyle(theme)"
    >
        <div class="equipment-change-progress__readout">
            <span>{{ label }}</span>
            <span class="equipment-change-progress__time"
                >{{ seconds }} {{ tGame('game.knowledge.s') }}</span
            >
            <GameBar
                :label="label"
                :value="percent"
                :height="7"
                color="var(--ui-themed-panel-accent, var(--game-ui-brass))"
                track-color="var(--ui-dark-bar-track)"
                :shadow="false"
            />
        </div>
        <UiButton
            size="small"
            :aria-label="tGame('game.character.cancelEquipmentChange')"
            v-bind="cancel"
        >
            {{ tGame('game.trade.cancel') }}
        </UiButton>
    </div>
</template>

<style scoped>
.equipment-change-progress {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: 8px;
    color: var(--ui-dark-panel-title);
    background: var(--ui-themed-panel-surface, var(--ui-dark-panel-surface));
    font: 14px/1.35 var(--game-ui-control-font);
}
.equipment-change-progress__readout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 8px;
    align-items: center;
}
.equipment-change-progress__readout .game-bar {
    grid-column: 1 / -1;
}
.equipment-change-progress__time {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
</style>
