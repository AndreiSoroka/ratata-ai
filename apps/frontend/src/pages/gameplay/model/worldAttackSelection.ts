import type { CharacterSnapshot, GameEventPayload, WorldSnapshot } from '@my-game-ratata/contracts'
import type { ComputedRef } from 'vue'

import type { RatataGame } from '../../../game/runtime/ratataGame'
import {
    aimedAttackInReach,
    attackableTarget,
    basicRangedAbility,
    relation,
} from '../../../game/ui/combatTargeting'
import {
    selectableWorldTargets,
    type WorldSelectionTarget,
    type WorldTargetVisibility,
} from '../../../game/ui/worldTargetSelection'
import type { TargetStatusData } from './targetStatus'

interface AttackSelectionProps {
    game?: Pick<RatataGame, 'isInteractionVisible'>
    snapshot: WorldSnapshot
    player: CharacterSnapshot
    characters: CharacterSnapshot[]
}
interface AttackSelectionState {
    visible: WorldTargetVisibility
    tileSize: () => number
    focusedTarget: ComputedRef<WorldSelectionTarget | undefined>
    target: ComputedRef<CharacterSnapshot | undefined>
    selectedTarget: ComputedRef<WorldSelectionTarget | undefined>
    selectionSource: ComputedRef<TargetStatusData['source'] | undefined>
    canSelect: (key: string | undefined) => boolean
    setSelection: (key: string | undefined, source: TargetStatusData['source']) => void
}

export function createWorldAttackSelection(
    props: AttackSelectionProps,
    state: AttackSelectionState,
    effects: {
        keepAttackSelection: (key: string | undefined) => void
        retargetAttack: (targetId: string, previousManual: boolean) => boolean
    }
) {
    function acquireAttackTarget(): string | undefined {
        const focused = state.focusedTarget.value
        if (!focused)
            return acquireNearestTarget((props.player.basicAttackKind ?? 'melee') === 'melee')
        if (!canAimAtFocus(props, state, focused)) return undefined
        if (state.selectionSource.value === 'manual') return focused.id
        if (!basicAttackInReach(props, state, focused)) return undefined
        return state.selectionSource.value === 'attack'
            ? (acquireNearestTarget(false) ?? focused.id)
            : focused.id
    }
    function acquireNearestTarget(training: boolean): string | undefined {
        const nearest = nearestTarget(props, state, training)
        if (!nearest || !state.canSelect(nearest.key)) return undefined
        // The attack command replaces control. Selection must not cancel the old command first.
        if (nearest.key !== state.selectedTarget.value?.key)
            state.setSelection(nearest.key, 'attack')
        return nearest.id
    }
    function visibleHostile(
        target: WorldSelectionTarget | undefined
    ): target is WorldSelectionTarget {
        return (
            target?.kind === 'character' &&
            target.relationship === 'hostile' &&
            state.canSelect(target.key) &&
            attackVisible(props, state, target)
        )
    }
    function retargetManualAttack(target: WorldSelectionTarget | undefined): boolean {
        if (
            !visibleHostile(target) ||
            !effects.retargetAttack(target.id, state.selectionSource.value === 'manual')
        )
            return false
        effects.keepAttackSelection(target.key)
        return true
    }
    function restoreAttackSelection(key: string | undefined, manual = false): void {
        const previous = state.focusedTarget.value?.key
        state.setSelection(state.canSelect(key) ? key : undefined, manual ? 'manual' : 'attack')
        const target = state.focusedTarget.value
        if (target?.key !== previous)
            effects.keepAttackSelection(
                target?.kind === 'character' || target?.kind === 'grave' ? target.key : undefined
            )
    }
    return {
        acquireAttackTarget,
        retargetManualAttack,
        restoreAttackSelection,
    }
}

function canAimAtFocus(
    props: AttackSelectionProps,
    state: AttackSelectionState,
    focus: WorldSelectionTarget
): boolean {
    const actor = state.target.value
    return (
        focus.kind === 'character' &&
        actor?.alive === true &&
        !actor.life?.retired &&
        attackableTarget(actor, props.player) &&
        state.canSelect(focus.key) &&
        attackVisible(props, state, focus)
    )
}

function nearestTarget(
    props: AttackSelectionProps,
    state: AttackSelectionState,
    training: boolean
) {
    const characters = props.characters.filter(
        (actor) =>
            actor.alive &&
            !actor.life?.retired &&
            (actor.trainingTarget ? training : relation(actor, props.player) === 'hostile')
    )
    const targets = selectableWorldTargets(props.snapshot, props.player, {
        characters,
        tileSize: state.tileSize(),
        isVisible: (candidate) =>
            candidate.kind === 'character' &&
            attackVisible(props, state, candidate) &&
            basicAttackInReach(props, state, candidate),
    })
    if (!training) return targets[0]
    const hostileIds = new Set(
        characters.filter((actor) => !actor.trainingTarget).map(({ id }) => id)
    )
    return targets.find((target) => hostileIds.has(target.id)) ?? targets[0]
}

function basicAttackInReach(
    { player }: AttackSelectionProps,
    state: AttackSelectionState,
    target: WorldSelectionTarget
): boolean {
    const aim = basicRangedAbility(player.basicAttackKind)
    return aim === undefined || aimedAttackInReach(player, target.position, aim, state.tileSize())
}

function attackVisible(
    props: AttackSelectionProps,
    state: AttackSelectionState,
    target: WorldSelectionTarget
): boolean {
    return (
        state.visible(target) &&
        props.game?.isInteractionVisible?.(target.position, undefined, Infinity) === true
    )
}

export function rejectedAttackTargetKey(
    event: GameEventPayload,
    actorId: string
): string | undefined {
    if (
        event.kind !== 'notice' ||
        event.actorId !== actorId ||
        event.textMessage?.key !== 'authored.combat.actionTargetUnavailable' ||
        event.textMessage.params?.['requestedAbilityId'] !== undefined
    )
        return undefined
    const { requestedTargetId, requestedGraveId } = event.textMessage.params ?? {}
    if (typeof requestedTargetId === 'string') return `character:${requestedTargetId}`
    return typeof requestedGraveId === 'string' ? `grave:${requestedGraveId}` : undefined
}
