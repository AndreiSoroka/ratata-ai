import {
    type AdventureDialogue,
    type AdventureTradeItemId,
    authoredMessage,
    authoredRussian,
    type AuthoredTextKey,
    BAKER_NPC_ID,
    DEBUG_MERCHANT_ID,
    type GameEventPayload,
    HERBALIST_MERCHANT_ID,
    isBakeryMarketItem,
    ITEM_DEFINITIONS,
    type LocalizedMessage,
    type MarketClientMessage,
    type MarketSnapshot,
} from '@my-game-ratata/contracts'

import { adventureNpcRoles, npcMarketItemAllowed } from './adventureContent'
import { debugMarketRows, takeDebugItem } from './adventureDebugMerchant'
import { resolveAdventureNpc } from './adventureNpc'
import { repairAdventureItems } from './adventureRepairs'
import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import { rejected as marketRejection } from './cityMarketRules'
import { marketServiceRefusal } from './citySupplyServices'
import { cityTradeRefusal } from './crimeRules'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { parkCart } from './worldCart'

export { repairSnapshot } from './adventureRepairs'

export interface AdventureActionResult {
    accepted: boolean
    error: string | null
    errorMessage?: LocalizedMessage
    events: GameEventPayload[]
    farmSowing?: import('./adventureFarming').FarmSowReceipt
}

const marketRestriction: Readonly<Partial<Record<string, AuthoredTextKey>>> = {
    [BAKER_NPC_ID]: 'trade.bakeryRestriction',
    [HERBALIST_MERCHANT_ID]: 'trade.herbalistRestriction',
    [DEBUG_MERCHANT_ID]: 'trade.debugMerchantRestriction',
}

function marketItemRefusal(
    npcId: string,
    { itemId, side }: Extract<MarketClientMessage, { type: 'market_trade' }>
): AuthoredTextKey | undefined {
    if (itemId === 'spoiled_food') {
        return 'trade.spoiledFood'
    }
    if (!npcMarketItemAllowed(npcId, itemId, side)) {
        if (isBakeryMarketItem(itemId)) {
            return 'trade.bakeryRestriction'
        }
        return marketRestriction[npcId] ?? 'trade.smithRestriction'
    }
    return undefined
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
        ? (cityReason ?? cityTradeRefusal(actor))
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
/** Identity-scoped receipts prevent replay from charging or transferring twice. */
export class AdventureTrading {
    private readonly receipts = new Map<
        string,
        Map<string, { signature: string; result: AdventureActionResult }>
    >()
    public constructor(
        private readonly economy: CityEconomyService,
        private readonly cityRefusal: (
            actor: GameCharacter
        ) => string | undefined = () => undefined,
        private readonly debugMerchant = false
    ) {}
    private nextLegacyTrade = 1

    public isDebugMerchant(npcId: string | undefined): boolean {
        return this.debugMerchant && npcId === DEBUG_MERCHANT_ID
    }

    private canTrade(npcId: string): boolean {
        return npcId === DEBUG_MERCHANT_ID
            ? this.debugMerchant
            : adventureNpcRoles[npcId]?.trade === true
    }

    public snapshot(
        locationId: string,
        npcId: string | undefined,
        now: number
    ): MarketSnapshot | undefined {
        return this.isDebugMerchant(npcId)
            ? {
                  cityId: locationId,
                  cityName: 'Мегаторговец',
                  source: 'debug',
                  revision: 0,
                  rows: debugMarketRows,
              }
            : this.economy.snapshot(locationId, now)
    }

    public legacy(
        actor: GameCharacter,
        state: PlayerAdventure,
        itemId: AdventureTradeItemId,
        locationNPCs: GameCharacter[],
        navigation: NavigationService | undefined,
        now: number
    ): GameEventPayload[] {
        const price = this.snapshot(
            actor.locationId,
            state.dialogue?.npcId,
            now
        )?.rows.find((row) => row.itemId === itemId)?.buyPrice
        if (price === undefined || price === null) {
            setAuthoredNotice(state, 'notice.outOfStock')
            return []
        }
        return this.handle(
            actor,
            state,
            {
                type: 'market_trade',
                npcId: state.dialogue?.npcId ?? '',
                side: 'buy',
                itemId,
                quantity: 1,
                expectedTotal: price,
                requestId: `legacy-${String(this.nextLegacyTrade++)}`,
            },
            locationNPCs,
            navigation,
            now
        ).events
    }
    public forget(actorId: string): void {
        this.receipts.delete(actorId)
    }
    public handle(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: MarketClientMessage,
        characters: GameCharacter[],
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const signature = JSON.stringify(message)
        let receipts = this.receipts.get(actor.id)
        if (receipts === undefined) {
            receipts = new Map()
            this.receipts.set(actor.id, receipts)
        }
        const previous = receipts.get(message.requestId)
        if (previous !== undefined) {
            return previous.signature === signature
                ? { ...previous.result, events: [] }
                : rejected('furnace.requestUsed')
        }
        const result = this.perform(
            actor,
            state,
            message,
            characters,
            navigation,
            now
        )
        receipts.set(message.requestId, { signature, result })
        if (result.accepted) {
            parkCart(actor)
        }
        if (result.error !== null) {
            setNotice(state, result.error, result.errorMessage)
        } else if (message.type === 'repair_items') {
            setAuthoredNotice(state, 'trade.repaired', {
                total: message.expectedTotal,
            })
        } else {
            const key = `trade.${message.side}` as const
            const params = {
                quantity: message.quantity,
                total: message.expectedTotal,
            }
            setNotice(
                state,
                authoredRussian(key, {
                    ...params,
                    item: ITEM_DEFINITIONS[message.itemId].name,
                }),
                {
                    ...authoredMessage(key, params),
                    messageParams: {
                        item: { key: `game.item.${message.itemId}` },
                    },
                }
            )
        }
        return result
    }
    private perform(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: MarketClientMessage,
        characters: GameCharacter[],
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const debugMerchant = this.isDebugMerchant(message.npcId)
        const refusal = marketServiceRefusal(
            actor,
            message,
            debugMerchant ? undefined : this.cityRefusal(actor)
        )
        if (refusal !== undefined) {
            const errorMessage = tradeRefusalMessage(refusal)
            return {
                accepted: false,
                error: refusal,
                events: [],
                ...(errorMessage === undefined ? {} : { errorMessage }),
            }
        }
        const npc = resolveAdventureNpc(
            actor,
            message.npcId,
            characters,
            now,
            navigation
        )
        if (npc === undefined) {
            return rejected('trade.approachMerchant')
        }
        if (message.type === 'repair_items') {
            if (adventureNpcRoles[npc.id]?.repair !== true) {
                return rejected('trade.repairsUnsupported')
            }
            return {
                ...repairAdventureItems(actor, state, message),
                events: [],
            }
        }
        if (!this.canTrade(npc.id)) {
            return rejected('trade.unsupported')
        }
        const restriction = marketItemRefusal(npc.id, message)
        if (restriction !== undefined) {
            return rejected(restriction)
        }
        const outcome = debugMerchant
            ? takeDebugItem(actor, message)
            : this.economy.trade(actor, state, message, now)
        return {
            ...outcome,
            events: purchaseEvents(actor, message, outcome.accepted),
        }
    }
}

function purchaseEvents(
    actor: GameCharacter,
    { side, itemId }: Extract<MarketClientMessage, { type: 'market_trade' }>,
    accepted: boolean
): GameEventPayload[] {
    return accepted && side === 'buy'
        ? [{ kind: 'item_pickup', actorId: actor.id, itemId }]
        : []
}

function rejected(key: AuthoredTextKey): AdventureActionResult {
    return { ...marketRejection(key), events: [] }
}
