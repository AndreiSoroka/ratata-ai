import {
    type GameLocale,
    PUBLIC_SPEECH_RADIUS,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { CityCivicOffers, type CivicIssue } from './cityCivicOffers'
import { CityGuardInvestigation } from './cityGuardInvestigation'
import { availableCityGuard } from './cityGuardSight'
import {
    continuesThreatReport,
    reportedCityBuilding,
    reportsInsideBuilding,
    reportsSkeleton,
} from './citySafetyReports'
import { sayToListener } from './citySafetySpeech'
import type { GameRoom } from './room'
import type { NpcHeardSpeech } from './roomNpcConversations'
import { canConverseWithNpc, canHearNearbySpeech } from './socialSpeech'

const reportLifetimeMs = 30_000

export class RoomCitySafety {
    private readonly pendingReports = new WeakMap<
        GameCharacter,
        { coordinator: GameCharacter; at: number; deathSequence: number }
    >()
    public readonly guard: CityGuardInvestigation
    private readonly civicOffers: CityCivicOffers
    private readonly outcomes = new WeakMap<
        GameCharacter,
        {
            coordinator: GameCharacter
            deathSequence: number
            until: number
            delivered: boolean
            privateReply: boolean
        }
    >()

    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService
    ) {
        this.guard = new CityGuardInvestigation(room)
        this.civicOffers = new CityCivicOffers(room, adventure, this.guard)
    }

    public heard(
        reporter: GameCharacter,
        coordinator: GameCharacter,
        event: NpcHeardSpeech,
        locale: GameLocale
    ): string | undefined {
        if (!this.hearsReport(reporter, coordinator, event)) {
            return undefined
        }
        const { deathSequence } = reporter
        const report = reportsSkeleton(event.text)
        if (
            !report &&
            !this.hasPendingReport(reporter, coordinator, event.at)
        ) {
            return undefined
        }
        const place = reportedCityBuilding(
            event,
            this.room.navigationFor(coordinator).grid.buildings ?? []
        )
        if (
            !report &&
            !continuesThreatReport(event.text, place !== undefined)
        ) {
            return undefined
        }
        if (place === undefined) {
            this.pendingReports.set(reporter, {
                coordinator,
                at: event.at,
                deathSequence,
            })
            return locale === 'ru'
                ? 'Где именно ты видел скелета? Назови здание или другой ориентир. Я передам предупреждение страже.'
                : 'Where exactly did you see the skeleton? Name a building or a landmark so I can tell the guard.'
        }
        this.pendingReports.delete(reporter)
        const point = reportsInsideBuilding(event.text)
            ? place.interior
            : place.entry
        const result = this.guard.start(
            coordinator,
            place,
            point,
            event.at,
            (delivered) => {
                this.outcomes.set(reporter, {
                    coordinator,
                    deathSequence,
                    until: this.room.gameplayNow() + 120_000,
                    delivered,
                    privateReply: event.channel === 'whisper',
                })
            }
        )
        return reportReply(result, locale)
    }

    private hasPendingReport(
        reporter: GameCharacter,
        coordinator: GameCharacter,
        now: number
    ): boolean {
        const earlier = this.pendingReports.get(reporter)
        return (
            earlier?.coordinator === coordinator &&
            earlier.deathSequence === reporter.deathSequence &&
            now - earlier.at < reportLifetimeMs
        )
    }

    private hearsReport(
        reporter: GameCharacter,
        coordinator: GameCharacter,
        event: NpcHeardSpeech
    ): boolean {
        return (
            event.system !== true &&
            reporter.controllerKind === 'network_player' &&
            this.adventure.cities.definition(coordinator.locationId)
                ?.issuerId === coordinator.id &&
            coordinator.soul.controlSource !== 'human' &&
            canConverseWithNpc(
                reporter,
                coordinator,
                this.room.navigationFor(coordinator),
                event.at,
                event.channel === 'say' ? PUBLIC_SPEECH_RADIUS : 48
            )
        )
    }

    public issue(
        coordinator: GameCharacter,
        now: number,
        locale?: GameLocale
    ): CivicIssue | undefined {
        return this.civicOffers.issue(coordinator, now, locale)
    }

    public update(now: number, actors: readonly GameCharacter[]): void {
        this.guard.update(now)
        for (const actor of actors) {
            if (
                availableCityGuard(actor) &&
                !this.guard.handles(actor) &&
                this.adventure.cities.definition(actor.locationId) !== undefined
            ) {
                this.guard.sightings.observeAtPost(actor, now)
            }
            this.deliverOutcome(actor, now)
        }
        this.civicOffers.update(now, actors)
    }

    private deliverOutcome(actor: GameCharacter, now: number): void {
        const outcome = this.outcomes.get(actor)
        if (outcome === undefined) {
            return
        }
        const { coordinator, until, deathSequence, delivered, privateReply } =
            outcome
        if (now >= until || actor.deathSequence !== deathSequence) {
            this.outcomes.delete(actor)
            return
        }
        if (
            !canHearNearbySpeech(
                actor,
                coordinator,
                this.room.navigationFor(coordinator),
                now,
                privateReply ? 48 : PUBLIC_SPEECH_RADIUS
            )
        ) {
            return
        }
        const locale = this.room.localeFor(actor.id)
        const text = deliveryReply(delivered, locale)
        if (privateReply) {
            const sent = this.room.social.whispers.send(
                coordinator,
                actor,
                text,
                now,
                {
                    language: locale,
                    keepOriginalForRecipient: true,
                }
            )
            if (!sent) {
                return
            }
        } else {
            sayToListener(this.room, coordinator, actor, text, locale)
        }
        this.outcomes.delete(actor)
    }
}

function reportReply(
    result: ReturnType<CityGuardInvestigation['start']>,
    locale: GameLocale
): string {
    switch (result) {
        case 'busy':
            return locale === 'ru'
                ? 'Сначала нужно закончить с предыдущим сообщением. Пока держись подальше от опасного места.'
                : 'We’re still handling a previous report. Keep away from the dangerous spot for now.'
        case 'duplicate':
            return locale === 'ru'
                ? 'Стражница уже получила сообщение об этом месте. Я не знаю, остался ли там скелет.'
                : 'The guard already received a report about that place. I don’t know whether the skeleton is still there.'
        case 'unavailable':
            return locale === 'ru'
                ? 'Спасибо за предупреждение. Сейчас нет стражника, которому я могу передать его. Не ходи туда один.'
                : 'Thank you for the warning. There’s no guard I can pass it to right now. Don’t go there alone.'
        case 'scheduled':
            return locale === 'ru'
                ? 'Спасибо, я подойду к стражнице и передам предупреждение. Если захочешь помочь, держись на безопасном расстоянии.'
                : 'Thanks. I’ll go to the guard and pass on your warning. If you want to help, keep a safe distance.'
    }
}

function deliveryReply(delivered: boolean, locale: GameLocale): string {
    if (delivered) {
        return locale === 'ru'
            ? 'Стражница получила твоё предупреждение и проверит указанное место.'
            : 'The guard received your warning and will check the place you reported.'
    }
    return locale === 'ru'
        ? 'До стражницы добраться не удалось. Держись подальше от опасного места.'
        : 'I could not reach the guard. Keep away from the dangerous spot.'
}
