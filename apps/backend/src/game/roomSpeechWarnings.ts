import type { GameCharacter } from './character'
import type { GameRoom } from './room'
import type { NpcHeardSpeech } from './roomNpcConversations'

const receiptLifetimeMs = 60_000

interface PendingWarning {
    actor: GameCharacter
    event: NpcHeardSpeech
    expiresAt: number
}

/** A superseding physical reaction cancels a pending verbal warning. */
export class RoomSpeechWarnings {
    private readonly pending = new Map<string, PendingWarning>()
    private readonly settled = new Map<
        string,
        { actor: GameCharacter; until: number }
    >()

    public constructor(
        private readonly room: GameRoom,
        private readonly hasPhysicalReaction: (
            actor: GameCharacter,
            now: number
        ) => boolean
    ) {}

    public respond(
        actor: GameCharacter,
        event: NpcHeardSpeech,
        model: boolean
    ): void {
        if (!model) {
            return
        }
        const realNow = this.room.realNow()
        const pending = { actor, event, expiresAt: realNow + receiptLifetimeMs }
        const id = key(actor, event)
        if (this.hasPhysicalReaction(actor, event.at)) {
            this.finish(id, pending, realNow, event.at)
        } else {
            this.pending.set(id, pending)
        }
    }

    public bindTurn(actor: GameCharacter, event: NpcHeardSpeech): void {
        const pending = this.pending.get(key(actor, event))
        if (pending?.actor === actor) {
            pending.event = event
        }
    }

    public settle(actor: GameCharacter, event: NpcHeardSpeech): void {
        const id = key(actor, event)
        const pending = this.pending.get(id)
        if (pending?.actor === actor) {
            this.pending.delete(id)
            this.settled.set(id, {
                actor,
                until: this.room.realNow() + receiptLifetimeMs,
            })
        }
    }

    public isSettled(actor: GameCharacter, event: NpcHeardSpeech): boolean {
        return this.settled.get(key(actor, event))?.actor === actor
    }

    public suppressModelReply(
        actor: GameCharacter,
        event: NpcHeardSpeech,
        now: number
    ): boolean {
        if (this.isSettled(actor, event)) {
            return true
        }
        const id = key(actor, event)
        const pending = this.pending.get(id)
        if (pending?.actor !== actor) {
            return false
        }
        if (this.hasPhysicalReaction(actor, now)) {
            this.finish(id, pending, this.room.realNow(), now)
            return true
        }
        return false
    }

    public cancelFor(actor: GameCharacter, now: number): void {
        for (const [id, pending] of this.pending) {
            if (pending.actor === actor) {
                this.finish(id, pending, this.room.realNow(), now)
            }
        }
    }

    public advance(realNow: number, gameNow: number): void {
        for (const [id, receipt] of this.settled) {
            if (receipt.until <= realNow) {
                this.settled.delete(id)
            }
        }
        for (const [id, pending] of this.pending) {
            if (this.hasPhysicalReaction(pending.actor, gameNow)) {
                this.finish(id, pending, realNow, gameNow)
            } else if (realNow >= pending.expiresAt) {
                this.finish(id, pending, realNow, gameNow)
            }
        }
    }

    private finish(
        id: string,
        pending: PendingWarning,
        realNow: number,
        gameNow: number
    ): void {
        this.pending.delete(id)
        this.settled.set(id, {
            actor: pending.actor,
            until: realNow + receiptLifetimeMs,
        })
        if (pending.event.conversationId !== undefined) {
            this.room.social.npcSpeech.turns.reply(
                pending.actor,
                pending.event,
                '',
                gameNow
            )
        }
    }
}

function key(actor: GameCharacter, event: NpcHeardSpeech): string {
    return JSON.stringify([actor.id, event.id])
}
