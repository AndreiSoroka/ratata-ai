import { createHash } from 'node:crypto'

const minimumDelayMs = 180_000
const maximumDelayMs = 300_000
const cityCrimeRumorDelayMs = 300_000

interface RumorClockState {
    sequence: number
    dueAt?: number
    vacantSince?: number
}

export class SocialRumorClock {
    private readonly locations = new Map<string, RumorClockState>()

    public advance(
        locationId: string,
        occupied: boolean,
        realNow: number
    ): { ordinaryRound: boolean; crimesRegisteredThrough?: number } {
        const state = this.locations.get(locationId) ?? { sequence: 0 }
        this.locations.set(locationId, state)
        if (!occupied) {
            state.vacantSince ??= realNow
        }
        const crimesRegisteredThrough = realNow - cityCrimeRumorDelayMs
        const crimeRound =
            state.vacantSince !== undefined &&
            state.vacantSince <= crimesRegisteredThrough
                ? { crimesRegisteredThrough }
                : {}
        if (occupied) {
            delete state.dueAt
            delete state.vacantSince
            return { ordinaryRound: false, ...crimeRound }
        }
        if (state.dueAt !== undefined && realNow < state.dueAt) {
            return { ordinaryRound: false, ...crimeRound }
        }
        const due = state.dueAt !== undefined
        const roll = socialRoll('round', locationId, String(++state.sequence))
        state.dueAt =
            realNow +
            minimumDelayMs +
            Math.floor(roll * (maximumDelayMs - minimumDelayMs + 1))
        return { ordinaryRound: due, ...crimeRound }
    }
}

export function socialRoll(...parts: string[]): number {
    return (
        createHash('sha256')
            .update(JSON.stringify(parts))
            .digest()
            .readUInt32BE(0) /
        2 ** 32
    )
}
