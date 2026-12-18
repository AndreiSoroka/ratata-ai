import type { GameLocale } from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { resolveAdventureNpc } from './adventureNpc'
import type { GameCharacter } from './character'
import { isCityHerbCollector } from './cityHerbExchange'
import { cityTradeRefusal } from './crimeRules'
import type { GameRoom } from './room'
import { speechAvailable } from './socialSpeech'

export class MerchantDialogue {
    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService
    ) {}

    public available(
        shopper: GameCharacter,
        merchant: GameCharacter,
        locationId: string
    ): boolean {
        if (
            this.room.getCharacter(shopper.id) !== shopper ||
            this.room.getCharacter(merchant.id) !== merchant ||
            shopper.locationId !== locationId ||
            merchant.locationId !== locationId ||
            !speechAvailable(shopper) ||
            !isCityHerbCollector(merchant) ||
            this.room.social.exchanges.isBusy(shopper.id) ||
            this.room.social.exchanges.isBusy(merchant.id)
        ) {
            return false
        }
        const dialogue = this.adventure.walletFor(shopper.id).dialogue
        return (
            dialogue === null ||
            (dialogue.npcId === merchant.id &&
                dialogue.initialView === undefined)
        )
    }

    public servingAnother(
        shopper: GameCharacter,
        merchant: GameCharacter
    ): boolean {
        return this.room.charactersFor(merchant).some((actor) => {
            if (
                actor === shopper ||
                actor.controllerKind !== 'network_player'
            ) {
                return false
            }
            const dialogue = this.adventure.walletFor(actor.id).dialogue
            return (
                dialogue?.npcId === merchant.id &&
                dialogue.initialView !== undefined
            )
        })
    }

    public notice(
        shopper: GameCharacter,
        lines: Record<GameLocale, string>
    ): void {
        this.room.publishEvents([
            {
                kind: 'notice',
                actorId: shopper.id,
                audienceIds: [shopper.id],
                text: lines[this.room.localeFor(shopper.id)],
            },
        ])
    }

    public refuseIfClosed(shopper: GameCharacter): boolean {
        const cityRefusal = this.adventure.cities.tradeRefusal(
            shopper.locationId
        )
        const refusal = cityRefusal ?? cityTradeRefusal(shopper)
        if (refusal === undefined) {
            return false
        }
        this.notice(shopper, {
            ru: refusal,
            en:
                cityRefusal === undefined
                    ? 'City merchants cannot trade with you right now.'
                    : 'City trading opens when the Bell of Memory rings.',
        })
        return true
    }
    public openIfClose(
        shopper: GameCharacter,
        merchant: GameCharacter,
        now: number
    ): boolean {
        const navigation = this.room.navigationFor(shopper)
        const nearby = this.room.charactersFor(shopper)
        if (
            resolveAdventureNpc(
                shopper,
                merchant.id,
                nearby,
                now,
                navigation
            ) === undefined
        ) {
            return false
        }
        if (this.refuseIfClosed(shopper)) {
            return true
        }
        this.room.scenarios.pause(shopper)
        const result = this.adventure.interactResult(
            shopper,
            merchant.id,
            nearby,
            navigation,
            now,
            'sell'
        )
        this.room.publishEvents(result.events)
        return true
    }
}
