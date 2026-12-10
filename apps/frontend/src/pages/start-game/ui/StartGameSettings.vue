<script setup lang="ts">
import { tGame } from '@/shared/lib/i18n'

defineProps<{ href: string }>()
</script>

<template>
    <a :href="href" class="start-game-settings" rel="noreferrer">{{
        tGame('game.worldSettings.advanced')
    }}</a>
</template>

<style scoped>
.start-game-settings {
    color: var(--ui-start-accent);
    font:
        0.875rem/1.5 system-ui,
        sans-serif;
}
.start-game-settings:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 4px;
}
</style>
