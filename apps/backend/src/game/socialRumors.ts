import type {
    KnownSocialIncident,
    SocialHistoryWorld,
    SocialIncident,
    SocialRumorEncounter,
    SocialRumorReceipt,
} from './socialHistoryTypes'
import {
    createSpokenRumor,
    encounterKey,
    hearRumor,
    isPublicCrime,
    type SocialRumorLedger,
    type SpokenRumor,
    willTellRumor,
} from './socialRumorReport'

interface CandidateReport {
    encounter: SocialRumorEncounter
    source: KnownSocialIncident
}

export class SocialRumors {
    private readonly attempted = new Map<string, 'withheld' | 'told'>()
    private readonly spoken = new Map<string, SpokenRumor>()
    private spokenAt: number | undefined

    public constructor(
        private readonly world: SocialHistoryWorld,
        private readonly ledger: SocialRumorLedger
    ) {}

    public nextEncounter(
        locationId: string,
        eligible?: (encounter: SocialRumorEncounter) => boolean
    ): SocialRumorEncounter | undefined {
        const residents = this.residentIds(locationId)
        for (const speakerId of residents) {
            for (const { encounter } of this.encountersFor(
                speakerId,
                locationId,
                residents
            )) {
                if (eligible === undefined || eligible(encounter)) {
                    return encounter
                }
            }
        }
        return undefined
    }

    public backgroundRound(
        locationId: string,
        now: number
    ): SocialRumorReceipt[] {
        const planned: CandidateReport[] = []
        const residents = this.residentIds(locationId)
        for (const speakerId of residents) {
            for (const report of this.encountersFor(
                speakerId,
                locationId,
                residents,
                (incident) => !isPublicCrime(incident)
            )) {
                planned.push(report)
                break
            }
        }
        return planned.map(({ encounter, source }) =>
            this.transmit(encounter, source, now, false)
        )
    }

    public share(
        encounter: SocialRumorEncounter,
        now: number
    ): SocialRumorReceipt {
        const source = this.ledger.knows(
            encounter.speakerId,
            encounter.incidentId
        )
        return this.transmit(encounter, source, now, true)
    }

    public overhear(
        transmissionId: string,
        listenerIds: readonly string[],
        now: number
    ): KnownSocialIncident[] {
        const rumor = this.spoken.get(transmissionId)
        if (
            rumor === undefined ||
            this.spokenAt !== now ||
            !this.canDiscuss(rumor.incident) ||
            !this.canSpeakAt(
                rumor.encounter.speakerId,
                rumor.encounter.locationId
            )
        ) {
            return []
        }
        const heard: KnownSocialIncident[] = []
        for (const listenerId of new Set(listenerIds)) {
            const entry = this.hearFromNearby(rumor, listenerId, now)
            if (entry !== undefined) {
                heard.push(entry)
            }
        }
        return heard
    }

    private residentIds(locationId: string): string[] {
        return [...new Set(this.world.residents(locationId))].sort()
    }

    private *encountersFor(
        speakerId: string,
        locationId: string,
        residentIds: readonly string[],
        include: (incident: SocialIncident) => boolean = () => true
    ): Iterable<CandidateReport> {
        if (!this.canSpeakAt(speakerId, locationId)) {
            return
        }
        for (const source of this.ledger.known(speakerId, locationId)) {
            const incident = this.rumorIncident(source.incidentId)
            if (
                !source.believed ||
                incident === undefined ||
                !include(incident) ||
                !this.canDiscuss(incident)
            ) {
                continue
            }
            for (const listenerId of residentIds) {
                const encounter = {
                    incidentId: source.incidentId,
                    locationId,
                    speakerId,
                    listenerId,
                }
                if (
                    this.canTell(encounter, source) &&
                    !this.attempted.has(encounterKey(encounter))
                ) {
                    yield { encounter, source }
                }
            }
        }
    }

    private transmit(
        encounter: SocialRumorEncounter,
        source: KnownSocialIncident | undefined,
        now: number,
        live: boolean
    ): SocialRumorReceipt {
        const transmissionId = encounterKey(encounter)
        if (this.attempted.has(transmissionId)) {
            return { status: 'already_attempted' }
        }
        const incident = this.rumorIncident(encounter.incidentId)
        if (
            incident === undefined ||
            source?.believed !== true ||
            incident.locationId !== encounter.locationId ||
            !this.canDiscuss(incident) ||
            !this.canSpeakAt(encounter.speakerId, encounter.locationId) ||
            !this.canTell(encounter, source)
        ) {
            return { status: 'unavailable' }
        }
        const relationship = this.ledger.relationship(
            encounter.speakerId,
            encounter.listenerId,
            now
        )
        const willing = willTellRumor(
            this.world,
            encounter,
            source,
            relationship,
            now
        )
        if (!willing) {
            this.attempted.set(transmissionId, 'withheld')
            return { status: 'withheld' }
        }
        return this.report(encounter, incident, source, now, live)
    }

    public report(
        encounter: SocialRumorEncounter,
        incident: SocialIncident,
        source: KnownSocialIncident,
        now: number,
        live: boolean
    ): SocialRumorReceipt {
        const transmissionId = encounterKey(encounter)
        this.attempted.set(transmissionId, 'told')
        const rumor = createSpokenRumor(encounter, incident, source)
        if (live) {
            this.rememberSpeech(transmissionId, rumor, now)
        }
        const knowledge = this.hear(rumor, encounter.listenerId, now)
        return {
            status: 'told',
            transmissionId,
            incident: { ...rumor.incident },
            knowledge,
        }
    }

    private canTell(
        encounter: SocialRumorEncounter,
        source: KnownSocialIncident
    ): boolean {
        const { speakerId, listenerId, incidentId, locationId } = encounter
        return (
            speakerId !== listenerId &&
            listenerId !== source.actorId &&
            this.ledger.acquainted(speakerId, listenerId) &&
            this.present(listenerId, locationId) &&
            this.ledger.knows(listenerId, incidentId)?.firsthand !== true
        )
    }

    private rememberSpeech(
        transmissionId: string,
        rumor: SpokenRumor,
        now: number
    ): void {
        if (this.spokenAt !== now) {
            this.spoken.clear()
            this.spokenAt = now
        }
        this.spoken.set(transmissionId, rumor)
    }

    private hearFromNearby(
        rumor: SpokenRumor,
        listenerId: string,
        now: number
    ): KnownSocialIncident | undefined {
        const encounter = { ...rumor.encounter, listenerId }
        const key = encounterKey(encounter)
        if (
            listenerId === encounter.speakerId ||
            this.attempted.get(key) === 'told' ||
            !this.present(listenerId, encounter.locationId) ||
            this.ledger.knows(listenerId, encounter.incidentId)?.firsthand ===
                true
        ) {
            return undefined
        }
        this.attempted.set(key, 'told')
        return this.hear(rumor, listenerId, now)
    }

    private hear(
        rumor: SpokenRumor,
        listenerId: string,
        now: number
    ): KnownSocialIncident {
        const relationship = this.ledger.relationship(
            listenerId,
            rumor.encounter.speakerId,
            now
        )
        const entry = hearRumor(
            this.world,
            rumor,
            listenerId,
            relationship,
            now
        )
        this.ledger.remember(listenerId, entry)
        return entry
    }

    private canDiscuss(incident: SocialIncident): boolean {
        return (
            isPublicCrime(incident) ||
            (this.present(incident.actorId, incident.locationId) &&
                this.present(incident.targetId, incident.locationId))
        )
    }

    private present(id: string, locationId: string): boolean {
        const participant = this.world.participant(id)
        return (
            participant?.available === true &&
            participant.locationId === locationId
        )
    }

    private canSpeakAt(id: string, locationId: string): boolean {
        return (
            this.present(id, locationId) &&
            this.world.participant(id)?.canSpeak === true
        )
    }

    private rumorIncident(id: string): SocialIncident | undefined {
        const incident = this.ledger.incident(id)
        return incident?.visibility === 'participants' ? undefined : incident
    }
}
