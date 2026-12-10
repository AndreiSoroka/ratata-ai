import { CARTOGRAPHY_STARS as stars } from '@my-game-ratata/contracts'

import { knowsCartography as knows } from './cartographyPractice'
import { cartographyDocument } from './cartographySheets'
import { editableCopy } from './cartographySurvey'
import { CartographyTrail } from './cartographyTrail'
import type { GameCharacter } from './character'
import type { DungeonPassage } from './dungeonMapData'
import type { MovementLeg } from './movement'
import { availableInventoryQuantity } from './rewardReservations'
import type { LocationState } from './worldLocationState'

export class CartographyRoutes {
    private readonly trails = new WeakMap<GameCharacter, CartographyTrail>()
    public constructor(private readonly epoch: string | undefined) {}

    public travelTrail(
        actor: GameCharacter,
        location: LocationState,
        legs: readonly MovementLeg[]
    ): void {
        if (!knows(actor, stars.root)) {
            return
        }
        if (
            !actor.alive ||
            actor.locationId !== location.description.id ||
            location.description.dungeonId === undefined
        ) {
            this.trails.get(actor)?.reset()
            return
        }
        const trail = this.for(actor)
        if (legs.length === 0) {
            return
        }
        for (const leg of legs) {
            trail.observe(actor, location, leg)
        }
        this.updateConnections(actor, location.description.dungeonId, trail)
    }

    public cross(
        actor: GameCharacter,
        passage: DungeonPassage,
        source: LocationState,
        destination: LocationState
    ): void {
        if (!knows(actor, stars.root)) {
            return
        }
        const trail = this.for(actor)
        trail.cross(passage, source, destination)
        this.updateConnections(actor, source.description.dungeonId, trail)
    }

    private updateConnections(
        actor: GameCharacter,
        dungeonId: string | undefined,
        trail: CartographyTrail
    ): void {
        if (dungeonId === undefined) {
            return
        }
        for (const [index, item] of actor.inventory.entries()) {
            const document = cartographyDocument(item, this.epoch)
            if (
                document?.key !== dungeonId ||
                document.coverage === 0 ||
                availableInventoryQuantity(actor.inventory, item.instanceId) ===
                    0
            ) {
                continue
            }
            const edited = editableCopy(document)
            if (trail.apply(edited)) {
                edited.revision += 1
                actor.inventory[index] = { ...item, mapDocument: edited }
            }
        }
    }

    public for(actor: GameCharacter): CartographyTrail {
        const value = this.trails.get(actor) ?? new CartographyTrail()
        this.trails.set(actor, value)
        return value
    }
}
