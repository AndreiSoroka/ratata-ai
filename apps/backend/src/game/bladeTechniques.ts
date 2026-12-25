import {
    type AttackGeometry,
    type BladeAttackAbilityId,
    type GameEventPayload,
    type Vector2,
} from '@my-game-ratata/contracts'

import { knowsAbility } from './abilityState'
import type { GameCharacter } from './character'
import type { PendingAttackHit } from './characterState'
import { type AttackContext, availableToStartAttack } from './combat'
import { startCombatAction } from './combatActions'
import { prepareTarget } from './combatAttackTarget'
import {
    buildAttackZones,
    isInAttackGeometry,
    isInZones,
} from './combatGeometry'
import { attackAbilityMovementBlocked } from './combatMovement'
import { allowsSharedCombat } from './combatPermission'
import { constellationModifiers } from './constellationModifiers'
import { effectiveAbility } from './effectiveParameters'
import { facingDirection } from './math'
import { recordPaidResources } from './resourcePractice'
import { hasEquippedSword } from './skillProgression'

type Parameters = ReturnType<typeof effectiveAbility>
export function attemptBladeTechnique(
    context: AttackContext,
    id: BladeAttackAbilityId
): GameEventPayload[] {
    const { actor, now } = context
    const parameters = effectiveAbility(actor, id, context.tileSize)
    const target =
        context.target === undefined
            ? context.targets.find(({ id }) => id === context.targetId)
            : context.graves?.get(context.target.id)
    if (
        !techniqueReady(context, id, parameters) ||
        !prepareTarget(context) ||
        (target !== undefined &&
            !bladeTargetInReach(
                actor,
                id,
                target.position,
                context.tileSize,
                parameters
            ))
    ) {
        return []
    }
    const before = { energy: actor.energy, mana: actor.mana }
    actor.spendEnergy(parameters.energy, now)
    actor.abilities.availableAt[id] = now + parameters.cooldownMs
    actor.attackZones = buildAttackZones(actor, context.tileSize)
    const axis =
        id === 'circular_swing' && constellationModifiers(actor).bladeCircleAxis
    const event = startCombatAction(
        actor,
        now,
        {
            ...techniqueAttack(context, id, parameters),
            resourceSpends: recordPaidResources(actor, before),
        },
        {
            cycleMs: parameters.cycleMs,
            windupMs: parameters.windupMs,
            movementMs: axis ? parameters.windupMs : parameters.movementMs,
        },
        techniqueGeometry(actor, id, parameters)
    )
    configureTechniqueMovement(
        actor,
        id,
        parameters,
        now,
        axis,
        target?.position
    )
    return [event]
}
function techniqueReady(
    { actor, now }: AttackContext,
    id: BladeAttackAbilityId,
    parameters: Parameters
): boolean {
    return (
        availableToStartAttack(actor, now) &&
        !attackAbilityMovementBlocked(actor, id, now) &&
        knowsAbility(actor, id) &&
        hasEquippedSword(actor) &&
        allowsSharedCombat(actor) &&
        now >= (actor.abilities.availableAt[id] ?? 0) &&
        actor.energy >= parameters.energy
    )
}
function techniqueAttack(
    context: AttackContext,
    id: BladeAttackAbilityId,
    parameters: Parameters
): Omit<PendingAttackHit, 'hitAt'> {
    return {
        targetId: context.targetId,
        target: context.target,
        abilityId: id,
        weaponAttack: true,
        delivery: 'melee_physical',
        canStun: id === 'pommel_strike',
        damageMultiplier: parameters.damageMultiplier ?? 1,
        targetEnergyDrain: parameters.targetEnergyDrain ?? 8,
        ...(id === 'pommel_strike'
            ? { stunDurationMs: parameters.stunMs ?? 400 }
            : {}),
    }
}
function techniqueGeometry(
    actor: GameCharacter,
    id: BladeAttackAbilityId,
    parameters: Parameters
): AttackGeometry {
    const radius = parameters.radius ?? parameters.range
    if (id === 'wide_swing') {
        return {
            kind: 'sector',
            center: { ...actor.position },
            radius,
            direction: facingDirection(actor.facing),
            angleDegrees: parameters.angleDegrees ?? 120,
        }
    }
    if (id === 'circular_swing') {
        return { kind: 'circle', center: { ...actor.position }, radius }
    }
    return { kind: 'rectangles', zones: actor.attackZones }
}
function configureTechniqueMovement(
    actor: GameCharacter,
    id: BladeAttackAbilityId,
    parameters: Parameters,
    now: number,
    axis: boolean,
    target: Vector2 | undefined
): void {
    if (axis) {
        actor.combat.slowMovementUntil = now + parameters.movementMs
        actor.combat.movementFraction = 0.25
    }
    if (id === 'lunge') {
        actor.combat.lunge = {
            direction: facingDirection(actor.facing),
            startedAt: now,
            endsAt: now + 180,
            distance: plannedLungeDistance(actor, parameters, target),
            moved: 0,
        }
    }
}
export function bladeTargetInReach(
    actor: GameCharacter,
    id: BladeAttackAbilityId,
    target: Vector2,
    tileSize: number,
    parameters = effectiveAbility(actor, id, tileSize)
): boolean {
    if (id === 'wide_swing' || id === 'circular_swing') {
        return isInAttackGeometry(
            target,
            techniqueGeometry(actor, id, parameters)
        )
    }
    const offset =
        id === 'lunge' ? plannedLungeDistance(actor, parameters, target) : 0
    const direction = facingDirection(actor.facing)
    const position = {
        x: actor.position.x + offset * direction.x,
        y: actor.position.y + offset * direction.y,
    }
    return isInZones(
        { position: target },
        buildAttackZones(actor, tileSize, position)
    )
}

function plannedLungeDistance(
    actor: GameCharacter,
    parameters: Parameters,
    target: Vector2 | undefined
): number {
    const distance = parameters.lungeDistance ?? 0
    if (target === undefined) {
        return distance
    }
    const direction = facingDirection(actor.facing)
    const ahead =
        (target.x - actor.position.x) * direction.x +
        (target.y - actor.position.y) * direction.y
    // Accumulating movement across ticks can otherwise leave the target just behind the blade.
    return Math.max(0, Math.min(distance, ahead - 1e-8))
}
