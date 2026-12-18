import type {
    CityStateSnapshot,
    MarketRow,
    WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from '../game/adventure'
import type { GameCharacter } from '../game/character'
import { satietyNeedsFood } from '../game/characterHunger'
import { residentFoodLevel } from '../game/cityFoodStock'
import { buildingName } from '../game/citySafetyReports'
import type { CityWorldState } from '../game/cityWorldState'
import { isCityResident } from '../game/deathCause'
import type { GameRoom } from '../game/room'

/** Story fixtures can supply just the public part of a city. */
export interface CityStatusSource {
    adventureForWorkers?: () => Partial<
        Pick<
            AdventureService,
            'cities' | 'economy' | 'authoredStoryDraft' | 'storyOfferError'
        >
    >
    charactersFor?: GameRoom['charactersFor']
    workerRequests?: Pick<GameRoom['workerRequests'], 'list'>
    social?: { citySafety?: Pick<GameRoom['social']['citySafety'], 'guard'> }
}

export interface CitySummary {
    foodPortions: number
    foodLevel: ReturnType<typeof residentFoodLevel>
    hungryResidents: number
    recentStarvations: number
    guardSightings: number
    workerRequests: number
}

interface CoordinatorFacts {
    summary: CitySummary
    recentStarvations: ReturnType<CityWorldState['recentResidentStarvations']>
    guardSightings: Array<{
        kind: 'skeleton'
        observedAt: number
        place?: string
    }>
    workerRequests: WorkRequestSnapshot[]
}

export interface NpcCityStatus extends Partial<CoordinatorFacts> {
    current: CityStateSnapshot
    observedAt: number
    stock?: Array<Pick<MarketRow, 'itemId' | 'label' | 'stock'>>
}

function guardReports(
    room: CityStatusSource,
    cityId: string,
    now: number
): CoordinatorFacts['guardSightings'] {
    const threat = room.social?.citySafety?.guard.sightings.recent(cityId, now)
    if (threat === undefined) {
        return []
    }
    return [
        {
            kind: 'skeleton',
            observedAt: threat.observedAt,
            ...(threat.place === undefined
                ? {}
                : { place: buildingName(threat.place, 'ru') }),
        },
    ]
}

function coordinatorFacts(
    room: CityStatusSource,
    actor: GameCharacter,
    now: number
): CoordinatorFacts | undefined {
    const adventure = room.adventureForWorkers?.()
    const cityId = actor.locationId
    if (
        adventure?.cities?.definition(cityId)?.issuerId !== actor.id ||
        adventure.economy === undefined
    ) {
        return undefined
    }
    const foodPortions = adventure.economy.residentFoodPortions(cityId)
    const hungryResidents = (room.charactersFor?.(actor) ?? []).filter(
        (resident) => isCityResident(resident) && satietyNeedsFood(resident)
    ).length
    const recentStarvations = adventure.cities.recentResidentStarvations(
        cityId,
        now
    )
    const guardSightings = guardReports(room, cityId, now)
    const workerRequests = (room.workerRequests?.list(cityId) ?? []).filter(
        ({ stage }) => stage !== 'completed' && stage !== 'cancelled'
    )
    return {
        summary: {
            foodPortions,
            foodLevel: residentFoodLevel(foodPortions),
            hungryResidents,
            recentStarvations: recentStarvations.length,
            guardSightings: guardSightings.length,
            workerRequests: workerRequests.length,
        },
        recentStarvations,
        guardSightings,
        workerRequests,
    }
}

export function citySummaryFor(
    room: CityStatusSource,
    actor: GameCharacter,
    now: number
): CitySummary | undefined {
    return coordinatorFacts(room, actor, now)?.summary
}

/** No caller-selected city or character. The active speaker determines access. */
export function cityStatusFor(
    room: GameRoom,
    actor: GameCharacter,
    now: number
): NpcCityStatus | undefined {
    const { cities, economy } = room.adventureForWorkers()
    const current = cities.snapshot(actor.locationId)
    if (
        current === undefined ||
        room.getCharacter(actor.id) !== actor ||
        !actor.alive
    ) {
        return undefined
    }
    const status = { current, observedAt: now }
    const facts = coordinatorFacts(room, actor, now)
    if (facts === undefined) {
        return status
    }
    const stock =
        economy
            .snapshot(actor.locationId, now)
            ?.rows.map(({ itemId, label, stock }) => ({
                itemId,
                label,
                stock,
            })) ?? []
    return { ...status, ...facts, stock }
}
