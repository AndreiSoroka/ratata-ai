<script setup lang="ts">
import { computed } from 'vue'

import { tGame } from '@/shared/lib/i18n'
import { UiButton, UiFrame, UiKeyHint } from '@/shared/ui/common'

const props = defineProps<{
    anchor: { x: number; y: number; width: number; height: number }
    available: boolean
    approaching: boolean
    status: string
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const style = computed(() => {
    const { x, y, width, height } = props.anchor
    // Percentages in translate measure the hint itself, including wrapped shortcuts.
    const offset = (point: number, extent: number) =>
        `clamp(0px, ${point + 10}px, calc(${extent - 16}px - 100%))`
    return {
        translate: `${offset(x, width)} ${offset(y, height)}`,
        maxHeight: `${height - 16}px`,
    }
})
</script>
<template>
    <section
        class="planting-hint game-frame-host"
        :class="{ available }"
        :style="style"
        role="region"
        :aria-label="tGame('game.world.treePlanting')"
        data-world-pointer-owner
    >
        <UiFrame variant="panel" />
        <strong>{{
            approaching ? tGame('game.world.treePlanting') : tGame('game.world.choosePlot')
        }}</strong>
        <p role="status">
            <UiKeyHint v-if="approaching" :text="status" :keys="['WASD', 'Esc']" :size="16" />
            <template v-else>{{ status }}</template>
        </p>
        <div>
            <UiButton
                size="small"
                v-if="!approaching"
                :data-available="available"
                @click="emit('confirm')"
            >
                <UiKeyHint
                    :text="tGame('game.world.plantFEnter')"
                    :keys="['F', 'Enter']"
                    :size="18"
                />
            </UiButton>
            <UiButton size="small" @click="emit('cancel')">
                <UiKeyHint :text="tGame('game.world.cancelEsc')" :keys="['Esc']" :size="18" />
            </UiButton>
        </div>
        <small v-if="!approaching">
            <UiKeyHint
                :text="tGame('game.world.arrowKeysTapChooseTap')"
                :keys="['Arrows']"
                :size="16"
            />
        </small>
    </section>
</template>
<style scoped>
.planting-hint {
    position: absolute;
    inset: 8px auto auto 8px;
    overflow: auto;
    z-index: 20;
    padding: 8px 10px;
    width: min(264px, calc(100% - 16px));
    box-sizing: border-box;
    border: 1px solid transparent;
    color: var(--ui-dark-panel-text);
    font: 11px/1.4 system-ui;
    pointer-events: auto;
}
.planting-hint.available {
    border-color: var(--ui-dark-panel-positive);
}
p {
    margin: 3px 0 6px;
}
small {
    display: block;
    margin-top: 5px;
    opacity: 0.8;
}
div {
    display: flex;
    gap: 6px;
}
div > .ui-button {
    min-width: 0;
    padding-inline: 8px;
}
</style>
