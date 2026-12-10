<script setup lang="ts">
import './automationControls.css'

import {
    type AutomationCommand,
    type AutomationSnapshot,
    type CharacterSnapshot,
    scenarioAbilityIds,
    type ScenarioRunSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { computed, onBeforeUnmount, onMounted } from 'vue'

import { ScenarioRunStatus } from '@/entities/scenarios'
import type { RatataGame } from '@/game/runtime/ratataGame'
import { gameKeyBlocked } from '@/game/ui/keyboardOwnership'
import { tGame } from '@/shared/lib/i18n'
import { UiFrame } from '@/shared/ui/common'

import { scenarioVisibleTargets } from '../model/scenarioTargets'
import { useAutomationWindow } from '../model/useAutomationWindow'
import MarkerPanel from './MarkerPanel.vue'
import ScenarioPanel from './ScenarioPanel.vue'

const props = defineProps<{
    snapshot: WorldSnapshot
    player: CharacterSnapshot
    characters: CharacterSnapshot[]
    game?: RatataGame
    connected: boolean
    blocked: boolean
}>()
const emit = defineEmits<{ command: [command: AutomationCommand]; open: [] }>()
const { activeWindow, editor, open, close, requestClose } = useAutomationWindow(
    () => props.player.id,
    () => {
        emit('open')
        props.game?.releaseUiControls()
    }
)
const empty: AutomationSnapshot = { markers: [], scenarios: [], run: null, helpers: [] }
const automation = computed(() => props.snapshot.automation ?? empty)
const available = computed(() => props.connected && props.player.alive)
const targets = computed(() =>
    scenarioVisibleTargets(
        props.snapshot,
        props.player,
        props.characters,
        (position, bounds) => props.game?.isInteractionVisible(position, bounds, 240) ?? false
    )
)
const plots = computed(() =>
    (props.snapshot.adventure?.farmPlots ?? []).filter((plot) =>
        targets.value.some(
            (target) =>
                target.kind === 'grain' &&
                target.id === plot.id &&
                target.locationId === plot.locationId
        )
    )
)
const abilities = computed(() =>
    scenarioAbilityIds.filter((id) => props.player.abilities?.known.includes(id))
)
const activeRuns = computed(() => {
    const runs = [automation.value.run, ...automation.value.helpers.map((entry) => entry.run)]
    return runs.filter((run): run is ScenarioRunSnapshot =>
        Boolean(
            run && run.ownerId === props.player.id && ['running', 'paused'].includes(run.status)
        )
    )
})
function create(name?: string): void {
    if (!available.value || automation.value.markers.length >= 64) return
    emit('command', { type: 'marker_create', ...(name ? { name } : {}) })
}
function key(event: KeyboardEvent): void {
    if (event.code !== 'KeyN' || props.blocked || activeWindow.value || gameKeyBlocked(event))
        return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) create()
}
function control(
    run: ScenarioRunSnapshot,
    type: 'scenario_pause' | 'scenario_resume' | 'scenario_stop'
): void {
    emit('command', { type, ...(run.actorId === props.player.id ? {} : { targetId: run.actorId }) })
}
function actorName(actorId: string): string {
    return actorId === props.player.id
        ? tGame('game.automation.myCharacter')
        : (automation.value.helpers.find((entry) => entry.actorId === actorId)?.name ??
              tGame('game.automation.companion'))
}
onMounted(() => window.addEventListener('keydown', key, true))
onBeforeUnmount(() => window.removeEventListener('keydown', key, true))
defineExpose({ open, requestClose, hasOpenWindow: computed(() => activeWindow.value !== null) })
</script>

<template>
    <div
        v-if="activeRuns.length && !activeWindow"
        class="automation-mini automation-form rpg-panel game-frame-host"
    >
        <UiFrame variant="panel" />
        <ScenarioRunStatus
            v-for="run in activeRuns"
            :key="run.actorId"
            :run="run"
            :actor-name="actorName(run.actorId)"
            :server-time="snapshot.serverTime"
            compact
            :can-control="connected"
            @pause="control(run, 'scenario_pause')"
            @resume="control(run, 'scenario_resume')"
            @stop="control(run, 'scenario_stop')"
        />
    </div>
    <MarkerPanel
        v-if="activeWindow === 'markers'"
        :markers="automation.markers"
        :available="available"
        @close="close"
        @create="create"
        @rename="(markerId, name) => emit('command', { type: 'marker_rename', markerId, name })"
        @delete="(markerId) => emit('command', { type: 'marker_delete', markerId })"
    />
    <ScenarioPanel
        v-else-if="activeWindow === 'scenarios'"
        ref="editor"
        :automation="automation"
        :player-id="player.id"
        :available="available"
        :targets="targets"
        :plots="plots"
        :abilities="abilities"
        :server-time="snapshot.serverTime"
        @close="close"
        @command="emit('command', $event)"
    />
</template>

<style scoped>
.automation-mini {
    position: absolute;
    z-index: 6;
    left: 16px;
    top: 250px;
    width: min(290px, calc(100% - 32px));
    max-height: 180px;
    overflow: auto;
    padding: 10px;
    font-size: 11px;
    box-sizing: border-box;
}
.automation-mini :deep(button) {
    min-height: 30px;
    padding: 4px 8px;
    font-size: 11px;
}
@media (max-width: 600px) {
    .automation-mini {
        left: 8px;
        top: 250px;
        max-height: 145px;
        width: min(240px, calc(100% - 16px));
    }
}
</style>
