<script setup lang="ts">
defineSlots<{ default?: () => unknown }>()
</script>

<template>
    <div class="kenney-parchment"><slot /></div>
</template>

<style scoped>
.kenney-parchment {
    background-color: var(--ui-cartography-paper);
    background-image:
        radial-gradient(ellipse at 48% 45%, transparent 58%, var(--ui-cartography-edge)),
        url('./assets/parchmentBasic.png');
    background-size:
        100% 100%,
        512px;
}
</style>
