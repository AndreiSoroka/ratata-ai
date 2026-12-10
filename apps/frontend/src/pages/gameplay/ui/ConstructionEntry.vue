<script setup lang="ts">
import {
    type CharacterSnapshot,
    WORLD_OBJECT_INTERACTION_RANGE,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { tGame } from '@/shared/lib/i18n'
import { UiButton } from '@/shared/ui/common'

const props = defineProps<{ player: CharacterSnapshot; snapshot: WorldSnapshot }>()
const emit = defineEmits<{ open: [plotId?: string] }>()
const progress = computed(() => props.snapshot.construction)
const nearby = computed(() =>
    (props.snapshot.plots ?? []).filter(
        ({ marker }) =>
            Math.hypot(marker.x - props.player.position.x, marker.y - props.player.position.y) <=
            WORLD_OBJECT_INTERACTION_RANGE
    )
)
</script>
<template>
    <section v-if="progress" class="construction-entry">
        <div>
            <UiButton variant="primary" :disabled="!player.alive" @click="emit('open')">{{
                tGame('game.construction.plans')
            }}</UiButton>
            <UiButton
                v-for="plot in nearby"
                :key="plot.id"
                :disabled="!player.alive"
                @click="emit('open', plot.id)"
                >{{ tGame('game.construction.manage') }} · {{ plot.blueprint.name }}</UiButton
            >
        </div>
        <small
            >{{ tGame('game.construction.planner') }} ·
            {{
                tGame('game.construction.progress', {
                    level: progress.plannerLevel,
                    practice: progress.planning,
                })
            }}</small
        >
        <small
            >{{ tGame('game.construction.builder') }} ·
            {{
                tGame('game.construction.progress', {
                    level: progress.builderLevel,
                    practice: progress.building,
                })
            }}</small
        >
    </section>
</template>
<style scoped>
.construction-entry {
    display: grid;
    gap: 4px;
    margin-bottom: 14px;
}
.construction-entry div {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}
</style>
