import {
    type CancelEquipmentClientMessage,
    containerBounds,
    type EquipmentActionClientMessage,
    type GameEventPayload,
    type InventoryActionClientMessage,
    type InventoryActionKind,
    type Vector2,
    type WorldChestSnapshot,
    type WorldItemSnapshot,
} from '@my-game-ratata/contracts'

import { selectAmmunition } from './ammunition'
import { type RaiseBoneSkeletons, resolveBoneDrop } from './boneSkeletonSpawns'
import type { GameCharacter } from './character'
import { ChestContainers } from './chestContainers'
import {
    createWorldChests,
    findNearestChest,
    fixedLootContainersHitBy,
    revealChestContents,
} from './chestInteraction'
import type { CorpseWallet } from './corpseWallet'
import {
    beginInventoryEquip,
    beginInventoryUnequip,
    cancelEquipmentChange,
} from './equipmentChange'
import { eatInventoryItem } from './foodRecovery'
import { spoilExpiredItem, spoilInventoryInPlace } from './foodSpoilage'
import type { InventoryItemInstance } from './inventory'
import { LocationCarts } from './locationCarts'
import type { NavigationService } from './navigation'
import { canPerformSkillAction } from './skillProgression'
import { isFixedLootContainer, type WorldChest } from './worldChest'
import { snapshotWorldContainers } from './worldContainerSnapshot'
import { WorldDeathLoot } from './worldDeathLoot'
import {
    discardSpoiledFood,
    dropInventoryItem,
    dropPosition,
} from './worldInventoryHelpers'
import {
    looseItemLanding,
    type LooseWorldItem,
    pickupWorldItem,
    snapshotLooseItem,
} from './worldPickup'

export class WorldInventory {
    public readonly carts: LocationCarts
    public readonly containers: ChestContainers
    public readonly deathLoot: WorldDeathLoot
    public raiseBoneSkeletons?: RaiseBoneSkeletons
    private readonly chests: Map<string, WorldChest>
    private readonly looseItems = new Map<string, LooseWorldItem>()
    private nextLooseItemIndex = 1

    public constructor(
        private readonly navigation: NavigationService,
        private readonly locationId = navigation.grid.id,
        wallet?: CorpseWallet,
        random: () => number = Math.random,
        dungeon = false,
        chests?: Map<string, WorldChest>,
        private readonly realNow = Date.now
    ) {
        this.chests =
            chests ??
            createWorldChests(
                navigation,
                locationId,
                random,
                dungeon,
                realNow()
            )
        const fixed = [...this.chests.values()]
            .filter(isFixedLootContainer)
            .map((chest) => chest.bounds ?? containerBounds(chest.position))
        navigation.terrain.replace('chests', ...fixed)
        this.deathLoot = new WorldDeathLoot(locationId, this.chests, wallet)
        this.containers = new ChestContainers(
            this.chests,
            navigation,
            locationId,
            wallet,
            this.deathLoot.returns,
            realNow
        )
        this.carts = new LocationCarts(this.chests, this.containers, navigation)
    }

    public applyInventoryAction(
        player: GameCharacter,
        action: InventoryActionKind,
        itemInstanceId: string,
        now = Date.now()
    ): GameEventPayload[] {
        if (!canPerformSkillAction(player, now)) {
            return []
        }
        const realNow = this.realNow()
        spoilInventoryInPlace(player.inventory, realNow)
        switch (action) {
            case 'select_ammo':
                return selectAmmunition(player, itemInstanceId, now).events
            case 'discard':
                return discardSpoiledFood(player, itemInstanceId)
            case 'eat':
                return eatInventoryItem(player, itemInstanceId, now, realNow)
            case 'equip':
                return beginInventoryEquip(player, itemInstanceId, now).events
            case 'drop':
                return dropInventoryItem(
                    player,
                    itemInstanceId,
                    this.locationId,
                    this.dropItemNear
                )
            case 'stash':
                return this.stashInventoryItem(player, itemInstanceId, now)
        }
    }

    public pickupNearestItem(player: GameCharacter): GameEventPayload[] {
        return this.pickupItem(player)
    }

    public pickupItem(
        player: GameCharacter,
        worldItemId?: string,
        now = Date.now()
    ): GameEventPayload[] {
        return pickupWorldItem(
            player,
            this.looseItems,
            this.locationId,
            worldItemId,
            now,
            this.navigation,
            this.realNow
        )
    }

    public unequip(
        player: GameCharacter,
        slot: EquipmentActionClientMessage['slot'],
        now = Date.now()
    ): GameEventPayload[] {
        return beginInventoryUnequip(player, slot, now).events
    }

    public handleInventoryAction(
        actor: GameCharacter,
        message:
            | InventoryActionClientMessage
            | EquipmentActionClientMessage
            | CancelEquipmentClientMessage,
        now: number
    ): { accepted: boolean; error: string | null; events: GameEventPayload[] } {
        if (message.type === 'cancel_equipment') {
            return cancelEquipmentChange(actor, now)
        }
        if (message.type === 'equipment_action') {
            return beginInventoryUnequip(actor, message.slot, now)
        }
        const { action, itemInstanceId: id } = message
        if (action === 'equip') {
            return beginInventoryEquip(actor, id, now, message.slot)
        }
        if (action === 'select_ammo') {
            return selectAmmunition(actor, id, now)
        }
        const events = this.applyInventoryAction(actor, action, id, now)
        const accepted = events.some((event) => event.kind !== 'notice')
        return {
            accepted,
            error: accepted ? null : 'Действие с предметом не выполнено.',
            events,
        }
    }

    public dropLootForDeaths(
        ...args: Parameters<WorldDeathLoot['resolve']>
    ): GameEventPayload[] {
        return this.deathLoot.resolve(...args)
    }

    public finalizeDeath(
        ...args: Parameters<WorldDeathLoot['finalize']>
    ): GameEventPayload[] {
        return this.deathLoot.finalize(...args)
    }

    public advanceCorpseReturns(now: number): GameEventPayload[] {
        return this.deathLoot.returns.advance(now, this.containers.invalidate)
    }

    public spoilFood(now: number): void {
        for (const chest of this.chests.values()) {
            spoilInventoryInPlace(chest.contents, now)
        }
        for (const loose of this.looseItems.values()) {
            loose.item = spoilExpiredItem(loose.item, now)
        }
    }

    public readonly corpseAwaitingReturn = (chestId: string) =>
        this.deathLoot.returns.hasPending(chestId)

    public openChestById(
        actor: GameCharacter,
        chestId: string,
        now = Date.now()
    ): GameEventPayload[] {
        return this.containers.handle(
            actor,
            { type: 'open_chest', chestId },
            now
        )
    }

    public openChestsHitBy(actor: GameCharacter): GameEventPayload[] {
        return fixedLootContainersHitBy(
            this.chests.values(),
            actor,
            this.navigation
        ).flatMap((chest) => this.openChest(actor, chest))
    }

    public snapshotItems(): WorldItemSnapshot[] {
        return Array.from(this.looseItems.values(), snapshotLooseItem)
    }

    public readonly snapshotHarvestDrops = (
        actorId: string
    ): WorldItemSnapshot[] =>
        [...this.looseItems.values()]
            .filter((item) => item.harvestedBy === actorId)
            .map(snapshotLooseItem)

    public snapshotChests(
        now = Date.now(),
        observer?: GameCharacter
    ): WorldChestSnapshot[] {
        return snapshotWorldContainers(
            this.chests,
            this.deathLoot,
            this.navigation,
            now,
            observer?.locationId === this.locationId ? observer : undefined
        )
    }

    private stashInventoryItem(
        player: GameCharacter,
        itemInstanceId: string,
        now: number
    ): GameEventPayload[] {
        const chest = findNearestChest(
            [...this.chests.values()].filter(isFixedLootContainer),
            player.position,
            player.inventory.find((item) => item.instanceId === itemInstanceId)
                ?.itemId
        )
        return this.containers.stash(player, chest?.id, itemInstanceId, now)
    }

    private openChest(
        actor: GameCharacter,
        chest: WorldChest
    ): GameEventPayload[] {
        this.containers.invalidate(chest.id)
        return revealChestContents(
            actor,
            chest,
            (item, position) =>
                this.dropAtReachablePosition(item, position, actor.position)
                    .position
        )
    }

    public readonly dropItemNear = (
        item: InventoryItemInstance,
        origin: Vector2,
        harvestedBy?: string
    ): Vector2 => this.dropNear(item, origin, harvestedBy).position

    public dropNear(
        item: InventoryItemInstance,
        origin: Vector2,
        harvestedBy?: string
    ): LooseWorldItem {
        const position = dropPosition(origin, this.nextLooseItemIndex)
        return this.dropAtReachablePosition(item, position, origin, harvestedBy)
    }

    private dropAtReachablePosition(
        item: InventoryItemInstance,
        position: Vector2,
        origin: Vector2,
        harvestedBy?: string
    ): LooseWorldItem {
        const landed = looseItemLanding(this.navigation, position, origin)
        const id = `${this.locationId}:world_item_${String(this.nextLooseItemIndex)}`
        this.nextLooseItemIndex += 1
        const looseItem = {
            id,
            item: spoilExpiredItem(item, this.realNow()),
            position: landed,
            harvestedBy,
        }
        this.looseItems.set(id, looseItem)
        resolveBoneDrop(
            looseItem,
            this.looseItems,
            this.navigation,
            this.raiseBoneSkeletons
        )
        return looseItem
    }
}
