import {
    type ClientMessage,
    PUBLIC_SPEECH_RADIUS,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { findStandingApproach } from './characterSpacing'
import { isCityHerbCollector } from './cityHerbExchange'
import { CONVERSATION_REACH } from './conversationSessions'
import { herbalismOffer } from './herbalismDialogue'
import type { GameRoom } from './room'
import { MerchantDialogue } from './roomMerchantDialogue'
import type { NpcHeardSpeech } from './roomNpcConversations'
import { canConverseWithNpc } from './socialSpeech'

const visitDuration = 12_000
const cancelCommands: ReadonlyArray<ClientMessage['type']> = [
    'interact',
    'whisper_open',
    'whisper_close',
    'dialogue_choice',
    'exchange_invite',
]

interface MerchantVisit {
    shopper: GameCharacter
    merchant: GameCharacter
    locationId: string
    shopperDeath: number
    merchantDeath: number
    deadline: number
    tryAt: number
    path?: Vector2[]
}

/** An addressed sale request may ask a merchant to take a short walk to the shopper. */
export class RoomMerchantVisits {
    private readonly visits = new Map<string, MerchantVisit>()
    private readonly contact: MerchantDialogue

    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService
    ) {
        this.contact = new MerchantDialogue(room, adventure)
    }

    public canOffer(
        merchant: GameCharacter,
        event: NpcHeardSpeech | undefined,
        now: number
    ): boolean {
        if (
            event?.conversationId === undefined ||
            event.system === true ||
            event.ambiguous === true ||
            event.nearby === 'broadcast'
        ) {
            return false
        }
        const shopper = this.room.getCharacter(event.senderId)
        return (
            shopper?.controllerKind === 'network_player' &&
            isCityHerbCollector(merchant) &&
            herbalismOffer(this.adventure.walletFor(shopper.id).dialogue) ===
                undefined &&
            this.room.social.npcSpeech.turns.available(merchant, event, now)
        )
    }

    public has(merchantId: string): boolean {
        return this.visits.has(merchantId)
    }

    public observeCommand(actorId: string, type: ClientMessage['type']): void {
        if (cancelCommands.includes(type)) {
            this.cancelFor(actorId)
        }
    }

    public cancelFor(actorId: string | undefined): void {
        if (actorId === undefined) {
            return
        }
        for (const visit of this.visits.values()) {
            if (visit.shopper.id === actorId || visit.merchant.id === actorId) {
                this.finish(visit)
            }
        }
    }

    public reconcile(now: number): void {
        for (const visit of this.visits.values()) {
            if (!this.available(visit)) {
                this.finish(visit)
            } else if (now >= visit.deadline) {
                this.finish(visit)
                this.contact.notice(visit.shopper, {
                    ru: 'Не удалось подойти для торговли.',
                    en: 'Could not get close enough to trade.',
                })
            }
        }
    }

    public advance(merchant: GameCharacter, now: number): boolean {
        const visit = this.visits.get(merchant.id)
        if (visit === undefined) {
            return false
        }
        if (
            this.room.findVisibleTarget(merchant, 240, now) !== undefined ||
            (visit.path !== undefined &&
                merchant.path !== visit.path &&
                merchant.path.length > 0)
        ) {
            this.finish(visit)
            return false
        }
        if (this.contact.openIfClose(visit.shopper, merchant, now)) {
            this.finish(visit)
            return true
        }
        if (now >= visit.tryAt) {
            this.route(visit, now)
        }
        return true
    }

    private route(visit: MerchantVisit, now: number): void {
        const { merchant, shopper } = visit
        visit.tryAt = now + 250
        const approach = findStandingApproach(
            merchant,
            shopper,
            this.room,
            CONVERSATION_REACH,
            merchant.path === visit.path
        )
        if (approach.kind === 'approaching') {
            merchant.setPath(approach.path)
            if (merchant.path === approach.path) {
                visit.path = approach.path
            }
        }
    }

    public stop(): void {
        for (const visit of this.visits.values()) {
            this.finish(visit)
        }
    }

    private available(visit: MerchantVisit): boolean {
        const { shopper, merchant } = visit
        return (
            shopper.deathSequence === visit.shopperDeath &&
            merchant.deathSequence === visit.merchantDeath &&
            this.contact.available(shopper, merchant, visit.locationId)
        )
    }

    public begin(
        merchant: GameCharacter,
        event: NpcHeardSpeech,
        now: number
    ): void {
        const shopper = this.room.getCharacter(event.senderId)
        if (
            shopper?.controllerKind !== 'network_player' ||
            !isCityHerbCollector(merchant) ||
            event.ambiguous === true ||
            event.nearby === 'broadcast' ||
            !canConverseWithNpc(
                merchant,
                shopper,
                this.room.navigationFor(shopper),
                now,
                event.channel === 'say' ? PUBLIC_SPEECH_RADIUS : 48
            ) ||
            this.contact.refuseIfClosed(shopper)
        ) {
            return
        }
        this.scheduleVisit(shopper, merchant, now)
    }

    private scheduleVisit(
        shopper: GameCharacter,
        merchant: GameCharacter,
        now: number
    ) {
        const pending = this.visits.get(merchant.id)
        if (pending?.shopper === shopper) {
            return
        }
        if (
            pending !== undefined ||
            this.contact.servingAnother(shopper, merchant) ||
            this.room.social.exchanges.isBusy(merchant.id) ||
            this.room.social.exchanges.isBusy(shopper.id)
        ) {
            this.contact.notice(shopper, {
                ru: 'Торговля сейчас недоступна.',
                en: 'Trading is currently unavailable.',
            })
            return
        }
        const current = this.adventure.walletFor(shopper.id).dialogue
        if (current !== null && current.npcId !== merchant.id) {
            return
        }
        this.cancelFor(shopper.id)
        if (!this.contact.openIfClose(shopper, merchant, now)) {
            this.visits.set(merchant.id, {
                shopper,
                merchant,
                locationId: shopper.locationId,
                shopperDeath: shopper.deathSequence,
                merchantDeath: merchant.deathSequence,
                deadline: now + visitDuration,
                tryAt: now,
            })
        }
    }

    private finish(visit: MerchantVisit): void {
        if (visit.path !== undefined && visit.merchant.path === visit.path) {
            visit.merchant.clearPath()
        }
        this.visits.delete(visit.merchant.id)
    }
}
