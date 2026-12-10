<script setup lang="ts">
import type { CartographyCommand, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, nextTick, watch } from 'vue'

import { focusWorldInput } from '@/game/ui/keyboardOwnership'

import type { RatataGame } from '../../../game/runtime/ratataGame'
import CartographyMinimap from './CartographyMinimap.vue'
import NestorCartography from './NestorCartography.vue'

const props = defineProps<{ snapshot: WorldSnapshot; blocked: boolean; game?: RatataGame }>()
const emit = defineEmits<{ open: []; command: [message: CartographyCommand] }>()
const view = computed(() => props.snapshot.cartography)
const nestorOpen = computed(() => Boolean(view.value?.nestor))
watch(nestorOpen, (open) => {
    if (open) props.game?.releaseUiControls()
    else void nextTick(() => focusWorldInput())
})
</script>

<template>
    <CartographyMinimap :blocked="blocked" :snapshot="snapshot" @open="emit('open')" />
    <NestorCartography
        v-if="view?.nestor"
        :view="view"
        :gold="snapshot.adventure?.gold ?? 0"
        :server-time="snapshot.serverTime"
        @command="emit('command', $event)"
    />
</template>
