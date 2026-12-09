import {
    type AuthoredPhrase,
    authoredPhrase,
    type CraftOrderClientMessage,
    type GameEventPayload,
    workshopFor,
} from '@my-game-ratata/contracts'

import { tradeRefusalMessage } from './adventureMarketAccess'
import { resolveAdventureNpc } from './adventureNpc'
import type { PlayerAdventure } from './adventureState'
import { type AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import { reject } from './craftOrderState'
import { cityTradeRefusal } from './crimeRules'
import type { CustomerOrders } from './customerOrders'
import type { NavigationService } from './navigation'
import { setNotice } from './notices'
import { parkCart } from './worldCart'

export class CraftOrderCommands {
    private readonly receipts = new Map<
        string,
        Map<string, { signature: string; result: AdventureActionResult }>
    >()
    public constructor(
        private readonly orders: CustomerOrders,
        private readonly cityRefusal: (
            actor: GameCharacter
        ) => string | undefined = () => undefined
    ) {}
    public handle(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        message: CraftOrderClientMessage,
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
                : { ...reject('furnace.requestUsed'), events: [] }
        }
        const result = this.perform(
            actor,
            wallet,
            message,
            characters,
            navigation,
            now
        )
        receipts.set(message.requestId, { signature, result })
        if (result.accepted) {
            parkCart(actor)
        }
        if (result.error === null) {
            const notice = successNotice(message)
            setNotice(wallet, notice.text, notice.textMessage)
        } else {
            setNotice(wallet, result.error, result.errorMessage)
        }
        return result
    }
    private perform(
        actor: GameCharacter,
        wallet: PlayerAdventure,
        message: CraftOrderClientMessage,
        characters: GameCharacter[],
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const refusal =
            (message.type === 'craft_order_cancel'
                ? undefined
                : this.cityRefusal(actor)) ?? cityTradeRefusal(actor)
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
        const workshop = workshopFor(message.npcId)
        if (npc === undefined || actor.locationId !== workshop?.cityId) {
            return { ...reject('order.approachArtisan'), events: [] }
        }
        const result = this.orders.handle(actor, npc, wallet, message, now)
        const events: GameEventPayload[] = []
        if (result.accepted && message.type === 'craft_order_claim') {
            const order = this.orders
                .snapshot(actor.id)
                .find((candidate) => candidate.id === message.orderId)
            if (order !== undefined) {
                events.push({
                    kind: 'item_pickup',
                    actorId: actor.id,
                    itemId: order.itemId,
                })
            }
        }
        return { ...result, events }
    }
}
function successNotice(message: CraftOrderClientMessage): AuthoredPhrase {
    if (message.type === 'craft_order_place') {
        return authoredPhrase('order.placed', {
            gold: Math.ceil(message.expectedTotal / 2),
        })
    }
    return message.type === 'craft_order_claim'
        ? authoredPhrase('order.collected')
        : authoredPhrase('order.cancelled')
}
