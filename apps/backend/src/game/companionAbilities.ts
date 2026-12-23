import {
    type GameEventPayload,
    isItemBroken,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import { availableAmmunition } from './ammunition'
import { basicEquipmentReady, usableBow } from './attackEquipment'
import type { GameCharacter } from './character'
import { reachedAbilityLane } from './combatGeometry'
import type { CompanionRuntime } from './companionMovement'
import { effectiveAbility } from './effectiveParameters'
import { effectiveMaxEnergy } from './effectiveResources'
import { equipmentChangeFor } from './equipmentChange'
import { isAuthoredPocketGear } from './npcPockets'
import { previewPrayer } from './prayerContext'
import { reservedInventoryQuantity } from './rewardReservations'

/** Leia supports her own consenting leader through the normal Road prayer. */
export function supportCompanionLeader(
    character: GameCharacter,
    leader: GameCharacter | undefined,
    state: CompanionRuntime,
    world: CompanionWorld,
    now: number
): GameEventPayload[] {
    if (
        character.id !== 'npc_princess_1' ||
        leader === undefined ||
        (state.order !== 'follow' && state.order !== 'help') ||
        world.abilityContextFor === undefined ||
        world.requestAbility === undefined ||
        leader.energy >= effectiveMaxEnergy(leader) / 2
    ) {
        return []
    }
    const context = world.abilityContextFor(character, now)
    const preview = previewPrayer(character, context, leader.id, 'pray_road')
    if (
        preview.unavailableReason !== null ||
        preview.intent?.mode !== 'restore'
    ) {
        return []
    }
    return world.requestAbility(
        character,
        {
            type: 'use_ability',
            abilityId: 'pray_road',
            intent: preview.intent,
        },
        now
    )
}

export const STATIONARY_COMPANION_SIGHT_RADIUS = 64

export function sightForCompanion(
    character: GameCharacter,
    state: CompanionRuntime,
    world: CompanionWorld
): number {
    if (
        character.id === 'npc_veteran_1' &&
        character.abilities.known.has('shot')
    ) {
        return Math.max(
            112,
            effectiveAbility(
                character,
                'shot',
                world.navigationFor(character).grid.tileWidth
            ).range
        )
    }
    return state.profile.stationary ? STATIONARY_COMPANION_SIGHT_RADIUS : 112
}

/** Bran changes gear through the usual timed command and can lose his supplies. */
export function tryCompanionShot(
    character: GameCharacter,
    target: GameCharacter,
    world: CompanionWorld,
    now: number,
    close: boolean
): GameEventPayload[] | undefined {
    if (
        character.id !== 'npc_veteran_1' ||
        !character.abilities.known.has('shot') ||
        world.requestAbility === undefined
    ) {
        return undefined
    }
    if (
        character.pendingAttack !== undefined ||
        equipmentChangeFor(character) !== undefined
    ) {
        return []
    }
    if (close || !canShoot(character)) {
        return basicEquipmentReady(character)
            ? undefined
            : switchVeteranWeapon(character, world, now, false)
    }
    if (usableBow(character) === undefined) {
        return switchVeteranWeapon(character, world, now, true)
    }
    const tile = world.navigationFor(character).grid.tileWidth
    if (!reachedAbilityLane(character, target, 'shot', tile, true)) {
        return undefined
    }
    character.setMoveInput({ x: 0, y: 0 })
    character.clearPath()
    const events = world.requestAbility(
        character,
        { type: 'use_ability', abilityId: 'shot', targetId: target.id },
        now
    )
    return events.some((event) => event.kind === 'attack') ? events : []
}

function canShoot(character: GameCharacter) {
    return (
        usableBow(character)?.slingshot === true ||
        (availableAmmunition(character)?.quantity ?? 0) > 0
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
    if (candidate === undefined && ranged) {
        return undefined
    }
    const result = world.requestInventoryAction?.(
        character,
        candidate !== undefined
            ? {
                  type: 'inventory_action',
                  action: 'equip',
                  itemInstanceId: candidate.instanceId,
              }
            : { type: 'equipment_action', action: 'unequip', slot: 'weapon' },
        now
    )
    return result?.accepted === true ? result.events : undefined
}
