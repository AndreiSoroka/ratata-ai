import {
    ASH_RITE_RULES,
    containerBounds,
    type GameEventPayload,
    type ItemId,
    legacyContainerTitle,
    type Vector2,
} from '@my-game-ratata/contracts'

import { ashSummoner } from './ashSkeletonState'
import type { GameCharacter } from './character'
import { canAbandonLife, shouldRetireCharacter } from './characterLife'
import { chestHasLoot, type WorldChest } from './chestInteraction'
import { CorpseReturns } from './corpseReturns'
import { corpseReturnTrophy } from './corpseReturnTrophy'
import { type CorpseWallet, transferCorpseGold } from './corpseWallet'
import { isCurrentDeathEvent } from './damageEvents'
import { currentDeathIsPermanent } from './deathCause'
import {
    corpseId,
    corpsePossessions,
    type EdibleCorpse,
    EdibleCorpses,
} from './edibleCorpses'
import type { InventoryItemInstance } from './inventory'
import { createWorldCorpse } from './worldChest'
import { withWorldSound } from './worldSound'

/** Corpses outlive rendered characters; resolved receipts outlive emptied corpses. */
export class WorldDeathLoot {
    private readonly resolved = new Set<string>()
    private readonly remains = new Map<string, WorldChest>()
    public readonly returns: CorpseReturns
    public readonly edibleCorpses: EdibleCorpses

    public constructor(
        private readonly locationId: string,
        private readonly containers: Map<string, WorldChest>,
        private readonly wallet?: CorpseWallet
    ) {
        this.returns = new CorpseReturns(containers, wallet)
        this.edibleCorpses = new EdibleCorpses(
            locationId,
            (id) => this.containers.has(id) || this.remains.has(id)
        )
    }

    public resolve(
        events: GameEventPayload[],
        find: (id: string) => GameCharacter | undefined,
        kaplyaAlly: (target: GameCharacter) => boolean = () => false
    ): GameEventPayload[] {
        return events.flatMap((event) => {
            if (event.kind !== 'death' || event.targetId === undefined) {
                return []
            }
            const target = find(event.targetId)
            if (target === undefined || !isCurrentDeathEvent(event, target)) {
                return []
            }
            const id = corpseId(target)
            this.edibleCorpses.remember(
                target,
                id,
                kaplyaAlly(target),
                this.resolved.has(id)
            )
            const returnTrophy = corpseReturnTrophy(target)
            return currentDeathIsPermanent(target) && returnTrophy === undefined
                ? []
                : this.transfer(
                      target,
                      returnTrophy === undefined,
                      returnTrophy
                  )
        })
    }

    public consumeEdibleCorpse(
        actor: GameCharacter,
        id: string
    ): (EdibleCorpse & { items: InventoryItemInstance[] }) | undefined {
        const corpse = this.edibleCorpses.get(id)
        if (corpse === undefined) {
            return undefined
        }
        const loot = this.containers.get(id) ?? this.remains.get(id)
        const settled = this.resolved.has(id)
        const settledGold = settled ? (loot?.gold ?? 0) : undefined
        if (
            !transferCorpseGold(
                this.wallet,
                corpse.character.id,
                actor.id,
                settledGold
            )
        ) {
            return undefined
        }

        const items = settled
            ? (loot?.contents ?? [])
            : corpsePossessions(corpse.character).contents
        if (!settled) {
            corpse.character.inventory.length = 0
            corpse.character.equipment = {}
        }
        if (loot !== undefined) {
            loot.gold = 0
            loot.contents = []
            delete loot.ashRemains
        }
        this.returns.cancelDeath(corpse.character)
        this.containers.delete(id)
        this.remains.delete(id)
        this.edibleCorpses.forget(id)
        this.resolved.add(id)
        return { ...corpse, items }
    }

    /** Must run before retirement clears items and the adventure wallet. */
    public finalize(
        target: GameCharacter,
        now: number,
        abandoned = false,
        options: { ashRemains?: boolean } = {}
    ): GameEventPayload[] {
        if (
            !shouldRetireCharacter(target, now) &&
            !(abandoned && canAbandonLife(target))
        ) {
            return []
        }
        const allowAshRemains = options.ashRemains !== false
        const defeated = this.returns.consumeFinalDefeat(target)
        if (defeated !== undefined) {
            if (allowAshRemains && canLeaveAshRemains(target)) {
                this.recordAshRemains(
                    defeated.chest,
                    target,
                    Math.max(now, defeated.prayerUntil)
                )
            }
            return []
        }
        return this.transfer(target, allowAshRemains)
    }

    public seedRemains(id: string, position: Vector2): void {
        if (this.containers.has(id) || this.resolved.has(id)) {
            return
        }
        this.resolved.add(id)
        const label = { kind: 'bones' } as const
        const chest: WorldChest = {
            id,
            kind: 'corpse',
            title: legacyContainerTitle(label),
            label,
            contents: [],
            opened: false,
            position: { ...position },
            corpse: { characterId: id, visualId: 'skeleton', facing: 'down' },
            ashRemains: { readyAt: 0, expiresAt: Infinity },
        }
        this.remains.set(id, chest)
    }

    public raisableRemains(id: string, now: number): WorldChest | undefined {
        const chest = this.remains.get(id)
        const remains = chest?.ashRemains
        return remains !== undefined &&
            now >= remains.readyAt &&
            now < remains.expiresAt &&
            sameDeath(remains.death)
            ? chest
            : undefined
    }

    public raisableCorpses(now: number): WorldChest[] {
        return [...this.remains.values()].filter(
            (chest) => this.raisableRemains(chest.id, now) !== undefined
        )
    }

    public consumeRemains(id: string, now: number): WorldChest | undefined {
        const chest = this.raisableRemains(id, now)
        if (chest === undefined) {
            return undefined
        }
        delete chest.ashRemains
        chest.label = { kind: 'remains' }
        chest.title = legacyContainerTitle(chest.label)
        this.remains.delete(id)
        this.edibleCorpses.forget(id)
        return chest
    }

    public advanceRemains(now: number): void {
        for (const [id, chest] of this.remains) {
            const remains = chest.ashRemains
            if (
                remains !== undefined &&
                now < remains.expiresAt &&
                sameDeath(remains.death)
            ) {
                continue
            }
            delete chest.ashRemains
            this.remains.delete(id)
        }
        this.edibleCorpses.prune()
    }

    private transfer(
        target: GameCharacter,
        allowAshRemains: boolean,
        returnTrophy?: ItemId
    ): GameEventPayload[] {
        const id = corpseId(target)
        if (
            target.alive ||
            target.locationId !== this.locationId ||
            target.deathSequence === 0 ||
            this.resolved.has(id)
        ) {
            return []
        }
        this.resolved.add(id)
        const { contents, trophy } = corpsePossessions(target, returnTrophy)
        const gold = this.wallet?.drainGold(target.id) ?? 0
        return this.storeCorpse(
            target,
            id,
            contents,
            gold,
            allowAshRemains,
            returnTrophy === undefined ? undefined : trophy
        )
    }

    private storeCorpse(
        target: GameCharacter,
        id: string,
        contents: WorldChest['contents'],
        gold: number,
        allowAshRemains: boolean,
        returnTrophy?: InventoryItemInstance
    ): GameEventPayload[] {
        const chest = createWorldCorpse(target, id, contents, gold)
        if (returnTrophy !== undefined) {
            this.returns.register(
                target,
                chest,
                returnTrophy.instanceId,
                target.equipment
            )
        } else if (allowAshRemains && canLeaveAshRemains(target)) {
            this.recordAshRemains(chest, target, target.reviveUntil)
        }
        target.inventory.length = 0
        target.equipment = {}
        if (!chestHasLoot(chest)) {
            return []
        }
        this.containers.set(id, chest)
        return [
            withWorldSound(
                { kind: 'item_drop', targetId: target.id, chestId: id },
                'drop',
                this.locationId,
                chest.position,
                { sourceBounds: containerBounds(chest.position) }
            ),
        ]
    }

    private recordAshRemains(
        chest: WorldChest,
        actor: GameCharacter,
        readyAt: number
    ): void {
        chest.ashRemains = {
            readyAt,
            expiresAt: readyAt + ASH_RITE_RULES.remainsDurationMs,
            death: { actor, sequence: actor.deathSequence },
        }
        this.remains.set(chest.id, chest)
    }
}

function canLeaveAshRemains(target: GameCharacter): boolean {
    return (
        target.archetype !== 'fat_zombie' &&
        target.controllerKind !== 'network_player' &&
        target.soul.controlSource !== 'human' &&
        target.trainingTarget === undefined &&
        ashSummoner(target) === undefined &&
        (target.creatureType === 'humanoid' || target.creatureType === 'undead')
    )
}

function sameDeath(
    death: NonNullable<WorldChest['ashRemains']>['death']
): boolean {
    return (
        death === undefined ||
        (!death.actor.alive && death.actor.deathSequence === death.sequence)
    )
}
