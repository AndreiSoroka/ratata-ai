import {
    type AdventureResourceNode,
    authoredPhrase,
    type AuthoredTextKey,
    type GameEventPayload,
    type GatherOperation,
    type LocalizedMessage,
    TREE_PLANT_ENERGY,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { canAutoOpenDoors, findActorPath } from './doorNavigation'
import { effectiveWorkEnergy } from './effectiveParameters'
import { refreshApples } from './harvestLifecycle'
import {
    growLogMoss,
    type HarvestDrops,
    resolveGather,
    stumpBounds,
    TREE_GROW_MS,
    workAnimation,
    workReady,
} from './harvestWork'
import { consumeInventoryItems } from './inventory'
import { resetMartyrStreak } from './martyr'
export { STONE_REGROW_MS, TREE_GROW_MS } from './harvestWork'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import {
    canPlantAt,
    occupied,
    overlaps,
    resourceApproach,
    resourceReachable,
} from './resourcePlacement'
import { recordLifeWorkSpend } from './resourcePractice'
import { parkCart } from './worldCart'

export interface PlantInspection {
    position: Vector2
    bounds: WorldObjectBounds
    available: boolean
    reason?: string
    reasonMessage?: LocalizedMessage
    approach?: Vector2
}

export class HarvestResources {
    private nextPlantId = 0
    private readonly dirty = new Set<string>()
    private characters: GameCharacter[] = []
    private occupants: (locationId: string) => readonly WorldObjectBounds[] =
        () => []

    public constructor(
        private readonly nodes: AdventureResourceNode[],
        private readonly drops?: HarvestDrops,
        private readonly realNow = drops?.realNow ?? Date.now
    ) {
        for (const node of nodes) {
            refreshApples(node, 0, drops?.random)
            if (node.source !== undefined) {
                this.dirty.add(node.locationId)
            }
        }
    }

    public update(
        now: number,
        navigationFor: (id: string) => NavigationService,
        characters: Iterable<GameCharacter>,
        occupants: (
            locationId: string
        ) => readonly WorldObjectBounds[] = () => []
    ): void {
        this.characters = [...characters]
        this.occupants = occupants
        for (const node of this.nodes) {
            growLogMoss(node, now)
            if (this.canGrow(node, now) && node.matureBounds !== undefined) {
                node.phase = 'ready'
                node.readyAt = 0
                node.remaining = 8
                node.collisionBounds = { ...node.matureBounds }
                this.dirty.add(node.locationId)
            }
            if (node.treeProfile === 'apple') {
                refreshApples(node, now, this.drops?.random)
            }
        }
        for (const locationId of this.dirty) {
            this.sync(locationId, navigationFor(locationId))
        }
    }

    public gather(
        actor: GameCharacter,
        state: PlayerAdventure,
        node: AdventureResourceNode,
        now: number,
        navigation?: NavigationService,
        operation: GatherOperation = 'harvest'
    ): GameEventPayload[] {
        const collisionBounds = node.collisionBounds
        const events = resolveGather(
            actor,
            state,
            node,
            now,
            navigation,
            this.drops,
            operation,
            this.realNow
        )
        if (
            events.length > 0 &&
            (node.remaining === 0 ||
                node.collisionBounds !== collisionBounds) &&
            navigation !== undefined
        ) {
            this.dirty.add(node.locationId)
            this.sync(node.locationId, navigation)
        }
        return events
    }

    public plant(
        actor: GameCharacter,
        state: PlayerAdventure,
        position: Vector2,
        now: number,
        navigation?: NavigationService
    ): GameEventPayload[] {
        if (
            !validPlantIntent(actor, state, position, now) ||
            navigation === undefined
        ) {
            setAuthoredNotice(state, 'planting.unavailable')
            return []
        }
        const check = this.previewPlant(actor, position, navigation)
        const { position: center, bounds } = check
        if (
            !check.available ||
            !resourceReachable(actor, bounds, navigation) ||
            occupied(bounds, [actor], actor.locationId)
        ) {
            if (check.reason === undefined) {
                setAuthoredNotice(state, 'planting.approach')
            } else {
                setNotice(state, check.reason, check.reasonMessage)
            }
            return []
        }
        const tile = navigation.worldToTile(center)
        const energy = effectiveWorkEnergy(actor, TREE_PLANT_ENERGY)
        if (actor.energy < energy) {
            setAuthoredNotice(state, 'planting.energy', { energy })
            return []
        }
        if (!consumeInventoryItems(actor.inventory, { sapling: 1 })) {
            setAuthoredNotice(state, 'planting.saplingRequired')
            return []
        }
        parkCart(actor)
        resetMartyrStreak(actor)
        const node: AdventureResourceNode = {
            id: `${actor.locationId}:planted:${String(tile.x)}:${String(tile.y)}:${String(++this.nextPlantId)}`,
            kind: 'wood',
            locationId: actor.locationId,
            position: center,
            source: 'tree',
            remaining: 0,
            visual: 'forest',
            treeProfile: 'forest',
            treeSize: 'adult',
            bounds: { ...bounds },
            matureBounds: { ...bounds },
        }
        node.phase = 'growing'
        node.remaining = 0
        node.readyAt = now + TREE_GROW_MS
        node.collisionBounds = stumpBounds(center)
        this.nodes.push(node)
        recordLifeWorkSpend(actor, actor.drainEnergy(energy), now)
        workAnimation(actor, state, now, 2_000)
        this.dirty.add(actor.locationId)
        this.sync(actor.locationId, navigation)
        const notice = authoredPhrase('planting.planted', {
            minutes: TREE_GROW_MS / 60_000,
        })
        setNotice(state, notice.text, notice.textMessage)
        return [{ kind: 'tree_plant', actorId: actor.id, ...notice }]
    }

    /** Authoritative geometry shared by preview and final atomic planting. */
    public previewPlant(
        actor: GameCharacter,
        position: Vector2,
        navigation: NavigationService
    ): PlantInspection {
        const finite =
            Number.isFinite(position.x) && Number.isFinite(position.y)
        const center = finite
            ? navigation.tileToWorld(navigation.worldToTile(position))
            : { x: 0, y: 0 }
        const bounds = {
            x: center.x - 24,
            y: center.y - 24,
            width: 48,
            height: 32,
        }
        const fail = (key: AuthoredTextKey): PlantInspection => {
            const notice = authoredPhrase(key)
            return {
                position: center,
                bounds,
                available: false,
                reason: notice.text,
                reasonMessage: notice.textMessage,
            }
        }
        if (!finite || !actor.alive || actor.tags.has('state.retired')) {
            return fail('planting.unavailable')
        }
        if (
            this.occupants(actor.locationId).some((area) =>
                overlaps(area, bounds)
            ) ||
            !canPlantAt(
                navigation,
                bounds,
                actor,
                this.nodes,
                this.characters.filter((other) => other !== actor)
            )
        ) {
            return fail('planting.openGroundRequired')
        }
        const approach = resourceApproach(actor, bounds, navigation)
        if (approach === undefined) {
            return fail('planting.noApproach')
        }
        return { position: center, bounds, available: true, approach }
    }

    private canGrow(node: AdventureResourceNode, now: number): boolean {
        const readyAt = node.readyAt ?? 0
        const bounds = node.matureBounds
        return (
            readyAt > 0 &&
            now >= readyAt &&
            (node.phase === 'growing' || node.phase === 'depleted') &&
            bounds !== undefined &&
            !occupied(bounds, this.characters, node.locationId) &&
            !this.occupants(node.locationId).some((area) =>
                overlaps(area, bounds)
            )
        )
    }

    private sync(locationId: string, navigation: NavigationService): void {
        navigation.setResourceObstacles(
            this.nodes
                .filter(
                    (node) =>
                        node.locationId === locationId &&
                        node.source !== undefined &&
                        (node.propId === undefined ||
                            navigation.grid.baseSolid !== undefined)
                )
                .flatMap((node) =>
                    node.collisionBounds === undefined
                        ? []
                        : [node.collisionBounds]
                )
        )
        for (const actor of this.characters) {
            if (actor.locationId !== locationId || !actor.hasPath()) {
                continue
            }
            const target = actor.path.at(-1)
            if (
                target !== undefined &&
                actor
                    .remainingPath()
                    .some((point) =>
                        navigation.isPathBlocked(point, canAutoOpenDoors(actor))
                    )
            ) {
                actor.setPath(findActorPath(navigation, actor, target))
            }
        }
        this.dirty.delete(locationId)
    }
}

function validPlantIntent(
    actor: GameCharacter,
    state: PlayerAdventure,
    position: Vector2,
    now: number
): boolean {
    return (
        workReady(actor, state, now) &&
        Number.isFinite(position.x) &&
        Number.isFinite(position.y)
    )
}
