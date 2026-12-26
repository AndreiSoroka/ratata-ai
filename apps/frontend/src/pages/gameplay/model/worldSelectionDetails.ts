import type { CharacterSnapshot, WorldCombatTarget, WorldSnapshot } from '@my-game-ratata/contracts'
import { computed, type ComputedRef } from 'vue'

import { tGame } from '@/shared/lib/i18n'

import type { RatataGame } from '../../../game/runtime/ratataGame'
import { rescueSeconds, revivalChoice } from '../../../game/ui/revival'
import type { WorldSelectionTarget } from '../../../game/ui/worldTargetSelection'
import type { TargetStatusData } from './targetStatus'

interface SelectionDetailsProps {
    game?: RatataGame
    player: CharacterSnapshot
    snapshot: WorldSnapshot
    characters: CharacterSnapshot[]
}

export function worldSelectionDetails(
    props: SelectionDetailsProps,
    selected: ComputedRef<WorldSelectionTarget | undefined>,
    focused: ComputedRef<WorldSelectionTarget | undefined>,
    source: ComputedRef<TargetStatusData['source'] | undefined>
) {
    const selectedId = computed(() =>
        selected.value?.kind === 'character' ? selected.value.id : undefined
    )
    const selectedGraveId = computed(() =>
        selected.value?.kind === 'grave' ? selected.value.id : undefined
    )
    const prayerFocusId = computed(() => (source.value === 'manual' ? selectedId.value : undefined))
    const prayerFocusGrave = computed<WorldCombatTarget | undefined>(() => {
        const id = selectedGraveId.value
        return id !== undefined && source.value === 'manual' ? { kind: 'grave', id } : undefined
    })
    const grave = computed(() => {
        const focus = focused.value
        return focus?.kind === 'grave'
            ? props.snapshot.graves?.find((entry) => entry.id === focus.id)
            : undefined
    })
    const target = computed(() => {
        const focus = focused.value
        if (focus?.kind !== 'character') return undefined
        if (focus.relationship === 'self') return props.player
        const actor = props.characters.find((actor) => actor.id === focus.id)
        // A nearby interaction prompt should never aim the hotbar at passing prey.
        if (actor?.archetype === 'hare' && source.value !== 'manual') return undefined
        return actor
    })
    const targetStatus = computed<TargetStatusData | undefined>(() => {
        const choice = selected.value
        const selectionSource = source.value
        if (!choice || !selectionSource || !props.player.alive) return undefined
        const health = target.value?.health ?? grave.value?.health
        const rescue = rescueStatus(props, choice, target.value)
        return {
            key: choice.key,
            name: choice.name,
            source: selectionSource,
            ...(health && { health }),
            ...(rescue && { rescue }),
        }
    })
    return {
        selectedId,
        selectedGraveId,
        prayerFocusId,
        prayerFocusGrave,
        grave,
        target,
        targetStatus,
    }
}

function rescueStatus(
    props: SelectionDetailsProps,
    choice: WorldSelectionTarget,
    target: CharacterSnapshot | undefined
): TargetStatusData['rescue'] {
    if (target && !target.alive) {
        const { action, radius } = revivalChoice(props.player, target)
        const blocked =
            !action.hint &&
            props.game?.isInteractionVisible?.(target.position, undefined, radius) === false
        return {
            seconds: rescueSeconds(target),
            hint: blocked ? tGame('game.world.revivalBlocked') : action.hint,
        }
    }
    if (isFinalBody(choice, props.snapshot)) return { hint: tGame('game.world.revivalEnded') }
}

function isFinalBody(choice: WorldSelectionTarget, snapshot: WorldSnapshot): boolean {
    if (choice.kind !== 'chest' && choice.kind !== 'grave') return false
    const body = snapshot.chests.find(
        (chest) =>
            chest.kind === 'corpse' &&
            chest.corpse &&
            (choice.kind === 'chest'
                ? chest.id === choice.id
                : chest.position.x === choice.position.x && chest.position.y === choice.position.y)
    )
    return (
        body !== undefined &&
        !snapshot.characters.some(
            (actor) => actor.id === body.corpse?.characterId && (actor.life?.reviveMsLeft ?? 0) > 0
        )
    )
}
