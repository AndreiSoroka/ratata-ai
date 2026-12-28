<script setup lang="ts">
import '../mobileControl.css'

import { computed } from 'vue'

import type { KenneyMobileStickProps } from './kenneyMobileStickProps'

const props = withDefaults(defineProps<KenneyMobileStickProps>(), { x: 0, y: 0 })
const offset = computed(() => {
    // The nub is half the pad's diameter, so it travels up to half its own width.
    const scale = 50 / Math.max(1, Math.hypot(props.x, props.y))
    return `translate(${props.x * scale}%, ${props.y * scale}%)`
})
</script>

<template>
    <div class="kenney-mobile-stick" :data-active="active">
        <span class="kenney-mobile-stick__nub" :style="{ transform: offset }" aria-hidden="true" />
    </div>
</template>

<style>
:where(.kenney-mobile-stick) {
    width: 128px;
}

.kenney-mobile-stick::before {
    mask: url('./assets/joystick_circle_pad_c.png') center / contain no-repeat;
}

.kenney-mobile-stick__nub {
    position: absolute;
    inset: 25%;
    border-radius: 50%;
    background: color-mix(in srgb, currentColor 50%, var(--game-ui-surface));
    box-shadow: var(--ui-speech-shadow);
    pointer-events: none;
}

.kenney-mobile-stick__nub::before {
    content: '';
    position: absolute;
    inset: 0;
    background: currentColor;
    mask: url('./assets/joystick_circle_nub_a.png') center / contain no-repeat;
}
</style>
