import {
    type GameEventPayload,
    isArrowItem,
    isItemBroken,
    ITEM_DEFINITIONS,
    MOVEMENT_RULES,
} from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import { availableAmmunition } from './ammunition'
import { basicEquipmentReady, usableBow } from './attackEquipment'
import type { GameCharacter } from './character'
import {
    insideTravelEdges,
    sideStepDestination,
    stepAsideDistance,
} from './characterSpacing'
import { availableToAttack } from './combat'
import { inAttackReach, reachedAbilityLane } from './combatGeometry'
import { sightForCompanion } from './companionAbilities'
import type { CompanionRuntime } from './companionMovement'
import {
    effectiveAbility,
    effectiveAttackPhases,
    effectiveDashDuration,
    effectiveMoveSpeed,
} from './effectiveParameters'
import { slotDuration } from './equipmentChange'
import { canAddInventoryItems } from './inventory'
import { distance, moveToward } from './math'
import { handleMovementCommand, movementActionAllowed } from './movementActions'
import { isAuthoredPocketGear } from './npcPockets'
import { findVisibleTarget } from './queries'
import {
    availableInventoryQuantity,
    reservedInventoryQuantity,
} from './rewardReservations'
import { canPerformSkillAction } from './skillProgression'

export interface CompanionEngagement {
    character: GameCharacter
    target: GameCharacter
    world: CompanionWorld
    now: number
    state: CompanionRuntime
    defendPost: boolean
}

/** Return undefined to continue with the normal approach and melee attack. */
export function tryCompanionShot(
    context: CompanionEngagement,
    close: boolean
): GameEventPayload[] | undefined {
    const { character, target, world, now, state } = context
    if (
        character.id !== 'npc_veteran_1' ||
        !character.abilities.known.has('shot') ||
        world.requestAbility === undefined
    ) {
        return undefined
    }
    if (
        character.pendingAttack !== undefined ||
        character.movement.dashUntil > now ||
        !canPerformSkillAction(character, now)
    ) {
        return []
    }
    const melee = basicEquipmentReady(character)
    if (melee && (close || state.meleeTargetId === target.id)) {
        return undefined
    }
    const threat = immediateThreat(context)
    if (melee && threat !== undefined) {
        return undefined
    }
    return chooseVeteranAction(context, close, threat)
}

function chooseVeteranAction(
    context: CompanionEngagement,
    close: boolean,
    threat: GameCharacter | undefined
): GameEventPayload[] | undefined {
    const { character, target, world, now } = context
    if (
        (close && threat === undefined) ||
        (threat !== undefined && usableBow(character) === undefined) ||
        character.energy < effectiveAbility(character, 'shot').energy
    ) {
        return prepareMelee(context, threat)
    }
    if (now < (character.abilities.availableAt.shot ?? 0)) {
        return []
    }
    if (!prepareAmmunition(character, world, now)) {
        return prepareMelee(context, threat)
    }
    if (usableBow(character) === undefined) {
        return switchVeteranWeapon(character, world, now, true)
    }
    const tile = world.navigationFor(character).grid.tileWidth
    if (!reachedAbilityLane(character, target, 'shot', tile, true)) {
        return undefined
    }
    return fireBow(context) ?? prepareMelee(context, threat)
}

function fireBow(context: CompanionEngagement) {
    const { character, target, world, now, state } = context
    const events = world.requestAbility?.(
        character,
        { type: 'use_ability', abilityId: 'shot', targetId: target.id },
        now
    )
    if (events?.some((event) => event.kind === 'attack') !== true) {
        return undefined
    }
    delete state.meleeTargetId
    character.setMoveInput({ x: 0, y: 0 })
    character.clearPath()
    return events
}

function prepareMelee(
    { character, target, world, now, state }: CompanionEngagement,
    threat: GameCharacter | undefined
) {
    if (basicEquipmentReady(character)) {
        return undefined
    }
    const retry = state.meleeTargetId === target.id
    if (threat !== undefined && state.order !== 'guard') {
        const retreat = retreatFrom(character, threat, world, now, retry)
        if (retreat !== undefined) {
            state.meleeTargetId = target.id
            return retreat
        }
    }
    // Under pressure, stowing just the bow frees the knife sooner.
    const change =
        (threat !== undefined || retry) && canStowWeapon(character)
            ? stowWeapon(character, world, now)
            : switchVeteranWeapon(character, world, now, false)
    // Regeneration during the swap must not trigger an immediate swap back.
    if (change !== undefined && state.order !== 'guard') {
        state.meleeTargetId = target.id
    }
    return change
}

function retreatFrom(
    actor: GameCharacter,
    threat: GameCharacter,
    world: CompanionWorld,
    now: number,
    retry: boolean
) {
    const navigation = world.navigationFor(actor)
    const gap = distance(actor.position, threat.position)
    const stepAway = (stride?: number) =>
        sideStepDestination(
            actor,
            [threat.position],
            navigation,
            (point) =>
                insideTravelEdges(point, navigation) &&
                distance(point, threat.position) > gap,
            stride
        )
    if (retry && movementActionAllowed(actor, { type: 'dash' }, now)) {
        const travel =
            (effectiveMoveSpeed(actor) *
                MOVEMENT_RULES.dashSpeedMultiplier *
                effectiveDashDuration(actor)) /
            1000
        const destination = stepAway(travel)
        if (destination !== undefined) {
            actor.setPath([destination])
            return handleMovementCommand(actor, { type: 'dash' }, now)
        }
    }
    // Look past a corner before trying the short step used in narrow spaces.
    const step = stepAway(2 * stepAsideDistance) ?? stepAway()
    if (step === undefined) {
        return undefined
    }
    actor.setPath([step])
    return []
}

function immediateThreat(context: CompanionEngagement) {
    const { character: actor, target, state, world, now } = context
    if (context.defendPost) {
        return target
    }
    const navigation = world.navigationFor(actor)
    const retry = state.meleeTargetId === target.id
    const threat = findVisibleTarget(
        world.charactersFor?.(actor) ?? [target],
        navigation,
        actor,
        sightForCompanion(actor, state, world),
        now,
        (enemy) =>
            availableToAttack(enemy, now) &&
            basicEquipmentReady(enemy) &&
            inAttackReach(
                enemy,
                retry ? approachDuringStow(enemy, actor) : enemy.position,
                actor.position,
                navigation
            )
    )
    return threat ?? (actor.combat.recentDamageUntil > now ? target : undefined)
}

function canStowWeapon(actor: GameCharacter) {
    const weapon = actor.equipment.weapon
    return (
        weapon !== undefined && canAddInventoryItems(actor.inventory, [weapon])
    )
}

// A full bag requires exchanging the bow for the sword, which takes both phases.
function approachDuringStow(enemy: GameCharacter, actor: GameCharacter) {
    const duration = slotDuration.weapon * (canStowWeapon(actor) ? 1 : 2)
    const strideMs = Math.max(
        0,
        duration - effectiveAttackPhases(enemy).windupMs
    )
    return moveToward(
        enemy.position,
        actor.position,
        (effectiveMoveSpeed(enemy) * strideMs) / 1000
    )
}

function prepareAmmunition(
    character: GameCharacter,
    world: CompanionWorld,
    now: number
) {
    if (
        usableBow(character)?.slingshot === true ||
        (availableAmmunition(character)?.quantity ?? 0) > 0
    ) {
        return true
    }
    const stack = character.inventory.find(
        (item) =>
            isArrowItem(item.itemId) &&
            availableInventoryQuantity(character.inventory, item.instanceId) > 0
    )
    return (
        stack !== undefined &&
        world.requestInventoryAction?.(
            character,
            {
                type: 'inventory_action',
                action: 'select_ammo',
                itemInstanceId: stack.instanceId,
            },
            now
        ).accepted === true
    )
}

function switchVeteranWeapon(
    character: GameCharacter,
    world: CompanionWorld,
    now: number,
    ranged: boolean
) {
    const candidate = character.inventory.find((item) => {
        const definition = ITEM_DEFINITIONS[item.itemId]
        return (
            (ranged
                ? definition.bow !== undefined
                : definition.blade === true) &&
            !isItemBroken(item) &&
            !isAuthoredPocketGear(character, item.instanceId) &&
            reservedInventoryQuantity(character.inventory, item.instanceId) ===
                0
        )
    })
    if (candidate === undefined) {
        return ranged ? undefined : stowWeapon(character, world, now)
    }
    const result = world.requestInventoryAction?.(
        character,
        {
            type: 'inventory_action',
            action: 'equip',
            itemInstanceId: candidate.instanceId,
        },
        now
    )
    return result?.accepted === true ? result.events : undefined
}

function stowWeapon(
    character: GameCharacter,
    world: CompanionWorld,
    now: number
) {
    const result = world.requestInventoryAction?.(
        character,
        { type: 'equipment_action', action: 'unequip', slot: 'weapon' },
        now
    )
    return result?.accepted === true ? result.events : undefined
}
