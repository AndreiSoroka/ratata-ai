import type { GameEventPayload } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import type { CompanionService } from './companions'
import { availableLeader } from './companionState'
import { eatEmergencyRation, firstFreshFood } from './foodRecovery'
import { recruitableNpc } from './npcRoster'
import type { GameRoom } from './room'
import { SAVVA_ID } from './savvaTerritory'

export function isFollowingCompanion(actor: GameCharacter): boolean {
    const companion = actor.soul.companion
    return (
        actor.controllerKind === 'scripted' &&
        actor.soul.controlSource !== 'human' &&
        recruitableNpc(actor.id) &&
        companion?.leaderId != null &&
        (companion.order === 'follow' || companion.order === 'help')
    )
}

function travelPortion(actor: GameCharacter, realNow: number) {
    return actor.cart === undefined && satietyNeedsFood(actor)
        ? firstFreshFood(actor.inventory, realNow)
        : undefined
}

export function eatTravelMeal(
    actor: GameCharacter,
    room: GameRoom,
    now: number
): boolean {
    const food = travelPortion(actor, room.realNow())
    if (food === undefined) {
        return false
    }
    const { events } = room.requestInventoryAction(
        actor,
        {
            type: 'inventory_action',
            action: 'eat',
            itemInstanceId: food.instanceId,
        },
        now
    )
    room.publishEvents(events)
    return events.some((event) => event.kind === 'item_eat')
}

// Hunger runs before the ordinary companion safety check, including after a revival.
function currentTraveler(
    actor: GameCharacter,
    room: GameRoom,
    companions: CompanionService
): boolean {
    if (actor.id === SAVVA_ID) {
        return (
            actor.controllerKind === 'scripted' &&
            actor.soul.controlSource !== 'human'
        )
    }
    const id = actor.soul.companion?.leaderId
    if (id == null || !isFollowingCompanion(actor)) {
        return false
    }
    const leader = room.getCharacter(id)
    return (
        availableLeader(leader) &&
        companions.hasConsent(id, actor, leader.deathSequence)
    )
}

export function rescueTraveler(
    actor: GameCharacter,
    room: GameRoom,
    companions: CompanionService,
    mealAt: number
): GameEventPayload[] {
    if (
        !currentTraveler(actor, room, companions) ||
        companions.blocksScenario(actor, mealAt, room) ||
        room.social.exchanges.isPaused(actor.id)
    ) {
        return []
    }
    const realNow = room.realNow()
    const food = travelPortion(actor, realNow)
    return food === undefined
        ? []
        : eatEmergencyRation(
              actor,
              actor.inventory,
              food.instanceId,
              mealAt,
              realNow
          )
}
