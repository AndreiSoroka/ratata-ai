import {
    ASH_RULES,
    CHEST_CAPACITY,
    type GameEventPayload,
    HERO_REVIVAL_WINDOW_MS,
} from '@my-game-ratata/contracts'

import {
    type AbilityContext,
    abilityNotice,
    authoredAbilityNotice,
} from './abilityContext'
import type { GameCharacter } from './character'
import { restoreCharacter } from './characterRecovery'
import {
    chestHasLineOfSight,
    chestOpenRefusalPhrase,
    type WorldChest,
} from './chestInteraction'
import { hasStar } from './constellations'
import { breakHeartSeal, watchHeartSeal } from './heartSeals'
import {
    addInventoryItems,
    createItemInstance,
    removeInventoryItem,
} from './inventory'
import { distance } from './math'
import { resourceOccupants } from './roomEconomy'
import { retainMasteryExperience } from './skillProgression'
import { revealOnNoise } from './stealth'
import type { WorldLocations } from './worldLocations'

type BoundHeart = {
    locationId: string
    death?: { sequence: number; returnsAt: number; lootSettled: boolean }
} & (
    | { kind: 'chest'; chest: WorldChest; instanceId: string }
    | { kind: 'sealed' }
)

export class LichReturns {
    private readonly hearts = new Map<GameCharacter, BoundHeart>()

    public constructor(
        private readonly world: () => WorldLocations,
        private readonly characters: ReadonlyMap<string, GameCharacter>,
        private readonly onEvents: (events: GameEventPayload[]) => void
    ) {}

    /** Authored seals belong to the spawn point outside of the loot system. */
    public sealAtSpawn(actor: GameCharacter): void {
        if (this.hearts.has(actor)) {
            return
        }
        this.hearts.set(actor, {
            kind: 'sealed',
            locationId: actor.spawnLocationId,
        })
        revealOnNoise(actor)
        actor.lichHeartBound = true
    }

    public bind(
        actor: GameCharacter,
        chestId: string,
        context: AbilityContext
    ): GameEventPayload[] {
        if (
            actor.progression.masteries.prayer_grave.level < 9 ||
            !hasStar(actor, 'prayer_grave.heart') ||
            !actor.mortal
        ) {
            return authoredAbilityNotice(actor, 'combat.lichHeartLocked')
        }
        if (this.hearts.has(actor)) {
            return authoredAbilityNotice(actor, 'combat.lichHeartAlreadyBound')
        }
        const chest = this.world()
            .get(actor.locationId)
            .inventory.containers.ritualChest(chestId)
        if (chest === undefined) {
            return authoredAbilityNotice(actor, 'combat.lichHeartChestRequired')
        }
        const refusal = chestOpenRefusalPhrase(
            actor,
            chest.position,
            context.navigation,
            actor.locationId,
            context.now,
            chest.bounds
        )
        if (refusal !== undefined) {
            return abilityNotice(actor, refusal)
        }

        const heart = createItemInstance('lich_heart')
        if (!addInventoryItems(chest.contents, [heart], CHEST_CAPACITY)) {
            return authoredAbilityNotice(actor, 'container.chestFull')
        }
        actor.lichHeartBound = true
        this.hearts.set(actor, {
            kind: 'chest',
            chest,
            instanceId: heart.instanceId,
            locationId: actor.locationId,
        })
        watchHeartSeal(chest, heart.instanceId, () => this.clearBinding(actor))
        return authoredAbilityNotice(actor, 'combat.lichHeartBound')
    }

    public cancel(actor: GameCharacter): void {
        const heart = this.hearts.get(actor)
        if (heart?.kind === 'chest') {
            breakHeartSeal(heart.chest, heart.instanceId)
        } else if (heart !== undefined) {
            this.clearBinding(actor)
        }
    }

    private clearBinding(actor: GameCharacter): void {
        this.hearts.delete(actor)
        actor.lichHeartBound = false
        actor.lichReturnAt = undefined
    }

    /** True while this dead identity must remain available for its bound heart. */
    public advance(actor: GameCharacter, now: number): boolean {
        const heart = this.hearts.get(actor)
        if (heart === undefined) {
            return false
        }
        if (actor.alive) {
            delete heart.death
            actor.lichReturnAt = undefined
            return false
        }
        if (heart.kind === 'chest' && !this.hasChestHeart(heart)) {
            this.cancel(actor)
            return false
        }
        if (actor.reviveUntil <= 0) {
            return false
        }
        if (heart.death?.sequence !== actor.deathSequence) {
            heart.death = {
                sequence: actor.deathSequence,
                returnsAt:
                    actor.reviveUntil -
                    HERO_REVIVAL_WINDOW_MS +
                    ASH_RULES.heartReturnMs,
                lootSettled: false,
            }
        }
        const death = heart.death
        actor.lichReturnAt = death.returnsAt
        if (now < actor.reviveUntil) {
            return true
        }
        if (!death.lootSettled) {
            death.lootSettled = true
            this.world().closeChestViews(actor.id)
            this.onEvents(
                this.world()
                    .get(actor.locationId)
                    .inventory.finalizeDeath(actor, now, false, {
                        ashRemains: false,
                    })
            )
        }
        return now < death.returnsAt || !this.returnToHeart(actor, heart, now)
    }

    private hasChestHeart(
        heart: Extract<BoundHeart, { kind: 'chest' }>
    ): boolean {
        const location = this.world().get(heart.locationId)
        const chest = location.inventory.containers.ritualChest(heart.chest.id)
        return (
            chest === heart.chest &&
            chest.contents.some(
                ({ instanceId }) => instanceId === heart.instanceId
            )
        )
    }

    private returnToHeart(
        actor: GameCharacter,
        heart: BoundHeart,
        now: number
    ): boolean {
        const position =
            heart.kind === 'sealed'
                ? actor.spawnPosition
                : this.returnPosition(heart.locationId, heart.chest)
        if (position === undefined) {
            return false
        }
        if (heart.kind === 'chest') {
            if (
                removeInventoryItem(heart.chest.contents, heart.instanceId) ===
                undefined
            ) {
                return false
            }
            this.cancel(actor)
            retainMasteryExperience(actor, 7n, 10n)
        }
        delete heart.death
        actor.lichReturnAt = undefined
        actor.lich = true
        actor.tags.add('state.lich')
        restoreCharacter(actor, now, true)
        actor.locationId = heart.locationId
        actor.position = { ...position }
        this.onEvents([
            {
                kind: 'revive',
                actorId: actor.id,
                targetId: actor.id,
                abilityId: 'ash_heart',
            },
        ])
        return true
    }

    private returnPosition(locationId: string, chest: WorldChest) {
        const { navigation } = this.world().get(locationId)
        const origin = navigation.worldToTile(chest.position)
        const occupants = resourceOccupants(this.world(), locationId)
        const actors = [...this.characters.values()].filter(
            (actor) => actor.alive && actor.locationId === locationId
        )
        const safe = navigation.findWalkableTileNear(origin, (tile) => {
            if (
                Math.max(
                    Math.abs(tile.x - origin.x),
                    Math.abs(tile.y - origin.y)
                ) > 3
            ) {
                return false
            }
            const point = navigation.tileToWorld(tile)
            return (
                actors.every(
                    (actor) =>
                        distance(actor.position, point) >=
                        navigation.grid.tileWidth
                ) &&
                occupants.every(
                    (bounds) =>
                        point.x < bounds.x ||
                        point.x >= bounds.x + bounds.width ||
                        point.y < bounds.y ||
                        point.y >= bounds.y + bounds.height
                ) &&
                chestHasLineOfSight(point, chest.position, navigation)
            )
        })
        return safe === undefined ? undefined : navigation.tileToWorld(safe)
    }
}
