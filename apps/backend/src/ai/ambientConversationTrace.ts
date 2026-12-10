import type { GameCharacter } from '../game/character'
import type { NpcTurnTrace } from './adminTurnTrace'
import { peekMemoryForCharacter } from './characterMinds'

/** Correlate only the published speech receipts. Never copy chat or the interrupting message. */
export class AmbientConversationTrace {
    private spoken = 0
    private heard = 0

    public constructor(
        private readonly trace: NpcTurnTrace,
        private readonly total: number
    ) {}

    public published(listener: GameCharacter, receiptId: string): void {
        const heard =
            peekMemoryForCharacter(listener)?.hasMessage(receiptId) === true
        this.spoken++
        if (heard) {
            this.heard++
        }
        this.trace.event(
            heard ? 'speech_delivered' : 'speech_undelivered',
            'started',
            `Реплика ${String(this.spoken)} из ${String(this.total)}.`,
            receiptId,
            'speak'
        )
    }

    public finish(): void {
        const status =
            this.spoken < this.total
                ? 'cancelled'
                : this.heard === this.total
                  ? 'completed'
                  : 'failed'
        this.trace.event(
            'action_' + status,
            status,
            `Прозвучало ${String(this.spoken)} из ${String(this.total)} реплик. Собеседник услышал ${String(this.heard)}.`,
            null,
            'speak'
        )
    }
}
