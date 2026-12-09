import { createHash } from 'node:crypto'

import {
    authoredPhrase,
    authoredRussian,
    type CityBellState,
    type CityStateSnapshot,
    type GameEventPayload,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    type CityStoryDefinition,
    cityStoryDefinitions,
} from './cityStoryDefinitions'
import { withWorldSound } from './worldSound'

const recentDeathMs = 20 * 60_000
const recentDeathLimit = 12

interface ResidentStarvation {
    name: string
    at: number
}

interface CityState {
    definition: CityStoryDefinition
    bellState: CityBellState
    activationId?: string
    starvationDeaths: Map<string, ResidentStarvation>
}

/** Session-owned facts shared by every controller and player. Configured once per world. */
export class CityWorldState {
    private readonly cities = new Map<string, CityState>()
    private readonly introductions = new Set<string>()
    private readonly activationListeners = new Set<(cityId: string) => void>()
    private seed: string | undefined

    public configure(seed: string, initialBellState?: CityBellState): void {
        if (this.seed !== undefined) {
            throw new Error('City state is already initialized')
        }
        this.seed = seed
        for (const definition of cityStoryDefinitions) {
            this.cities.set(definition.cityId, {
                definition,
                starvationDeaths: new Map(),
                bellState:
                    initialBellState ??
                    (choice(seed, 'bell-start', definition.cityId)
                        ? 'active'
                        : 'silent'),
            })
        }
    }

    public snapshot(cityId: string): CityStateSnapshot | undefined {
        const state = this.cities.get(cityId)
        return state === undefined
            ? undefined
            : {
                  locationId: cityId,
                  bellState: state.bellState,
                  ...(state.activationId === undefined
                      ? {}
                      : { activationId: state.activationId }),
              }
    }

    public definition(cityId: string): CityStoryDefinition | undefined {
        return this.cities.get(cityId)?.definition
    }

    public recordResidentStarvation(
        actor: GameCharacter,
        deathReceiptId: string,
        now: number
    ): void {
        const deaths = this.cities.get(actor.locationId)?.starvationDeaths
        if (
            deaths === undefined ||
            actor.alive ||
            actor.controllerKind === 'network_player' ||
            actor.trainingTarget !== undefined ||
            actor.faction !== 'peaceful' ||
            deaths.has(deathReceiptId)
        ) {
            return
        }
        deaths.set(deathReceiptId, { name: actor.nickname, at: now })
        if (deaths.size > recentDeathLimit) {
            const oldest = deaths.keys().next()
            if (oldest.done === false) {
                deaths.delete(oldest.value)
            }
        }
    }

    public recentResidentStarvations(
        cityId: string,
        now: number
    ): ResidentStarvation[] {
        const deaths = this.cities.get(cityId)?.starvationDeaths
        return [...(deaths?.values() ?? [])]
            .filter(({ at }) => at <= now && now - at < recentDeathMs)
            .map((death) => ({ ...death }))
    }

    public byQuest(questId: string): CityStoryDefinition | undefined {
        return [...this.cities.values()].find(
            (entry) => entry.definition.questId === questId
        )?.definition
    }

    public byBell(objectId: string): CityStoryDefinition | undefined {
        return [...this.cities.values()].find(
            (entry) => entry.definition.bellObjectId === objectId
        )?.definition
    }

    public tradeRefusal(cityId: string): string | undefined {
        const state = this.cities.get(cityId)
        return state === undefined || state.bellState === 'active'
            ? undefined
            : authoredRussian('trade.bellSilent')
    }

    public prepare(cityId: string): boolean {
        const state = this.cities.get(cityId)
        if (state?.bellState !== 'silent') {
            return false
        }
        state.bellState = 'prepared'
        return true
    }

    public activate(
        cityId: string,
        actorId: string,
        position: Vector2,
        bounds?: WorldObjectBounds
    ): GameEventPayload[] {
        const state = this.cities.get(cityId)
        if (state?.bellState !== 'prepared') {
            return []
        }
        state.bellState = 'active'
        state.activationId = `city-bell:${cityId}:active`
        for (const listener of this.activationListeners) {
            listener(cityId)
        }
        return [
            withWorldSound(
                {
                    kind: 'bell_activate',
                    actorId,
                    objectId: state.definition.bellObjectId,
                    eventId: state.activationId,
                    position: { ...position },
                    ...authoredPhrase('world.bellRang'),
                },
                'bell',
                cityId,
                position,
                bounds === undefined ? {} : { sourceBounds: bounds }
            ),
        ]
    }

    public onActivation(listener: (cityId: string) => void): () => void {
        this.activationListeners.add(listener)
        return () => this.activationListeners.delete(listener)
    }

    public introduction(
        guideId: string,
        characterId: string
    ): string | undefined {
        const definition = [...this.cities.values()].find(
            (entry) => entry.definition.guideId === guideId
        )?.definition
        const key = JSON.stringify([guideId, characterId])
        if (
            definition === undefined ||
            this.seed === undefined ||
            this.introductions.has(key) ||
            !choice(this.seed, 'first-conversation', characterId)
        ) {
            return undefined
        }
        return 'В первой беседе коротко и участливо расскажи: новая Искра пробудилась в оставленном теле и поднялась из могильной земли; другие тоже пробуждаются в разных телах и могут стать товарищами. Городу нужны порядок и помощь перед угрозами миру; есть надежда на добровольную помощь пришельца. Это темы для собственных слов, не готовая реплика.'
    }

    public observeSpeech(guideId: string, characterId: string): void {
        if (
            [...this.cities.values()].some(
                (entry) => entry.definition.guideId === guideId
            )
        ) {
            this.introductions.add(JSON.stringify([guideId, characterId]))
        }
    }

    public guideState(guideId: string): CityStateSnapshot | undefined {
        const city = [...this.cities.values()].find(
            (entry) => entry.definition.guideId === guideId
        )
        return city === undefined
            ? undefined
            : this.snapshot(city.definition.cityId)
    }
}

function choice(seed: string, domain: string, id: string): boolean {
    return (
        createHash('sha256')
            .update(JSON.stringify(['city-story-v1', seed, domain, id]))
            .digest()
            .readUInt32BE(0) < 0x8000_0000
    )
}
