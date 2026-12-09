import {
    type GameEventPayload,
    SLIME_FEEDING_RANGE,
    type Vector2,
    WILDERNESS_AGGRO_POLICY,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import { AshRites } from './ashRites'
import type { GameCharacter } from './character'
import { restoreSatiety } from './characterHunger'
import { PolicyController } from './companionControllers'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import type { GraveCombatContext } from './graveRules'
import { GraveSpawns } from './graveSpawns'
import { itemQuantity, transferInventoryQuantity } from './inventory'
import { LichReturns } from './lichReturns'
import { resetMartyrStreak } from './martyr'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { resourceOccupants } from './roomEconomy'
import {
    advanceRoomLives,
    finalizeRoomLife,
    type RetirementReason,
} from './roomLifecycle'
import type { RoomSocket } from './roomMessaging'
import type { GraveRegistration } from './roomSpawns'
import {
    captureSkeletonInheritance,
    captureSkeletonInheritanceProfile,
    inheritSkeletonProgress,
} from './skeletonProgression'
import { rememberSlimeAllyMeal } from './slimeMealMemory'
import { creditSlimeCorpse } from './slimeProgression'
import type { WorldLocations } from './worldLocations'
import { applyEncounterDifficulty } from './worldSpawns'

interface SlimeCorpseTarget {
    id: string
    position: Vector2
}

export class RoomLife {
    private readonly deathSpawns = new GraveSpawns()
    private readonly lichReturns: LichReturns
    public readonly ashRites: AshRites
    public readonly graveRules: GraveCombatContext = {
        get: (id) => this.deathSpawns.get(id),
        list: (locationId) => this.deathSpawns.snapshot(locationId),
        damage: (id, amount, now) => this.deathSpawns.damage(id, amount, now),
        purify: (id, now) => this.deathSpawns.purify(id, now),
        contributePurification: (id, receiptId, now) =>
            this.deathSpawns.contributePurification(id, receiptId, now),
    }

    public constructor(
        private readonly characters: Map<string, GameCharacter>,
        private readonly connections: Map<RoomSocket, string | undefined>,
        private readonly controllers: Map<string, CharacterController>,
        private readonly nicknames: Map<string, string>,
        private readonly world: () => WorldLocations,
        private readonly companions: CompanionService,
        private readonly onEvents: (events: GameEventPayload[]) => void,
        private readonly onFinalDefeat?: (
            actor: GameCharacter,
            now: number
        ) => void
    ) {
        this.lichReturns = new LichReturns(world, characters, onEvents)
        this.ashRites = new AshRites(
            world,
            characters,
            controllers,
            companions,
            (actor, message, context) =>
                this.useHeart(actor, message.targetId, context)
        )
    }

    public graves(locationId: string) {
        return this.deathSpawns.snapshot(locationId)
    }

    public registerGraves(
        graves: readonly GraveRegistration[],
        now: number
    ): void {
        for (const { source, initialChildren, reserveRevival } of graves) {
            this.deathSpawns.register(
                source,
                initialChildren,
                now,
                undefined,
                undefined,
                reserveRevival
            )
        }
        this.deathSpawns.assignGuardians(this.characters)
    }

    public abandon(actor: GameCharacter, now: number): boolean {
        return finalizeRoomLife(this.context(now), actor, 'abandoned')
    }

    public slimeCorpses(actor: GameCharacter): SlimeCorpseTarget[] {
        if (!this.slimeCanEat(actor)) {
            return []
        }
        const { inventory, navigation } = this.world().get(actor.locationId)
        return inventory.deathLoot.edibleCorpses
            .list()
            .filter(({ position }) => seesCorpse(actor, position, navigation))
            .map(({ id, position }) => ({ id, position: { ...position } }))
    }

    public slimeCorpse(
        actor: GameCharacter,
        id: string
    ): SlimeCorpseTarget | undefined {
        if (!this.slimeCanEat(actor)) {
            return undefined
        }
        const { inventory, navigation } = this.world().get(actor.locationId)
        const corpse = inventory.deathLoot.edibleCorpses.get(id)
        return corpse !== undefined &&
            seesCorpse(actor, corpse.position, navigation)
            ? { id, position: { ...corpse.position } }
            : undefined
    }

    public eatSlimeCorpse(
        actor: GameCharacter,
        id: string,
        now: number
    ): GameEventPayload[] | undefined {
        const target = this.slimeCorpse(actor, id)
        if (
            target === undefined ||
            distance(actor.position, target.position) > SLIME_FEEDING_RANGE ||
            actor.stunUntil > now
        ) {
            return undefined
        }
        const { inventory } = this.world().get(actor.locationId)
        const corpse = inventory.deathLoot.consumeEdibleCorpse(actor, id)
        if (corpse === undefined) {
            return undefined
        }
        inventory.containers.invalidate(id)
        restoreSatiety(actor, 50)
        resetMartyrStreak(actor)
        for (const item of [...corpse.items]) {
            for (let quantity = itemQuantity(item); quantity > 0; quantity--) {
                if (
                    transferInventoryQuantity(
                        corpse.items,
                        actor.inventory,
                        item.instanceId,
                        quantity
                    ) !== undefined
                ) {
                    break
                }
            }
        }
        for (const item of corpse.items) {
            inventory.dropItemNear(item, corpse.position)
        }
        if (corpse.kaplyaAlly) {
            rememberSlimeAllyMeal(actor, corpse.character, now)
        }
        if (corpse.character.dungeonSpringHome === undefined) {
            finalizeRoomLife(this.context(now), corpse.character, 'eaten')
        }
        return creditSlimeCorpse(actor, corpse.experience, id, now)
    }

    public useHeart(
        actor: GameCharacter,
        chestId: string,
        context: AbilityContext
    ): GameEventPayload[] {
        return this.lichReturns.bind(actor, chestId, context)
    }

    public sealHeartAtSpawn(actor: GameCharacter): void {
        this.lichReturns.sealAtSpawn(actor)
    }

    public advance(
        now: number,
        abilityContextFor: (actor: GameCharacter, at: number) => AbilityContext
    ): void {
        this.advanceCorpseReturns(now)
        advanceRoomLives({
            ...this.context(now),
            afterRevival: () => this.advanceCorpseReturns(now),
            delayRetirement: (actor, at) => this.lichReturns.advance(actor, at),
            abilityContextFor: (actor, at) => ({
                ...abilityContextFor(actor, at),
                graves: this.graveRules,
            }),
        })
        this.deathSpawns.update(now, {
            characters: this.characters,
            navigation: (id) => this.world().get(id).navigation,
            occupants: (id) => resourceOccupants(this.world(), id),
            add: ({ character, controller }, inheritedMasteryLevel) => {
                applyEncounterDifficulty(
                    character,
                    this.world().get(character.locationId).description
                )
                this.characters.set(character.id, character)
                this.controllers.set(
                    character.id,
                    new PolicyController(this.companions, controller)
                )
                if (inheritedMasteryLevel > 0) {
                    this.onEvents(
                        inheritSkeletonProgress(
                            character,
                            inheritedMasteryLevel,
                            now
                        )
                    )
                }
            },
            remove: (id) => {
                this.world().closeChestViews(id)
                this.characters.delete(id)
                this.controllers.delete(id)
            },
        })
    }

    private advanceCorpseReturns(now: number): void {
        for (const location of this.world().locations.values()) {
            const events = location.inventory.advanceCorpseReturns(now)
            if (events.length > 0) {
                this.onEvents(events)
            }
        }
    }

    private slimeCanEat(actor: GameCharacter): boolean {
        return (
            actor.archetype === 'slime' &&
            actor.alive &&
            actor.trainingTarget === undefined &&
            !actor.tags.has('offline') &&
            !actor.tags.has('state.retired') &&
            this.characters.get(actor.id) === actor
        )
    }

    private context(now: number) {
        return {
            characters: this.characters,
            connections: this.connections,
            controllers: this.controllers,
            nicknames: this.nicknames,
            now,
            onEvents: this.onEvents,
            beforeRetire: (
                actor: GameCharacter,
                at: number,
                reason: RetirementReason
            ) => {
                this.lichReturns.cancel(actor)
                this.onFinalDefeat?.(actor, at)
                this.world().closeChestViews(actor.id)
                if (reason === 'eaten') {
                    actor.reviveUntil = 0
                    actor.respawnAt = 0
                    return () => {
                        this.deathSpawns.scheduleStarvation(actor, at)
                    }
                }
                const inheritedMasteryLevel = captureSkeletonInheritance(actor)
                const inheritedMasteryPath =
                    captureSkeletonInheritanceProfile(actor)?.mastery
                this.onEvents(
                    this.world()
                        .get(actor.locationId)
                        .inventory.finalizeDeath(
                            actor,
                            at,
                            reason === 'abandoned'
                        )
                )
                return () =>
                    this.deathSpawns.schedule(
                        actor,
                        at,
                        this.world().get(actor.locationId).navigation,
                        inheritedMasteryLevel,
                        inheritedMasteryPath
                    )
            },
        }
    }
}

function seesCorpse(
    actor: GameCharacter,
    position: Vector2,
    navigation: NavigationService
): boolean {
    return (
        distance(actor.position, position) <=
            WILDERNESS_AGGRO_POLICY.sightRadius &&
        navigation.hasLineOfSight(actor.position, position)
    )
}
