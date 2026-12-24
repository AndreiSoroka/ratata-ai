import {
    type ConstellationId,
    FINAL_DEATH_SKELETON_DELAY_MS,
    graveBounds,
    type GraveSourceDefinition,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cityStarvationDeath } from './deathCause'
import {
    finalGravePosition,
    type GraveGround,
    occupiedGround,
} from './gravePlacement'
import { createGraveSource, type GraveSource } from './graveSourceState'

interface PendingGrave {
    definition: GraveSourceDefinition
    retryAt: number
    delay: number
    inheritedMasteryLevel: number
    firstMasteryPath: ConstellationId | undefined
}

/** A death reserves one grave even while its location has no available ground. */
export class StarvationGraves {
    private readonly pending = new Map<string, PendingGrave>()

    public constructor(private readonly sources: Map<string, GraveSource>) {}

    public readonly schedule = (
        character: GameCharacter,
        now: number,
        inheritedMasteryLevel = 0,
        firstMasteryPath?: ConstellationId
    ): boolean => {
        const cityId = cityStarvationDeath(character)
        if (cityId === undefined) {
            return false
        }
        const id = `starvation:${character.id}:${String(character.deathSequence)}`
        if (!this.sources.has(id) && !this.pending.has(id)) {
            this.pending.set(id, {
                definition: {
                    id,
                    locationId: cityId,
                    position: { ...character.position },
                    buriedName: character.nickname,
                },
                retryAt: now,
                delay: 1_000,
                inheritedMasteryLevel,
                firstMasteryPath,
            })
        }
        return true
    }

    public place(now: number, context: GraveGround): void {
        for (const [id, pending] of this.pending) {
            if (now < pending.retryAt) {
                continue
            }
            const { definition } = pending
            const locationId = definition.locationId
            const occupied = [
                ...occupiedGround(locationId, context),
                ...[...this.sources.values()]
                    .filter(
                        (source) => source.definition.locationId === locationId
                    )
                    .map((source) => graveBounds(source.definition.position)),
            ]
            const navigation = context.navigation(locationId)
            const position = finalGravePosition(
                definition.position,
                navigation,
                occupied
            )
            if (position === undefined) {
                pending.retryAt = now + pending.delay
                pending.delay = Math.min(8_000, pending.delay * 2)
                continue
            }
            const source = createGraveSource(
                { ...definition, position },
                [],
                now,
                FINAL_DEATH_SKELETON_DELAY_MS,
                pending.inheritedMasteryLevel,
                true
            )
            source.cityStarvation = true
            if (pending.firstMasteryPath !== undefined) {
                source.firstMasteryPath = pending.firstMasteryPath
            }
            this.sources.set(id, source)
            navigation.terrain.replace(id, graveBounds(position))
            this.pending.delete(id)
        }
    }
}
