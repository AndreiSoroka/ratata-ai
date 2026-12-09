import type { GameLocale } from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import type { CityGuardInvestigation } from './cityGuardInvestigation'
import { buildingName } from './citySafetyReports'
import { sayToListener, threatSightingSpeech } from './citySafetySpeech'
import { isCityResident } from './deathCause'
import { distance } from './math'
import type { GameRoom } from './room'
import { canHearNearbySpeech, speechAvailable } from './socialSpeech'

const sightingLifetimeMs = 120_000
const invitationDelayMs = 12_000

export type CivicIssue =
    | { id: string; kind: 'threat'; place?: string; observedAt: number }
    | { id: string; kind: 'food' }
    | { id: string; kind: 'worker'; workerName: string; locationName: string }

export class CityCivicOffers {
    private readonly shortages = new Map<string, string>()
    private readonly offers = new WeakMap<GameCharacter, Set<string>>()
    private readonly nextInvitations = new WeakMap<GameCharacter, number>()
    private nextShortage = 0

    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService,
        private readonly guard: CityGuardInvestigation
    ) {}

    public update(now: number, actors: readonly GameCharacter[]): void {
        this.updateShortages(actors)
        if (!this.room.allowsAutonomousNpcAi()) {
            return
        }
        for (const coordinator of actors) {
            if (this.canInvite(coordinator, now)) {
                this.inviteNearest(coordinator, now)
            }
        }
    }

    private canInvite(coordinator: GameCharacter, now: number): boolean {
        return (
            this.adventure.cities.definition(coordinator.locationId)
                ?.issuerId === coordinator.id &&
            coordinator.soul.controlSource === 'script' &&
            speechAvailable(coordinator) &&
            (this.nextInvitations.get(coordinator) ?? 0) <= now &&
            !coordinator.isActionLocked(now) &&
            !this.guard.handles(coordinator) &&
            !this.room.scenarios.busy(coordinator.id) &&
            !this.room.social.exchanges.isBusy(coordinator.id) &&
            !this.room.social.npcSpeech.turns.hasPendingFor(coordinator)
        )
    }

    private inviteNearest(coordinator: GameCharacter, now: number): void {
        if (this.issue(coordinator, now) === undefined) {
            return
        }
        const listeners = this.room
            .charactersFor(coordinator)
            .filter(
                (actor) =>
                    actor.controllerKind === 'network_player' && actor.connected
            )
            .sort(
                (a, b) =>
                    distance(a.position, coordinator.position) -
                    distance(b.position, coordinator.position)
            )
        for (const listener of listeners) {
            if (this.inviteHelp(coordinator, listener, now)) {
                this.nextInvitations.set(coordinator, now + invitationDelayMs)
                return
            }
        }
    }

    private updateShortages(actors: Iterable<GameCharacter>): void {
        const hungryCities = new Set<string>()
        for (const actor of actors) {
            if (
                this.adventure.cities.definition(actor.locationId) !==
                    undefined &&
                isCityResident(actor) &&
                satietyNeedsFood(actor)
            ) {
                hungryCities.add(actor.locationId)
            }
        }
        for (const cityId of this.shortages.keys()) {
            if (
                !hungryCities.has(cityId) ||
                this.adventure.economy.hasResidentFood(cityId)
            ) {
                this.shortages.delete(cityId)
            }
        }
        for (const cityId of hungryCities) {
            if (
                !this.shortages.has(cityId) &&
                !this.adventure.economy.hasResidentFood(cityId)
            ) {
                this.shortages.set(
                    cityId,
                    `food:${cityId}:${String(++this.nextShortage)}`
                )
            }
        }
    }

    public issue(
        coordinator: GameCharacter,
        now: number,
        locale: GameLocale = 'ru',
        offered?: ReadonlySet<string>
    ): CivicIssue | undefined {
        const cityId = coordinator.locationId
        if (
            this.adventure.cities.definition(cityId)?.issuerId !==
            coordinator.id
        ) {
            return undefined
        }
        const unoffered = (id: string) => offered?.has(id) !== true
        const threat = this.guard.sightings.get(cityId)
        if (
            threat !== undefined &&
            unoffered(threat.id) &&
            now - threat.observedAt < sightingLifetimeMs
        ) {
            const { id, place, observedAt } = threat
            return {
                kind: 'threat',
                id,
                ...(place === undefined
                    ? {}
                    : { place: buildingName(place, locale) }),
                observedAt,
            }
        }
        const shortage = this.shortages.get(cityId)
        if (
            shortage !== undefined &&
            unoffered(shortage) &&
            !this.adventure.economy.hasResidentFood(cityId)
        ) {
            return { kind: 'food', id: shortage }
        }
        const worker = this.room.workerRequests
            .list(cityId)
            .find(
                ({ id, stage }) =>
                    unoffered(id) &&
                    stage !== 'completed' &&
                    stage !== 'cancelled'
            )
        if (worker !== undefined) {
            const { id, workerName, locationName } = worker
            return { kind: 'worker', id, workerName, locationName }
        }
        return undefined
    }

    private inviteHelp(
        coordinator: GameCharacter,
        listener: GameCharacter,
        now: number
    ): boolean {
        const locale = this.room.localeFor(listener.id)
        const offered = this.offers.get(listener) ?? new Set<string>()
        const issue = this.issue(coordinator, now, locale, offered)
        if (
            issue === undefined ||
            this.guard.handles(coordinator) ||
            !canHearNearbySpeech(
                listener,
                coordinator,
                this.room.navigationFor(coordinator),
                now
            )
        ) {
            return false
        }
        offered.add(issue.id)
        if (offered.size > 64) {
            const oldest = offered.values().next()
            if (oldest.done === false) {
                offered.delete(oldest.value)
            }
        }
        this.offers.set(listener, offered)
        sayToListener(
            this.room,
            coordinator,
            listener,
            helpInvitation(issue, locale),
            locale
        )
        return true
    }
}

function helpInvitation(issue: CivicIssue, locale: GameLocale): string {
    switch (issue.kind) {
        case 'food':
            return locale === 'ru'
                ? 'На складе нет еды для голодных жителей. Хочешь помочь с припасами? Если у тебя есть лишняя еда, поделись ею с голодными.'
                : 'The warehouse has no food for hungry residents. Would you like to help? If you have any food to spare, share it with someone who is hungry.'
        case 'threat':
            return locale === 'ru'
                ? `${threatSightingSpeech(issue.place, locale)}. Хочешь помочь? Предупреди путников и держись от скелета подальше.`
                : `${threatSightingSpeech(issue.place, locale)}. Would you help warn travelers to keep clear of the skeleton?`
        case 'worker':
            return locale === 'ru'
                ? `${issue.workerName} обратился за помощью. Хочешь узнать об этом обращении?`
                : `${issue.workerName} asked for help. Would you like to hear about the request?`
    }
}
