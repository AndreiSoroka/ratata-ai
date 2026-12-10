import type { GameCharacter } from '../game/character'
import type { GameRoom } from '../game/room'
import type { BusyResident } from '../game/roomRumorMeetings'
import {
    type NpcAmbientMemoryContext,
    type NpcAmbientMemoryReply,
    parseAmbientMemory,
} from './ambientConversationProtocol'
import {
    type AmbientPair,
    publicResident,
    sameLife,
} from './ambientConversationResidents'
import type { CharacterMemory } from './characterMemory'
import type { MemoryMessage } from './characterMemoryTypes'
import { memoryForCharacter } from './characterMinds'

const recallLifetimeMs = 60_000
export interface AmbientRecallRequest {
    kind: 'memory'
    actorIds: readonly [string, string]
    context: NpcAmbientMemoryContext
}

interface Recall {
    listener: GameCharacter
    listenerDeath: number
    partner: GameCharacter
    mind: CharacterMemory
    retirementRevision: number
    basis: NonNullable<ReturnType<CharacterMemory['person']>>
    lines: MemoryMessage[]
    work: AmbientRecallRequest
    state: 'queued' | 'running' | 'complete'
    reply?: NpcAmbientMemoryReply
    expiresAt: number
}

export class AmbientConversationMemory {
    private jobs: Recall[] = []

    public constructor(private readonly room: Pick<GameRoom, 'getCharacter'>) {}

    public get pending(): boolean {
        return this.jobs.length > 0
    }

    public prepare(
        pair: AmbientPair,
        heard: readonly [string[], string[]],
        wall: number
    ): void {
        this.add(pair, 0, heard[0], wall)
        this.add(pair, 1, heard[1], wall)
    }

    public peek(
        wall: number,
        busy: BusyResident
    ): AmbientRecallRequest | undefined {
        return this.jobs.find(
            (job) => job.state === 'queued' && this.available(job, wall, busy)
        )?.work
    }

    public start(work: AmbientRecallRequest): void {
        const job = this.find(work)
        if (job?.state === 'queued') {
            job.state = 'running'
        }
    }

    public valid(work: AmbientRecallRequest, wall: number): boolean {
        const job = this.find(work)
        return job !== undefined && this.fresh(job, wall)
    }

    public complete(work: AmbientRecallRequest, result: unknown): boolean {
        const job = this.find(work)
        if (job?.state !== 'running') {
            return false
        }
        job.state = 'complete'
        try {
            job.reply = parseAmbientMemory(result, job.lines.length)
            return true
        } catch {
            // Keep the existing summary and the attributed raw lines.
            return false
        }
    }

    public interrupt(work: AmbientRecallRequest): void {
        this.jobs = this.jobs.filter((job) => job.work !== work)
    }

    public advance(wall: number, busy: BusyResident): void {
        this.jobs = this.jobs.filter((job) => {
            if (!this.fresh(job, wall)) {
                return false
            }
            if (job.state !== 'complete' || busy(job.listener)) {
                return true
            }
            this.commit(job)
            return false
        })
    }

    public clear(): void {
        this.jobs = []
    }

    private add(
        pair: AmbientPair,
        index: 0 | 1,
        lineIds: string[],
        wall: number
    ): void {
        if (lineIds.length === 0) {
            return
        }
        const listener = pair.actors[index]
        const partner = pair.actors[index === 0 ? 1 : 0]
        const mind = memoryForCharacter(listener)
        const basis = mind.person(partner.id)
        const lines = heardLines(mind, listener, partner, lineIds)
        if (basis === null || lines.length === 0) {
            return
        }
        this.jobs.push({
            listener,
            listenerDeath: pair.deaths[index],
            partner,
            mind,
            retirementRevision: mind.retirementRevision,
            basis,
            lines,
            work: {
                kind: 'memory',
                actorIds: [listener.id, partner.id],
                context: {
                    actorId: listener.id,
                    owner: publicResident(listener),
                    partnerName: partner.nickname,
                    previousSummary: basis.summary,
                    lines: lines.map(({ text }) => ({ text })),
                },
            },
            state: 'queued',
            expiresAt: wall + recallLifetimeMs,
        })
    }

    private commit(job: Recall): void {
        const reply = job.reply
        const last = job.lines.at(-1)
        if (last === undefined || reply?.summary == null) {
            return
        }
        const cited = reply.sourceIndexes.flatMap((index) => {
            const line = job.lines[index]
            return line === undefined ? [] : [line.id]
        })
        const existing = job.basis.sourceMessageIds.filter(
            (id) => !cited.includes(id) && job.mind.hasMessage(id)
        )
        job.mind.updatePerson(
            {
                personId: job.partner.id,
                throughMessageId: last.id,
                text: reply.summary,
                sourceMessageIds: [...existing, ...cited].slice(-40),
            },
            job.partner.id
        )
    }

    private available(job: Recall, wall: number, busy: BusyResident): boolean {
        return this.fresh(job, wall) && !busy(job.listener)
    }

    private fresh(job: Recall, wall: number): boolean {
        if (
            job.expiresAt <= wall ||
            !sameLife(this.room, job.listener, job.listenerDeath) ||
            this.room.getCharacter(job.partner.id) !== job.partner ||
            job.mind.retirementRevision !== job.retirementRevision
        ) {
            return false
        }
        const current = job.mind.person(job.partner.id)
        return (
            current?.status !== 'archived' &&
            current?.through === job.basis.through &&
            current.summary === job.basis.summary
        )
    }

    private find(work: AmbientRecallRequest): Recall | undefined {
        return this.jobs.find((job) => job.work === work)
    }
}

function heardLines(
    mind: CharacterMemory,
    listener: GameCharacter,
    partner: GameCharacter,
    lineIds: string[]
): MemoryMessage[] {
    const ids = new Set(lineIds.filter((id) => mind.hasMessage(id)))
    const entries = mind.entries()
    const result: MemoryMessage[] = []
    for (let index = entries.length - 1; index >= 0 && ids.size > 0; index--) {
        const entry = entries[index]
        if (
            entry === undefined ||
            !ids.delete(entry.id) ||
            entry.senderId !== partner.id ||
            entry.conversationPartnerId !== listener.id
        ) {
            continue
        }
        result.push(entry)
    }
    return result.reverse()
}
