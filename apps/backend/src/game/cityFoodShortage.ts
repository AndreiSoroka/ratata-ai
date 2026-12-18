import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { isCityResident } from './deathCause'
import { firstFreshFood } from './foodRecovery'
import { npcModelRole } from './npcRoster'

const shortageDelayMs = 30_000

export class CityFoodShortage {
    private emptySince: number | undefined
    public active = false

    public update(
        actors: Iterable<GameCharacter>,
        portions: number,
        now: number,
        realNow: number
    ): void {
        this.emptySince = portions === 0 ? (this.emptySince ?? now) : undefined
        if (!this.active && this.emptySince === undefined) {
            return
        }
        let hungry = 0
        let critical = false
        for (const actor of actors) {
            if (needsTownFood(actor, realNow)) {
                hungry += 1
                critical ||= satietyNeedsFood(actor, 15)
            }
        }
        // A single donation does not call everyone back while other residents still need food.
        this.active = this.active
            ? hungry > portions
            : critical ||
              (hungry >= 2 && now - (this.emptySince ?? now) >= shortageDelayMs)
    }
}

function needsTownFood(actor: GameCharacter, realNow: number): boolean {
    return (
        actor.locationId === CENTER_LOCATION_ID &&
        isCityResident(actor) &&
        satietyNeedsFood(actor, 35) &&
        firstFreshFood(actor.inventory, realNow) === undefined
    )
}

export function residentForager(actor: GameCharacter): boolean {
    return (
        actor.locationId === CENTER_LOCATION_ID &&
        actor.alive &&
        isCityResident(actor) &&
        npcModelRole(actor.id) !== undefined &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired')
    )
}

export function canForage(actor: GameCharacter): boolean {
    return (
        residentForager(actor) &&
        actor.soul.controlSource === 'script' &&
        actor.soul.companion?.leaderId == null
    )
}
