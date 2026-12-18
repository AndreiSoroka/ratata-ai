import type { GameLocale } from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { residentFoodLevel } from './cityFoodStock'
import type { CityGuardInvestigation } from './cityGuardInvestigation'
import { buildingName } from './citySafetyReports'
import { sayToListener, threatSightingSpeech } from './citySafetySpeech'
import { cityStoryDefinitions } from './cityStoryDefinitions'
import { distance } from './math'
import type { GameRoom } from './room'
import { canHearNearbySpeech, speechAvailable } from './socialSpeech'

const invitationDelayMs = 12_000

export type CivicIssue =
    | { id: string; kind: 'threat'; place?: string; observedAt: number }
    | { id: string; kind: 'food'; level: 'low' | 'empty' }
    | { id: string; kind: 'worker'; workerName: string; locationName: string }

interface FoodShortage {
    id: string
    reachedEmpty: boolean
    level: 'low' | 'empty'
    heard: WeakSet<GameCharacter>
}

export class CityCivicOffers {
    private readonly shortages = new Map<string, FoodShortage>()
    private readonly offers = new WeakMap<GameCharacter, Set<string>>()
    private readonly nextInvitations = new WeakMap<GameCharacter, number>()
    private nextShortage = 0

    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService,
        private readonly guard: CityGuardInvestigation
    ) {}

    public update(now: number, actors: readonly GameCharacter[]): void {
        this.updateShortages()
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
            !this.room.social.workerPayouts.controls(coordinator) &&
            !this.room.scenarios.busy(coordinator.id) &&
            !this.room.social.exchanges.isBusy(coordinator.id) &&
            !this.room.social.npcSpeech.turns.hasPendingFor(coordinator)
        )
    }

    private inviteNearest(coordinator: GameCharacter, now: number): void {
        if (this.issue(coordinator, now) === undefined) {
            return
        }
        const navigation = this.room.navigationFor(coordinator)
        const listeners = this.room
            .charactersFor(coordinator)
            .filter(
                (actor) =>
                    actor.controllerKind === 'network_player' &&
                    actor.connected &&
                    canHearNearbySpeech(actor, coordinator, navigation, now)
            )
            .sort(
                (a, b) =>
                    distance(a.position, coordinator.position) -
                    distance(b.position, coordinator.position)
            )
        for (const listener of listeners) {
            if (this.inviteHelp(coordinator, listener, listeners, now)) {
                this.nextInvitations.set(coordinator, now + invitationDelayMs)
                return
            }
        }
    }

    private updateShortages(): void {
        for (const { cityId } of cityStoryDefinitions) {
            const level = residentFoodLevel(
                this.adventure.economy.residentFoodPortions(cityId)
            )
            if (level === 'sufficient') {
                this.shortages.delete(cityId)
                continue
            }
            const shortage = this.shortages.get(cityId)
            if (shortage === undefined) {
                this.shortages.set(cityId, {
                    id: `food:${cityId}:${String(++this.nextShortage)}`,
                    reachedEmpty: level === 'empty',
                    level,
                    heard: new WeakSet(),
                })
            } else {
                shortage.level = level
                if (!shortage.reachedEmpty && level === 'empty') {
                    shortage.heard = new WeakSet()
                    shortage.reachedEmpty = true
                }
            }
        }
    }

    public issue(
        coordinator: GameCharacter,
        now: number,
        locale: GameLocale = 'ru',
        listener?: GameCharacter
    ): CivicIssue | undefined {
        const cityId = coordinator.locationId
        if (
            this.adventure.cities.definition(cityId)?.issuerId !==
            coordinator.id
        ) {
            return undefined
        }
        const offered =
            listener === undefined ? undefined : this.offers.get(listener)
        const unoffered = (id: string) => offered?.has(id) !== true
        const threat = this.guard.sightings.recent(cityId, now)
        if (threat !== undefined && unoffered(threat.id)) {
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
        const food = this.foodIssue(cityId, listener)
        if (food !== undefined) {
            return food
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

    private foodIssue(
        cityId: string,
        listener?: GameCharacter
    ): CivicIssue | undefined {
        const shortage = this.shortages.get(cityId)
        if (
            shortage === undefined ||
            (listener !== undefined && shortage.heard.has(listener)) ||
            (shortage.level !== 'empty' && shortage.reachedEmpty)
        ) {
            return undefined
        }
        const id = `${shortage.id}:${shortage.level}`
        return { kind: 'food', id, level: shortage.level }
    }

    private inviteHelp(
        coordinator: GameCharacter,
        listener: GameCharacter,
        listeners: readonly GameCharacter[],
        now: number
    ): boolean {
        const locale = this.room.localeFor(listener.id)
        const issue = this.issue(coordinator, now, locale, listener)
        if (issue === undefined) {
            return false
        }
        let audience: Set<string> | undefined
        if (issue.kind === 'food') {
            const shortage = this.shortages.get(coordinator.locationId)
            if (shortage === undefined) {
                return false
            }
            audience = new Set()
            for (const actor of listeners) {
                if (!shortage.heard.has(actor)) {
                    shortage.heard.add(actor)
                    audience.add(actor.id)
                }
            }
        } else {
            this.rememberOffer(listener, issue.id)
        }
        sayToListener(
            this.room,
            coordinator,
            listener,
            helpInvitation(issue, locale),
            locale,
            audience
        )
        return true
    }

    private rememberOffer(listener: GameCharacter, issueId: string): void {
        const offered = this.offers.get(listener) ?? new Set<string>()
        offered.add(issueId)
        if (offered.size > 64) {
            const oldest = offered.values().next()
            if (oldest.done === false) {
                offered.delete(oldest.value)
            }
        }
        this.offers.set(listener, offered)
    }
}

function helpInvitation(issue: CivicIssue, locale: GameLocale): string {
    switch (issue.kind) {
        case 'food':
            if (issue.level === 'low') {
                return locale === 'ru'
                    ? 'Еда заканчивается. На складе осталось мало припасов для жителей. Можешь помочь?'
                    : 'Food in the warehouse is running low. Can you help with supplies for the residents?'
            }
            return locale === 'ru'
                ? 'Еда закончилась. Хочешь помочь с припасами? Если у тебя есть лишняя еда, поделись ею с голодными.'
                : 'The warehouse has run out of food. Would you like to help? If you have any food to spare, share it with someone who is hungry.'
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
