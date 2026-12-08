import type {
    SocialHistoryWorld,
    SocialIncident,
    SocialRumorReceipt,
} from './socialHistoryTypes'
import { SocialRumorClock } from './socialRumorClock'
import { isPublicCrime, type SocialRumorLedger } from './socialRumorReport'
import type { SocialRumors } from './socialRumors'

export class SocialRumorBackground {
    private readonly clock = new SocialRumorClock()
    private readonly pending = new Map<string, Map<SocialIncident, number>>()

    public constructor(
        private readonly world: SocialHistoryWorld,
        private readonly ledger: SocialRumorLedger,
        private readonly rumors: SocialRumors,
        private readonly realNow?: () => number
    ) {}

    public register(incident: SocialIncident): void {
        if (!isPublicCrime(incident)) {
            return
        }
        const pending =
            this.pending.get(incident.locationId) ??
            new Map<SocialIncident, number>()
        pending.set(incident, this.realNow?.() ?? incident.at)
        this.pending.set(incident.locationId, pending)
    }

    public advance(
        locationId: string,
        occupied: boolean,
        realNow: number,
        gameNow: number
    ): SocialRumorReceipt[] | undefined {
        const { ordinaryRound, crimesRegisteredThrough } = this.clock.advance(
            locationId,
            occupied,
            realNow
        )
        const reports =
            crimesRegisteredThrough === undefined
                ? []
                : this.shareDueCrimes(
                      locationId,
                      crimesRegisteredThrough,
                      gameNow
                  )
        if (ordinaryRound) {
            reports.push(...this.rumors.backgroundRound(locationId, gameNow))
        }
        return ordinaryRound || reports.length > 0 ? reports : undefined
    }

    private shareDueCrimes(
        locationId: string,
        registeredThrough: number,
        now: number
    ): SocialRumorReceipt[] {
        const pending = this.pending.get(locationId)
        if (pending === undefined) {
            return []
        }
        const reports: SocialRumorReceipt[] = []
        for (const [incident, registeredAt] of pending) {
            if (registeredAt > registeredThrough) {
                continue
            }
            const shared = this.shareCrime(incident, now)
            if (shared !== undefined) {
                pending.delete(incident)
                reports.push(...shared)
            }
        }
        if (pending.size === 0) {
            this.pending.delete(locationId)
        }
        return reports
    }

    private shareCrime(
        incident: SocialIncident,
        now: number
    ): SocialRumorReceipt[] | undefined {
        const { actorId, id: incidentId, locationId } = incident
        const locals = [...new Set(this.world.residents(locationId))]
            .sort()
            .flatMap((id) => {
                const resident = this.world.participant(id)
                return id !== actorId &&
                    resident?.available === true &&
                    resident.locationId === locationId
                    ? [resident]
                    : []
            })
        const origin = locals
            .flatMap(({ id: speakerId, canSpeak }) => {
                const source = this.ledger.knows(speakerId, incidentId)
                return canSpeak && source?.believed === true
                    ? [{ speakerId, source }]
                    : []
            })
            .sort((left, right) => {
                if (left.source.firsthand !== right.source.firsthand) {
                    return left.source.firsthand ? -1 : 1
                }
                return right.source.confidence - left.source.confidence
            })[0]
        if (origin === undefined) {
            return undefined
        }
        return locals.flatMap(({ id: listenerId }) =>
            this.ledger.knows(listenerId, incidentId) !== undefined
                ? []
                : [
                      this.rumors.report(
                          {
                              incidentId,
                              locationId,
                              speakerId: origin.speakerId,
                              listenerId,
                          },
                          incident,
                          origin.source,
                          now,
                          false
                      ),
                  ]
        )
    }
}
