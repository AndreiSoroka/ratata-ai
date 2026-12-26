<script setup lang="ts">
import './kenneyInputPrompt.css'

import { computed } from 'vue'

import {
    ATLAS_COLUMNS,
    ATLAS_ROWS,
    isKenneyKeyboardIcon,
    type KenneyInputPromptProps,
    resolveInputIcon,
} from './inputIcons'

const props = withDefaults(defineProps<KenneyInputPromptProps>(), { size: 16, variant: 'light' })
const name = computed(() => props.label ?? (isKenneyKeyboardIcon(props.icon) ? props.icon : ''))
const sprite = computed(() => {
    const region = resolveInputIcon(props.icon, props.variant)
    if (!region) return null
    const size = Number.isFinite(props.size) && props.size > 0 ? props.size : 16
    const x = region.tile % ATLAS_COLUMNS
    const y = Math.floor(region.tile / ATLAS_COLUMNS)
    return {
        width: `${region.width * size}px`,
        height: `${region.height * size}px`,
        backgroundSize: `${ATLAS_COLUMNS * size}px ${ATLAS_ROWS * size}px`,
        backgroundPosition: `${-x * size}px ${-y * size}px`,
    }
})
</script>

<template>
    <span
        v-if="sprite"
        class="kenney-input-prompt"
        :data-input-icon="icon"
        :style="sprite"
        :role="name ? 'img' : undefined"
        :aria-label="name || undefined"
        :aria-hidden="name ? undefined : 'true'"
    />
</template>
