import {
    type AttackGeometry,
    type GameEventPayload,
    type Vector2,
    type WorldCombatTarget,
} from '@my-game-ratata/contracts'

import { ashTargetCastInProgress } from './abilityState'
import type { GameCharacter } from './character'
import { canObserveRoomCharacter } from './characterSight'
import type { CityPortals } from './cityPortals'
import { buildAttackZones, isInZones } from './combatGeometry'
import { canAttackCharacter } from './combatTargets'
import type { DungeonSecrets } from './dungeonSecrets'
import { allowsWildlifeContact } from './factions'
import type { GraveCombatContext } from './graveRules'
import { activeMagicChannel, magicAttackWindingUp } from './magicState'
import type { MovementLeg } from './movement'
import type { NavigationService } from './navigation'
import { prayerAuraEffects } from './prayerAuras'
export { attemptAbilityAttack, attemptAttack } from './combatAttack'
export { resolvePendingAttackHit } from './combatPendingAttack'

export interface AttackContext {
    actor: GameCharacter
    target?: WorldCombatTarget | undefined
    graves?: GraveCombatContext | undefined
    secrets?: DungeonSecrets | undefined
    hitFragileFloor?:
        | ((geometry: AttackGeometry) => GameEventPayload[] | undefined)
        | undefined
    onShove?:
        | ((
              actor: GameCharacter,
              movement: readonly MovementLeg[]
          ) => GameEventPayload[])
        | undefined
    portals?: Pick<CityPortals, 'snapshot'> | undefined
    now: number
    respawnDelayMsFor: (target: GameCharacter) => number
    targets: readonly GameCharacter[]
    tileSize: number
    targetId?: string | undefined
    navigation?: NavigationService
    random?: () => number
}
export function isTargetInAttackRange(
    actor: GameCharacter,
    target: { position: Vector2 },
    tileSize: number
): boolean {
    return isInZones(target, buildAttackZones(actor, tileSize))
}
/** A due contact cannot be overwritten by a later input, even after its movement phase. */
export function availableToStartAttack(
    actor: GameCharacter,
    now: number
): boolean {
    return (
        availableToAttack(actor, now) &&
        !actor.isActionLocked(now) &&
        actor.combat.readyAt <= now &&
        actor.pendingAttack === undefined &&
        !actor.combat.defensiveStance &&
        !magicAttackWindingUp(actor) &&
        !ashTargetCastInProgress(actor) &&
        activeMagicChannel(actor, now) === undefined &&
        actor.abilities.casting === null
    )
}
export function availableToAttack(actor: GameCharacter, now: number): boolean {
    return (
        actor.alive &&
        actor.archetype !== 'hare' &&
        actor.trainingTarget === undefined &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.stunUntil <= now &&
        !prayerAuraEffects(actor, now).feared
    )
}
export function isLegalAttackTarget(
    actor: GameCharacter,
    target: GameCharacter,
    context: AttackContext,
    origin = actor.position
): boolean {
    return (
        canAttackCharacter(actor, target, context.now) &&
        isAttackContactAvailable(actor, target, context, origin)
    )
}

export function isAttackContactAvailable(
    actor: GameCharacter,
    target: GameCharacter,
    context: AttackContext,
    origin = actor.position
): boolean {
    return (
        actor !== target &&
        allowsWildlifeContact(actor, target) &&
        target.alive &&
        !target.tags.has('offline') &&
        !target.tags.has('state.retired') &&
        actor.locationId === target.locationId &&
        (context.targetId === undefined ||
            canObserveRoomCharacter(
                actor,
                target,
                context.navigation,
                context.now,
                origin
            )) &&
        (context.navigation?.hasLineOfSight(origin, target.position) ?? true)
    )
}
