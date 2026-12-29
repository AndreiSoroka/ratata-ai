<script setup lang="ts">
import type { WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, ref } from 'vue'

import { locationName, tGame, tLocalized } from '@/shared/lib/i18n'
import { UiButton, UiFrame } from '@/shared/ui/common'

import {
    areaForLocation,
    floorForLocation,
    mapForLocation,
    positionForMap,
} from '../model/cartographyView'
import CartographyDrawing from './CartographyDrawing.vue'

const props = defineProps<{ snapshot: WorldSnapshot; blocked?: boolean }>()
const emit = defineEmits<{ open: [] }>()
const collapsed = ref(false)
const location = computed(() => props.snapshot.location)
const view = computed(() => props.snapshot.cartography)
const map = computed(() => mapForLocation(view.value, location.value?.id))
const area = computed(() => areaForLocation(map.value, location.value?.id))
const floor = computed(() => floorForLocation(map.value, location.value?.id))
const position = computed(() => positionForMap(view.value, location.value?.id))
const name = computed(() =>
    location.value
        ? tLocalized(
              location.value.nameMessage,
              locationName(location.value.id, location.value.name)
          )
        : undefined
)
</script>

<template>
    <aside
        v-if="map && (area || floor)"
        v-show="!blocked"
        class="cartography-minimap game-frame-host"
        :aria-label="tGame('game.cartography.minimap')"
    >
        <UiFrame variant="window" />
        <UiButton
            v-if="!collapsed"
            appearance="panel"
            panel="panel-001"
            class="minimap-open"
            size="small"
            data-world-hud-button
            :aria-label="tGame('game.cartography.openMap')"
            @click="emit('open')"
        >
            <CartographyDrawing
                miniature
                :sheet="map"
                :area="area"
                :floor="floor"
                :stairs="map.stairs"
                :position="position"
            />
            <span>{{ name }}</span>
        </UiButton>
        <UiButton
            class="minimap-collapse"
            size="small"
            data-world-hud-button
            :aria-label="
                tGame(collapsed ? 'game.cartography.showMinimap' : 'game.cartography.hideMinimap')
            "
            :aria-expanded="!collapsed"
            @click="collapsed = !collapsed"
        >
            {{ collapsed ? '▤' : '−' }}
        </UiButton>
    </aside>
</template>

<style scoped>
.cartography-minimap {
    position: absolute;
    z-index: 4;
    right: 14px;
    bottom: calc(var(--game-hotbar-bottom) + 60px);
    display: grid;
    justify-items: end;
    background: var(--ui-dark-panel-surface);
}
.minimap-open {
    display: grid;
    width: clamp(96px, 13vw, 154px);
    padding: 4px;
    gap: 2px;
}
.minimap-open > span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.minimap-collapse {
    position: absolute;
    top: 3px;
    right: 3px;
    padding: 1px 5px;
    min-width: 22px;
    min-height: 22px;
}
.cartography-minimap:has(.minimap-collapse:only-of-type) .minimap-collapse {
    position: relative;
    top: auto;
    right: auto;
}
@media (max-width: 740px) {
    .cartography-minimap {
        right: 8px;
        bottom: calc(var(--game-hotbar-bottom) + 79px);
    }
}
@media (pointer: coarse) {
    .cartography-minimap {
        bottom: auto;
        top: var(--game-hud-top);
        right: auto;
        left: calc(max(12px, env(safe-area-inset-left, 0px)) + 54px);
    }
    .game-screen:has(.gameplay-party-panel) .minimap-open {
        width: 76px;
        max-height: 48px;
        overflow: hidden;
    }
    .game-screen:has(.gameplay-party-panel) .minimap-open > span {
        display: none;
    }
    .minimap-collapse {
        min-width: 32px;
        min-height: 32px;
    }
}
@media (pointer: coarse) and (max-width: 350px) {
    .minimap-open {
        width: 84px;
    }
}
</style>
