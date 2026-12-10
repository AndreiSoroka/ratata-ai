import {
    type AdventureDialogue,
    authoredMessage,
    authoredRussian,
    BAKER_NPC_ID,
    CARTOGRAPHER_ID,
    DEBUG_MERCHANT_ID,
    HERBALIST_MERCHANT_ID,
    isBakeryMarketItem,
    type MarketCatalogItemId,
    type MarketSide,
    workshopFor,
} from '@my-game-ratata/contracts'

import { isCartographySupply } from './cartographySupplies'
import type { GameCharacter } from './character'
import { cityStoryDefinitions } from './cityStoryDefinitions'
import { cityTradeRefusal } from './crimeRules'

export function npcMarketItemAllowed(
    npcId: string | undefined,
    itemId: MarketCatalogItemId,
    side: MarketSide,
    foodOnly = false
): boolean {
    if (foodOnly) {
        return (
            side === 'buy' && (itemId === 'food' || isBakeryMarketItem(itemId))
        )
    }
    if (isCartographySupply(itemId)) {
        return (
            (npcId === CARTOGRAPHER_ID || npcId === DEBUG_MERCHANT_ID) &&
            side === 'buy'
        )
    }
    return ordinaryMarketItemAllowed(npcId, itemId, side)
}

function ordinaryMarketItemAllowed(
    npcId: string | undefined,
    itemId: MarketCatalogItemId,
    side: MarketSide
): boolean {
    if (itemId === 'spoiled_food') {
        return false
    }
    if (isBakeryMarketItem(itemId)) {
        return (
            npcId === BAKER_NPC_ID ||
            (side === 'buy' &&
                cityStoryDefinitions.some((city) => city.issuerId === npcId))
        )
    }
    if (npcId === BAKER_NPC_ID) {
        return false
    }
    if (npcId === DEBUG_MERCHANT_ID) {
        return side !== 'sell'
    }
    if (npcId === HERBALIST_MERCHANT_ID) {
        return itemId === 'herbs' && side !== 'buy'
    }
    const workshop = npcId === undefined ? undefined : workshopFor(npcId)
    return workshop === undefined || workshop.items.includes(itemId)
}

export function isFoodOnlyShop(
    cityId: string,
    npcId: string | undefined,
    cityReason: string | undefined
): boolean {
    return (
        cityReason === authoredRussian('trade.bellSilent') &&
        cityStoryDefinitions.some(
            (city) => city.cityId === cityId && city.issuerId === npcId
        )
    )
}

function marketDialogueRefusal(
    actor: GameCharacter,
    dialogue: AdventureDialogue,
    cityReason: string | undefined
): string | undefined {
    if (
        actor.controllerKind === 'network_player' &&
        isFoodOnlyShop(actor.locationId, dialogue.npcId, cityReason)
    ) {
        dialogue.marketSides = ['buy']
        dialogue.initialMarketSide = 'buy'
        return undefined
    }
    if (
        dialogue.marketSides?.[0] === 'buy' &&
        dialogue.npcId !== DEBUG_MERCHANT_ID
    ) {
        delete dialogue.marketSides
    }
    return cityReason
}

export function refreshTradeDialogue(
    actor: GameCharacter,
    dialogue: AdventureDialogue | null,
    cityReason?: string
): void {
    if (dialogue === null) {
        return
    }
    const reason = dialogue.canTrade
        ? (marketDialogueRefusal(actor, dialogue, cityReason) ??
          cityTradeRefusal(actor))
        : undefined
    if (reason === undefined) {
        delete dialogue.tradeBlockedReason
        delete dialogue.tradeBlockedReasonMessage
    } else {
        dialogue.tradeBlockedReason = reason
        const translation = tradeRefusalMessage(reason)
        if (translation === undefined) {
            delete dialogue.tradeBlockedReasonMessage
        } else {
            dialogue.tradeBlockedReasonMessage = translation
        }
    }
}

export function tradeRefusalMessage(text: string) {
    for (const key of ['trade.bellSilent', 'trade.blacklisted'] as const) {
        if (authoredRussian(key) === text) {
            return authoredMessage(key)
        }
    }
    return undefined
}
