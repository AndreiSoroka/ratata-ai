<script setup lang="ts">
import { healthBarPercent, healthText, PlayerVitalsBar } from '@/entities/player-vitals'
import { tGame } from '@/shared/lib/i18n'
import { HudFrame, HudRow } from '@/shared/ui/common'
import { lightUiColors } from '@/shared/ui/theme'

import type { TargetStatusData } from '../model/targetStatus'

defineProps<{ target: TargetStatusData }>()
</script>

<template>
    <HudFrame
        role="region"
        :aria-label="tGame('game.world.targetVitals')"
        :data-target-key="target.key"
        :data-selection-source="target.source"
    >
        <div class="game-target-status__content">
            <header class="game-target-status__heading">
                <span
                    v-if="target.source === 'manual'"
                    class="game-target-status__manual"
                    role="img"
                    :aria-label="tGame('game.world.manualTarget')"
                />
                <h2 class="game-target-status__name" :title="target.name">{{ target.name }}</h2>
            </header>
            <div v-if="target.rescue" class="game-target-status__rescue">
                <strong v-if="target.rescue.seconds">
                    {{ tGame('game.world.rescueTime', { seconds: target.rescue.seconds }) }}
                </strong>
                <span v-if="target.rescue.hint">{{ target.rescue.hint }}</span>
            </div>
            <HudRow
                v-if="target.health && !target.rescue?.seconds"
                class="game-target-status__health"
            >
                <template #leading><span aria-hidden="true">HP</span></template>
                <PlayerVitalsBar
                    :value="healthBarPercent(target.health)"
                    :segments="
                        target.health.kind === 'percent' ? target.health.segments : undefined
                    "
                    :label="tGame('game.character.health')"
                    :color="lightUiColors.bar.health.color"
                    track-color="var(--ui-dark-bar-track)"
                    :height="13"
                    :value-text="healthText(target.health) || undefined"
                />
            </HudRow>
        </div>
    </HudFrame>
</template>

<style scoped>
.game-target-status__content {
    display: grid;
    gap: 4px;
    color: var(--ui-dark-panel-title);
    font-family: var(--ratata-font-family, sans-serif);
}

.game-target-status__heading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
}

.game-target-status__manual {
    flex: none;
    width: 5px;
    height: 5px;
    background: var(--character-hud-border, var(--ui-dark-panel-border));
    transform: rotate(45deg);
}

.game-target-status__name {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.game-target-status__rescue {
    display: grid;
    gap: 3px;
    text-align: center;
    font-size: 12px;
    line-height: 1.15;
    overflow-wrap: anywhere;
}

.game-target-status__health {
    --hud-row-leading-width: 16px;
    column-gap: 4px;
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
}

@container (max-width: 160px) {
    .game-target-status__name {
        font-size: 11px;
    }
}
</style>
