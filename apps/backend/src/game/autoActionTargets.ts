import {
    type AttackAbilityId,
    type CharacterAutoAction,
    type CharacterControlSnapshot,
    isAttackAbility,
    isBladeAttackAbility,
    type PrayerActionId,
    profileForPrayer,
} from '@my-game-ratata/contracts'

type PinnedAutoAction = Exclude<
    CharacterAutoAction,
    { kind: 'gather' | 'plant_tree' } | { targeting: unknown }
>

import type { AbilityContext } from './abilityContext'
import { ashTargetCastInProgress, knowsAbility } from './abilityState'
import { attackEquipmentReady, basicEquipmentReady } from './attackEquipment'
import {
    autoWorldTarget,
    reachedAutoWorldTarget,
} from './autoActionWorldTargets'
import { bladeTargetInReach } from './bladeTechniques'
import type { GameCharacter } from './character'
import { canObserveRoomCharacter } from './characterSight'
import { availableToAttack, isTargetInAttackRange } from './combat'
import { sniperAttackGeometry } from './combatArchery'
import { isInAttackGeometry, reachedAbilityLane } from './combatGeometry'
import {
    attackAbilityMovementBlocked,
    manualMovementPreemptsAttack,
} from './combatMovement'
import { canUseCombat } from './combatPermission'
import { canAttackCharacter, hasAttackRelationship } from './combatTargets'
import { companionProfiles } from './companionProfiles'
import { effectiveAbility } from './effectiveParameters'
import { canTargetByFaction } from './factions'
import { magicAttackWindingUp } from './magicState'
import { distance } from './math'
import { prayerResourceMissing, validPrayerIntent } from './prayerContext'
import { prayerParameters } from './prayerParameters'
import { visibilityRadius } from './queries'
import { canUseResurrection, hasEquippedSword } from './skillProgression'
export function legalPrayerTarget(
    actor: GameCharacter,
    action: Extract<PinnedAutoAction, { kind: 'prayer' }>,
    target: GameCharacter,
    context: AbilityContext
): boolean {
    const abilityId = action.abilityId ?? 'pray'
    if (action.intent.mode === 'purify_grave') {
        return false
    }
    if (action.intent.mode === 'ward') {
        return target.alive && target.creatureType === 'undead'
    }
    if (action.intent.mode === 'harm') {
        return (
            target.alive &&
            (abilityId === 'pray_grave'
                ? hasAttackRelationship(actor, target, context.now)
                : profileForPrayer(abilityId).harmTypes.includes(
                      target.creatureType
                  )) &&
            prayerParameters(
                actor,
                context.navigation.grid.tileWidth,
                abilityId
            ).harm
        )
    }
    if (action.intent.mode === 'revive') {
        return legalRevivalTarget(actor, target, context.now, abilityId)
    }

    return (
        target.alive &&
        !canTargetByFaction(actor, target, context.now) &&
        prayerResourceMissing(actor, target, abilityId) >= 1
    )
}
export function untargetedAction(
    actor: GameCharacter,
    action: PinnedAutoAction,
    context: AbilityContext
): boolean | undefined {
    if (action.kind === 'ability') {
        return untargetedAbility(action)
    }
    if (action.kind !== 'prayer') {
        return undefined
    }
    const { intent, abilityId } = action
    if (intent.mode === 'devotion') {
        return intent.targetId === undefined
    }
    return spatialPrayerMode(intent.mode) && intent.targetId === undefined
        ? validPrayerIntent(actor, intent, context, abilityId ?? 'pray')
        : undefined
}
function untargetedAbility({
    abilityId,
    target,
    targetId,
}: Extract<PinnedAutoAction, { kind: 'ability' }>): boolean | undefined {
    if (target !== undefined) {
        return undefined
    }
    if (abilityId === 'barrier') {
        return targetId === undefined
    }
    return targetId === undefined && isAttackAbility(abilityId)
        ? true
        : undefined
}
export function visibleTarget(
    actor: GameCharacter,
    target: GameCharacter | undefined,
    context: Pick<AbilityContext, 'navigation' | 'now'>
): target is GameCharacter {
    if (
        target === undefined ||
        target.tags.has('offline') ||
        target.tags.has('state.retired') ||
        target.locationId !== actor.locationId
    ) {
        return false
    }
    return (
        canObserveRoomCharacter(
            actor,
            target,
            context.navigation,
            context.now
        ) &&
        distance(actor.position, target.position) <=
            visibilityRadius(actor, target, 240, context.now) &&
        context.navigation.hasLineOfSight(actor.position, target.position)
    )
}
export function canFight(actor: GameCharacter): boolean {
    return (
        companionProfiles[actor.id]?.canFight !== false &&
        actor.soul.companion?.canFight !== false
    )
}

export function availableActor(actor: GameCharacter, now?: number): boolean {
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        (now === undefined || actor.stunUntil <= now)
    )
}
export function availableOffensiveAbility(
    actor: GameCharacter,
    id: AttackAbilityId,
    now: number
): boolean {
    return (
        availableToAttack(actor, now) &&
        !actor.combat.defensiveStance &&
        knowsAbility(actor, id) &&
        (!isBladeAttackAbility(id) || hasEquippedSword(actor)) &&
        attackEquipmentReady(actor, id)
    )
}

export function offensiveAbilityMustWait(
    actor: GameCharacter,
    id: AttackAbilityId,
    now: number
): boolean {
    return (
        actor.pendingAttack !== undefined ||
        ashTargetCastInProgress(actor) ||
        magicAttackWindingUp(actor) ||
        attackAbilityMovementBlocked(actor, id, now)
    )
}
export function reachedTarget(
    actor: GameCharacter,
    target: GameCharacter,
    mode: CharacterControlSnapshot['mode'],
    tileSize: number
): boolean {
    return mode === 'attack'
        ? isTargetInAttackRange(actor, target, tileSize)
        : distance(actor.position, target.position) <= 28
}

export function reachedAutoActionTarget(
    actor: GameCharacter,
    action: PinnedAutoAction,
    target: GameCharacter | undefined,
    context: AbilityContext
): boolean {
    if (autoWorldTarget(action) !== undefined) {
        return reachedAutoWorldTarget(actor, action, context)
    }
    if (target === undefined) {
        return true
    }
    actor.updateFacing({
        x: target.position.x - actor.position.x,
        y: target.position.y - actor.position.y,
    })
    const tileSize = context.navigation.grid.tileWidth
    if (action.kind === 'attack') {
        return isTargetInAttackRange(actor, target, tileSize)
    }
    if (action.kind === 'prayer') {
        return (
            distance(actor.position, target.position) <=
            prayerParameters(actor, tileSize, action.abilityId ?? 'pray').radius
        )
    }
    const id = action.abilityId
    if (isBladeAttackAbility(id)) {
        return bladeTargetInReach(actor, id, target.position, tileSize)
    }
    if (id === 'sniper_shot') {
        return isInAttackGeometry(
            target.position,
            sniperAttackGeometry(
                actor.position,
                effectiveAbility(actor, id, tileSize).range
            )
        )
    }
    return id === 'shot' || id === 'spark' || id === 'skeleton_strike'
        ? reachedAbilityLane(actor, target, id, tileSize, true)
        : distance(actor.position, target.position) <=
              effectiveAbility(actor, id, tileSize).range
}

export function allowedMode(
    actor: GameCharacter,
    target: GameCharacter,
    mode: CharacterControlSnapshot['mode'],
    now: number
): boolean {
    return mode === 'attack'
        ? basicEquipmentReady(actor) &&
              canAttackCharacter(actor, target, now) &&
              canUseCombat(actor)
        : !canTargetByFaction(actor, target, now)
}

export function canBeginTargetControl(
    actor: GameCharacter,
    target: GameCharacter | undefined,
    mode: CharacterControlSnapshot['mode'],
    context: Pick<AbilityContext, 'navigation' | 'now'>
): target is GameCharacter {
    return (
        availableActor(actor, context.now) &&
        target !== undefined &&
        availableActor(target) &&
        actor.id !== target.id &&
        (mode !== 'attack' || !manualMovementPreemptsAttack(actor)) &&
        visibleTarget(actor, target, context) &&
        allowedMode(actor, target, mode, context.now)
    )
}

function legalRevivalTarget(
    actor: GameCharacter,
    target: GameCharacter,
    now: number,
    abilityId: PrayerActionId
): boolean {
    return (
        !target.alive &&
        target.reviveUntil > now &&
        canUseResurrection(actor, abilityId) &&
        target.faction === actor.faction &&
        profileForPrayer(abilityId).reviveTypes.includes(target.creatureType)
    )
}

function spatialPrayerMode(mode: string): boolean {
    return mode === 'harm' || mode === 'ward'
}
