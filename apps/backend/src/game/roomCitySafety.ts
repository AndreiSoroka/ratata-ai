import type { GameLocale } from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { CityCivicOffers, type CivicIssue } from './cityCivicOffers'
import { CityGuardInvestigation } from './cityGuardInvestigation'
import { availableCityGuard } from './cityGuardSight'
import type { GameRoom } from './room'

export class RoomCitySafety {
    public readonly guard: CityGuardInvestigation
    private readonly civicOffers: CityCivicOffers

    public constructor(
        room: GameRoom,
        private readonly adventure: AdventureService
    ) {
        this.guard = new CityGuardInvestigation(room)
        this.civicOffers = new CityCivicOffers(room, adventure, this.guard)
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
        }
        this.civicOffers.update(now, actors)
    }
}
