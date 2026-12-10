import {
    type AuthoredPhrase,
    authoredPhrase,
    type ChestClientMessage,
    type ChestContainerSnapshot,
    type GameEventPayload,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import {
    chestCapacity,
    chestHasLoot,
    chestNotice,
    chestOpened,
    chestOpenRefusalPhrase,
    chestPickup,
    type WorldChest,
} from './chestInteraction'
import { stashChestItem } from './chestStash'
import { CorpseReturns } from './corpseReturns'
import type { CorpseWallet } from './corpseWallet'
import { spoilInventoryInPlace } from './foodSpoilage'
import { knowsHerbalism } from './herbalism'
import { observeHerbItem } from './herbObservation'
import { snapshotItem, transferInventoryItem } from './inventory'
import { resetMartyrStreak } from './martyr'
import { cancelMovementMode } from './movementActions'
import type { NavigationService } from './navigation'
import { cartCargoRefusal, parkCart } from './worldCart'
import { snapshotContainerLabel } from './worldChest'
import { withWorldSound } from './worldSound'

/** Views are private; the item instances remain in the shared world chest. */
export class ChestContainers {
    private readonly viewers = new Map<string, string>()

    public constructor(
        private readonly chests: Map<string, WorldChest>,
        private readonly navigation: NavigationService,
        private readonly locationId: string,
        private readonly wallet?: CorpseWallet,
        private readonly corpseReturns = new CorpseReturns(chests, wallet),
        private readonly realNow = Date.now
    ) {}

    public register(chest: WorldChest): void {
        if (!this.chests.has(chest.id)) {
            this.chests.set(chest.id, chest)
        }
    }

    public removeEmpty(id: string): void {
        const chest = this.chests.get(id)
        if (chest !== undefined && !chestHasLoot(chest)) {
            this.invalidate(id)
            this.chests.delete(id)
        }
    }

    public ritualChest(id: string): WorldChest | undefined {
        const chest = this.chests.get(id)
        return chest?.kind === undefined || chest.kind === 'chest'
            ? chest
            : undefined
    }

    public handle(
        actor: GameCharacter,
        message: ChestClientMessage,
        now = Date.now()
    ): GameEventPayload[] {
        if (message.type === 'close_chest') {
            if (this.viewers.get(actor.id) === message.chestId) {
                this.close(actor.id)
            }
            return []
        }
        const chest = this.chests.get(message.chestId)
        const refusal = this.refusal(actor, chest, now)
        if (refusal !== undefined || chest === undefined) {
            this.close(actor.id)
            return chestNotice(actor.id, refusal)
        }
        const returning = this.corpseReturns.beforeInteraction(
            chest.id,
            actor.id,
            now,
            this.invalidate
        )
        if (returning !== undefined) {
            return returning
        }
        spoilInventoryInPlace(chest.contents, this.realNow())
        if (message.type === 'open_chest') {
            parkCart(actor)
            cancelCharacterControl(actor)
            actor.clearPath()
            actor.setMoveInput({ x: 0, y: 0 })
            cancelMovementMode(actor)
            this.viewers.set(actor.id, chest.id)
            const wasOpen = chest.opened
            chest.opened = true
            return wasOpen ? [] : [chestOpened(actor, chest)]
        }
        if (this.viewers.get(actor.id) !== chest.id) {
            return chestNotice(actor.id, 'container.openFirst')
        }
        if (message.type === 'put_chest_item') {
            return this.stash(
                actor,
                chest.id,
                message.itemInstanceId,
                now,
                message.quantity
            )
        }
        const events = this.take(actor, chest, message)
        if (chest.kind === 'corpse') {
            this.removeEmpty(chest.id)
        }
        return events
    }

    public stash(
        actor: GameCharacter,
        chestId: string | undefined,
        instanceId: string,
        now = Date.now(),
        quantity?: number
    ): GameEventPayload[] {
        const chest =
            chestId === undefined ? undefined : this.chests.get(chestId)
        const refusal = this.refusal(actor, chest, now)
        if (refusal !== undefined || chest === undefined) {
            return chestNotice(actor.id, refusal)
        }
        spoilInventoryInPlace(actor.inventory, this.realNow())
        return stashChestItem(actor, chest, instanceId, quantity)
    }

    public snapshot(
        actor: GameCharacter | undefined,
        now = Date.now()
    ): ChestContainerSnapshot | null {
        if (actor === undefined) {
            return null
        }
        const id = this.viewers.get(actor.id)
        if (id === undefined) {
            return null
        }
        const chest = this.chests.get(id)
        if (
            chest === undefined ||
            this.refusal(actor, chest, now) !== undefined
        ) {
            this.close(actor.id)
            return null
        }
        spoilInventoryInPlace(chest.contents, this.realNow())
        const capacity = chestCapacity(chest)
        return {
            chestId: chest.id,
            items: chest.contents.map((item) =>
                observeHerbItem(snapshotItem(item), knowsHerbalism(actor))
            ),
            ...(capacity === undefined ? {} : { capacity }),
            ...snapshotContainerLabel(chest),
            ...(chest.kind !== undefined
                ? {
                      kind: chest.kind,
                      title: chest.title,
                      gold: chest.gold ?? 0,
                  }
                : {}),
        }
    }

    public close(actorId: string): void {
        this.viewers.delete(actorId)
    }

    public readonly invalidate = (chestId: string): void => {
        for (const [actorId, id] of this.viewers) {
            if (id === chestId) {
                this.close(actorId)
            }
        }
    }

    public update(
        characters: ReadonlyMap<string, GameCharacter>,
        now: number
    ): void {
        for (const actorId of this.viewers.keys()) {
            const actor = characters.get(actorId)
            if (actor === undefined) {
                this.close(actorId)
            } else {
                this.snapshot(actor, now)
            }
        }
    }

    private refusal(
        actor: GameCharacter,
        chest: WorldChest | undefined,
        now: number
    ): AuthoredPhrase | undefined {
        if (chest?.kind === 'cart') {
            return cartCargoRefusal(actor, chest, this.navigation, now)
        }
        return chest === undefined
            ? authoredPhrase('container.chestNotInLocation')
            : chestOpenRefusalPhrase(
                  actor,
                  chest.position,
                  this.navigation,
                  this.locationId,
                  now,
                  chest.bounds
              )
    }

    private takeOne(
        actor: GameCharacter,
        chest: WorldChest,
        instanceId: string
    ): GameEventPayload[] {
        if (!chest.contents.some((item) => item.instanceId === instanceId)) {
            return chestNotice(actor.id, 'container.itemAlreadyTaken')
        }
        const item = transferInventoryItem(
            chest.contents,
            actor.inventory,
            instanceId
        )
        if (item === undefined) {
            return chestNotice(actor.id, 'container.noBagSpace')
        }
        this.corpseReturns.itemTaken(chest, item.instanceId)
        return [chestPickup(actor, chest, item)]
    }

    private take(
        actor: GameCharacter,
        chest: WorldChest,
        message: ChestClientMessage
    ): GameEventPayload[] {
        if (message.type === 'take_chest_gold') {
            return this.takeGold(actor, chest)
        }
        const events =
            message.type === 'take_chest_item'
                ? this.takeOne(actor, chest, message.itemInstanceId)
                : [
                      ...this.takeAll(actor, chest),
                      ...this.takeGold(actor, chest),
                  ]
        const first = events[0]
        if (first?.kind === 'item_pickup') {
            parkCart(actor)
            withWorldSound(first, 'pickup', this.locationId, actor.position)
        }
        return events
    }

    private takeGold(
        actor: GameCharacter,
        chest: WorldChest
    ): GameEventPayload[] {
        const amount = chest.gold ?? 0
        if (
            amount === 0 ||
            this.wallet?.creditLootGold(actor.id, amount) !== true
        ) {
            return []
        }
        parkCart(actor)
        resetMartyrStreak(actor)
        chest.gold = 0
        return chestNotice(
            actor.id,
            authoredPhrase('container.goldTaken', { gold: amount })
        )
    }

    private takeAll(
        actor: GameCharacter,
        chest: WorldChest
    ): GameEventPayload[] {
        const events: GameEventPayload[] = []
        for (const candidate of [...chest.contents]) {
            const item = transferInventoryItem(
                chest.contents,
                actor.inventory,
                candidate.instanceId
            )
            if (item === undefined) {
                continue
            }
            this.corpseReturns.itemTaken(chest, item.instanceId)
            events.push(chestPickup(actor, chest, item))
        }
        if (chest.contents.length > 0) {
            events.push(
                ...chestNotice(
                    actor.id,
                    chest.kind === 'cart'
                        ? 'container.overflowCart'
                        : 'container.overflowChest'
                )
            )
        }
        return events
    }
}
