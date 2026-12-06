import type {
    AdventureClientMessage,
    GameEventPayload,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import {
    type AdventureResources,
    isResourceCommand,
} from './adventureResources'
import type { PlayerAdventure } from './adventureState'
import {
    type AdventureActionResult,
    AdventureTrading,
} from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import type { CityFarmSupply } from './cityFarmSupply'
import { CraftOrderCommands } from './customerOrderCommands'
import { FurnaceService } from './furnaceService'
import type { NavigationService } from './navigation'
import { OvenService } from './ovenService'
import type { WorldObjects } from './worldObjects'

export interface AdventureCommandServices {
    trading: AdventureTrading
    orderCommands: CraftOrderCommands
    farmSupply: CityFarmSupply
    furnace: FurnaceService
    oven: OvenService
}

export function createAdventureCommandServices(context: {
    economy: CityEconomyService
    farmSupply: CityFarmSupply
    objects: () => WorldObjects
    stateFor: (id: string) => PlayerAdventure
    tradeRefusal: (actor: GameCharacter) => string | undefined
    debugMerchant?: boolean | undefined
    realNow: () => number
    ovenRandom?: (() => number) | undefined
    navigationForLocation?: ((id: string) => NavigationService) | undefined
}): AdventureCommandServices {
    const { economy, farmSupply, objects, stateFor, tradeRefusal } = context
    return {
        farmSupply,
        furnace: new FurnaceService(objects, economy, stateFor),
        oven: new OvenService(
            objects,
            stateFor,
            context.realNow,
            context.ovenRandom,
            context.navigationForLocation
        ),
        trading: new AdventureTrading(
            economy,
            tradeRefusal,
            context.debugMerchant
        ),
        orderCommands: new CraftOrderCommands(
            economy.customerOrders,
            tradeRefusal
        ),
    }
}

export function resolveAdventureService(
    services: AdventureCommandServices,
    actor: GameCharacter,
    state: PlayerAdventure,
    message: AdventureClientMessage,
    characters: GameCharacter[],
    navigation: NavigationService | undefined,
    now: number
): AdventureActionResult | undefined {
    switch (message.type) {
        case 'oven_start':
        case 'oven_collect':
            return services.oven.handle(actor, state, message, navigation, now)
        case 'furnace_start':
        case 'furnace_collect':
            return services.furnace.handle(
                actor,
                state,
                message,
                navigation,
                now
            )
        case 'farm_supply':
            return services.farmSupply.handle(
                actor,
                state,
                message,
                characters,
                navigation,
                now
            )
        case 'craft_order_place':
        case 'craft_order_claim':
        case 'craft_order_cancel':
            return services.orderCommands.handle(
                actor,
                state,
                message,
                characters,
                navigation,
                now
            )
        case 'market_trade':
        case 'repair_items':
            return services.trading.handle(
                actor,
                state,
                message,
                characters,
                navigation,
                now
            )
        default:
            return undefined
    }
}

export function executeAdventureCommand(
    context: AdventureCommandServices & {
        service: AdventureService
        resources: AdventureResources
        worldObjects: WorldObjects
        state: PlayerAdventure
    },
    actor: GameCharacter,
    message: AdventureClientMessage,
    characters: GameCharacter[],
    navigation: NavigationService | undefined,
    now: number
): GameEventPayload[] {
    const { service, state } = context
    if (isResourceCommand(message)) {
        const events = context.resources.handle(
            actor,
            state,
            message,
            now,
            navigation
        )
        context.farmSupply.observe(events)
        return events
    }
    const result = resolveAdventureService(
        context,
        actor,
        state,
        message,
        characters,
        navigation,
        now
    )
    if (result !== undefined) {
        return result.events
    }
    switch (message.type) {
        case 'world_interact':
            return context.worldObjects.interact(
                actor,
                state,
                message.objectId,
                navigation,
                now
            )
        case 'interact':
            return service.interact(
                actor,
                message.targetId,
                characters,
                navigation,
                now,
                message.service
            )
        case 'dialogue_choice':
            return service.choose(
                actor,
                message.choiceId,
                characters,
                navigation,
                now,
                message.rewardMode
            )
        case 'trade':
            return service.trade(
                actor,
                message.itemId,
                characters,
                navigation,
                now
            )
        default:
            return []
    }
}
