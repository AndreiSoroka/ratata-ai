<script setup lang="ts">
import '../mobileControl.css'

import { type KenneyMobileButtonProps, mobileButtonIcons } from './mobileButtonIcons'

withDefaults(defineProps<KenneyMobileButtonProps>(), { icon: 'sword' })
defineSlots<{ default?: () => unknown }>()
</script>

<template>
    <button type="button" class="kenney-mobile-button" :aria-label="label" :data-active="active">
        <span class="kenney-mobile-button__content" aria-hidden="true">
            <slot>
                <span
                    class="kenney-mobile-button__icon"
                    :style="{ maskImage: `url('${mobileButtonIcons[icon]}')` }"
                />
            </slot>
        </span>
    </button>
</template>

<style>
:where(.kenney-mobile-button) {
    width: 64px;
    padding: 0;
    border: 0;
    appearance: none;
    cursor: pointer;
    font: inherit;
}

.kenney-mobile-button::before {
    mask: url('./assets/button_circle.png') center / contain no-repeat;
}

.kenney-mobile-button__content {
    position: absolute;
    inset: 25%;
    display: grid;
    place-items: center;
    pointer-events: none;
}

.kenney-mobile-button__icon {
    width: 100%;
    height: 100%;
    background: currentColor;
    mask-size: contain;
    mask-repeat: no-repeat;
    mask-position: center;
}

.kenney-mobile-button:enabled:is(:active, [data-active='true']) .kenney-mobile-button__content {
    transform: scale(0.86);
}

.kenney-mobile-button:focus-visible {
    outline: 2px solid var(--kenney-mobile-accent, var(--game-ui-focus));
    outline-offset: 2px;
}

.kenney-mobile-button:disabled {
    cursor: default;
    opacity: 0.45;
}
</style>
