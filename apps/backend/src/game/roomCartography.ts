import {
    authoredRussian,
    CARTOGRAPHER_ID,
    CARTOGRAPHY_STARS,
    type CartographyCommand,
    type CartographySnapshot,
    formatAuthoredText,
    type MarkerDefinition,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { tradeRefusalMessage } from './adventureMarketAccess'
import { resolveAdventureNpc } from './adventureNpc'
import { CartographyArchive } from './cartographyArchive'
import { CartographyField } from './cartographyField'
import { markersForAtlas } from './cartographySheets'
import type { GameCharacter } from './character'
import type { MarketResult } from './cityEconomy'
import { cityTradeRefusal } from './crimeRules'
import { parkCart } from './worldCart'
import type { WorldLocations } from './worldLocations'
import type { WorldMaps } from './worldMaps'

type Commerce = Extract<CartographyCommand, { requestId: string }>

export class RoomCartography {
    public readonly field: CartographyField
    private readonly archive: CartographyArchive
    private readonly sessions = new WeakMap<
        GameCharacter,
        { death: number; nestorDeath: number }
    >()
    private readonly receipts = new WeakMap<GameCharacter, Set<string>>()
    private readonly notices = new WeakMap<
        GameCharacter,
        { until: number; value: NonNullable<CartographySnapshot['notice']> }
    >()
    private sequence = 0

    public constructor(
        maps: WorldMaps | undefined,
        private readonly adventure: AdventureService,
        private readonly world: () => WorldLocations,
        private readonly characters: ReadonlyMap<string, GameCharacter>
    ) {
        this.field = new CartographyField(
            maps,
            (id) => world().get(id),
            this.notice
        )
        this.archive = new CartographyArchive(maps, adventure.economy)
    }

    private readonly notice = (
        actor: GameCharacter,
        ru: string,
        en: string
    ) => {
        this.notices.set(actor, {
            until: this.adventure.realNow() + 5_000,
            value: { id: ++this.sequence, text: { ru, en } },
        })
    }

    public view(
        actor: GameCharacter,
        now: number,
        markers: readonly MarkerDefinition[]
    ): CartographySnapshot {
        const field = this.field.view(actor, now)
        const nestor = this.currentNestor(actor, now)
        const notice = this.notices.get(actor)
        const personalMarkers = field.learned
            ? markersForAtlas(this.world(), markers)
            : []
        return {
            ...field,
            ...(nestor === undefined
                ? {}
                : { nestor: this.archive.view(actor, now) }),
            ...(notice === undefined || notice.until <= this.adventure.realNow()
                ? {}
                : { notice: notice.value }),
            ...(personalMarkers.length === 0 ? {} : { personalMarkers }),
        }
    }

    public closeFor(id: string): void {
        const actor = this.characters.get(id)
        if (actor !== undefined) {
            this.close(actor)
            this.field.interrupt(actor)
        }
    }

    private close(actor: GameCharacter): void {
        this.sessions.delete(actor)
        this.archive.clearQuote(actor)
    }

    public handle(
        actor: GameCharacter,
        command: CartographyCommand,
        now: number
    ): void {
        if (
            'requestId' in command &&
            !this.remember(actor, command.requestId)
        ) {
            return
        }
        switch (command.action) {
            case 'close':
                this.close(actor)
                return
            case 'survey':
            case 'sketch':
                this.field.start(actor, command, now)
                return
            case 'copy':
                this.field.reproduce(actor, [command.mapId], false, now)
                return
            case 'merge':
                this.field.reproduce(actor, command.mapIds, true, now)
                return
            case 'open':
                this.open(actor, now)
                return
            default:
                this.atNestor(actor, command, now)
        }
    }

    private open(actor: GameCharacter, now: number): void {
        const nestor = this.nearbyNestor(actor, now)
        if (nestor === undefined) {
            this.approach(actor)
            return
        }
        this.adventure.closeConversations(actor.id)
        this.close(actor)
        parkCart(actor)
        this.sessions.set(actor, {
            death: actor.deathSequence,
            nestorDeath: nestor.deathSequence,
        })
    }

    private remember(actor: GameCharacter, requestId: string): boolean {
        const receipts = this.receipts.get(actor) ?? new Set<string>()
        this.receipts.set(actor, receipts)
        if (receipts.has(requestId)) {
            return false
        }
        receipts.add(requestId)
        return true
    }

    private atNestor(
        actor: GameCharacter,
        command: CartographyCommand,
        now: number
    ): void {
        const nestor = this.currentNestor(actor, now)
        if (nestor === undefined) {
            this.approach(actor)
            return
        }
        if (command.action === 'learn') {
            if (
                !actor.progression.constellations.opened.has(
                    CARTOGRAPHY_STARS.root
                )
            ) {
                this.field.learn(actor)
            }
            return
        }
        const refusal =
            this.adventure.cities.tradeRefusal(actor.locationId) ??
            cityTradeRefusal(actor)
        if (refusal !== undefined) {
            const message = tradeRefusalMessage(refusal)
            this.notice(
                actor,
                refusal,
                message === undefined
                    ? refusal
                    : formatAuthoredText(message, 'en')
            )
            return
        }
        if (command.action === 'quote') {
            this.result(actor, this.archive.quote(actor, command.mapId))
        } else if ('requestId' in command) {
            this.result(
                actor,
                this.trade(actor, nestor, command, now),
                command.action
            )
        }
    }

    private trade(
        actor: GameCharacter,
        nestor: GameCharacter,
        command: Commerce,
        now: number
    ): MarketResult {
        const wallet = this.adventure.walletFor(actor.id)
        switch (command.action) {
            case 'buy_supply':
                return this.archive.buy(
                    actor,
                    wallet,
                    command.itemId,
                    command.quantity,
                    command.expectedTotal,
                    now
                )
            case 'sell':
                return this.archive.sell(
                    actor,
                    wallet,
                    command.mapId,
                    command.revision,
                    command.expectedTotal
                )
            case 'order':
                return this.archive.place(
                    actor,
                    nestor,
                    wallet,
                    command.key,
                    command.expectedTotal,
                    now
                )
            case 'claim':
                return this.archive.claim(
                    actor,
                    nestor,
                    wallet,
                    command.orderId,
                    command.expectedTotal,
                    now
                )
        }
    }

    private result(
        actor: GameCharacter,
        result: MarketResult,
        action?: Commerce['action']
    ): void {
        if (result.error !== null) {
            const en =
                result.errorMessage === undefined
                    ? result.error
                    : formatAuthoredText(result.errorMessage, 'en')
            this.notice(actor, result.error, en)
        } else if (action !== undefined) {
            const messages = {
                buy_supply: ['Принадлежности куплены.', 'Supplies purchased.'],
                sell: ['Нестор купил карту.', 'Nestor bought the map.'],
                order: ['Нестор принял заказ.', 'Nestor accepted the order.'],
                claim: ['Копия получена.', 'Copy collected.'],
            } as const
            const [ru, en] = messages[action]
            this.notice(actor, ru, en)
        }
    }

    private nearbyNestor(
        actor: GameCharacter,
        now: number
    ): GameCharacter | undefined {
        const npc = this.characters.get(CARTOGRAPHER_ID)
        if (npc?.locationId !== actor.locationId) {
            return undefined
        }
        return resolveAdventureNpc(
            actor,
            CARTOGRAPHER_ID,
            [npc],
            now,
            this.world().get(actor.locationId).navigation,
            true
        )
    }

    private currentNestor(
        actor: GameCharacter,
        now: number
    ): GameCharacter | undefined {
        const session = this.sessions.get(actor)
        if (session === undefined) {
            return undefined
        }
        const npc = this.nearbyNestor(actor, now)
        if (
            npc?.deathSequence !== session.nestorDeath ||
            actor.deathSequence !== session.death
        ) {
            this.close(actor)
            return undefined
        }
        return npc
    }

    private approach(actor: GameCharacter): void {
        this.notice(
            actor,
            authoredRussian('trade.approachMerchant'),
            'Approach Nestor first.'
        )
    }
}
