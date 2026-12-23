import {
    FURNACE_DURATION_MS,
    FURNACE_FUEL_OPTIONS,
    type FurnaceClientMessage,
    type FurnaceSnapshot,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { AdventureActionResult } from './adventureTrading'
import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import type { CityEconomyService } from './cityEconomy'
import {
    clearFurnaceActivity,
    setFurnaceActivity,
    stillAttendingFurnace,
} from './furnaceActivity'
import type { Batch, PublicIron, Receipt } from './furnaceBatches'
import {
    acceptFurnaceCommand as accepted,
    consumePlayerFurnaceMaterials,
} from './furnacePlayerCommands'
import {
    addInventoryItem,
    countInventoryItem,
    createItemInstance,
} from './inventory'
import type { NavigationService } from './navigation'
import { rejectAdventureAction as rejected, setAuthoredNotice } from './notices'
import { WAREHOUSE_FUEL_RESERVE } from './warehouseFuelReserve'
import type { WorldObjectDefinition } from './worldObjectData'
import { workstationReachable } from './worldObjectReach'
import type { WorldObjects } from './worldObjects'

const smithId = 'npc_smith_1'
const warehouseIron = 6
const warehouseCosts = { iron_ore: 1, ...FURNACE_FUEL_OPTIONS.wood } as const

export class FurnaceService {
    private readonly batches = new Map<string, Batch | PublicIron>()
    private readonly receipts = new WeakMap<
        GameCharacter,
        Map<string, Receipt>
    >()

    public constructor(
        private readonly objects: () => WorldObjects,
        private readonly economy: CityEconomyService,
        private readonly stateFor: (id: string) => PlayerAdventure
    ) {}

    public snapshot(id: string): FurnaceSnapshot {
        const active = this.batches.get(id)
        if (active === undefined) {
            return { status: 'idle' }
        }
        return active.kind === 'batch'
            ? { status: 'working', readyAt: active.readyAt }
            : { status: 'ready' }
    }

    public handle(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: FurnaceClientMessage,
        navigation: NavigationService | undefined,
        now: number
    ): AdventureActionResult {
        const signature = JSON.stringify(message)
        const receipts = this.receipts.get(actor) ?? new Map<string, Receipt>()
        const previous = receipts.get(message.requestId)
        if (previous !== undefined) {
            return previous.signature === signature
                ? previous.result
                : rejected(state, 'furnace.requestUsed')
        }
        const site = this.objects().workstation(
            'furnace',
            actor.locationId,
            message.furnaceId
        )
        const result =
            !actor.connected ||
            site === undefined ||
            !workstationReachable(actor, site, navigation, now)
                ? rejected(state, 'furnace.unavailable')
                : message.type === 'furnace_collect'
                  ? this.collect(actor, state, site)
                  : this.startPlayer(actor, state, site, message, now)
        receipts.set(message.requestId, { signature, result })
        this.receipts.set(actor, receipts)
        return result
    }

    private collect(
        actor: GameCharacter,
        state: PlayerAdventure,
        site: WorldObjectDefinition
    ): AdventureActionResult {
        const output = this.batches.get(site.id)
        if (output?.kind !== 'public_iron') {
            return rejected(state, 'furnace.noIron')
        }
        if (!addInventoryItem(actor.inventory, output.iron)) {
            return rejected(state, 'notice.noCraftingSpace')
        }
        this.batches.delete(site.id)
        return accepted(state, 'furnace.collected')
    }

    private startPlayer(
        actor: GameCharacter,
        state: PlayerAdventure,
        site: WorldObjectDefinition,
        {
            input,
            fuel,
        }: Extract<FurnaceClientMessage, { type: 'furnace_start' }>,
        now: number
    ): AdventureActionResult {
        if (this.batches.has(site.id)) {
            return rejected(state, 'furnace.busy')
        }
        const failure = consumePlayerFurnaceMaterials(actor, input, fuel)
        if (failure !== undefined) {
            return rejected(state, failure)
        }
        this.begin(actor, site, false, now)
        return accepted(state, 'furnace.started')
    }

    public attendingAsSmith(actor: GameCharacter): boolean {
        const site = this.objects().workstation(
            'furnace',
            actor.spawnLocationId
        )
        const active =
            site === undefined ? undefined : this.batches.get(site.id)
        return (
            active?.kind === 'batch' &&
            active.warehouse &&
            active.attendance?.actor === actor
        )
    }

    public smithWorksite(
        actor: GameCharacter
    ): WorldObjectDefinition | undefined {
        const site = this.objects().workstation(
            'furnace',
            actor.spawnLocationId
        )
        return actor.id === smithId &&
            site !== undefined &&
            this.canSupplySmith(site)
            ? site
            : undefined
    }

    public startSmith(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        navigation: NavigationService,
        now: number
    ): boolean {
        if (
            this.smithWorksite(actor)?.id !== site.id ||
            !workstationReachable(actor, site, navigation, now)
        ) {
            return false
        }
        const city = site.locationId
        if (
            !this.economy.consumeWarehouseMaterials(
                city,
                warehouseCosts,
                now,
                WAREHOUSE_FUEL_RESERVE
            )
        ) {
            return false
        }
        const before = this.batches.get(site.id)
        if (before?.kind === 'public_iron') {
            this.economy.depositWarehouseMaterials(
                city,
                [before.iron],
                'scrap',
                now
            )
        }
        this.begin(actor, site, true, now)
        return true
    }

    public update(
        now: number,
        navigationFor: (id: string) => NavigationService
    ): void {
        for (const active of this.batches.values()) {
            if (active.kind === 'batch') {
                this.advance(active, now, navigationFor)
            }
        }
    }

    private advance(
        active: Batch,
        now: number,
        navigationFor: (id: string) => NavigationService
    ): void {
        const attendance = active.attendance
        if (
            attendance !== undefined &&
            !stillAttendingFurnace(
                attendance,
                active.site,
                active.warehouse,
                navigationFor(active.site.locationId),
                now
            )
        ) {
            clearFurnaceActivity(attendance.actor, active.site.id)
            delete active.attendance
        }
        if (now >= active.readyAt) {
            this.complete(active, now)
        }
    }

    private canSupplySmith({
        id,
        locationId: city,
    }: WorldObjectDefinition): boolean {
        const economy = this.economy
        const stock = economy.questInventory(city)
        if (
            stock === undefined ||
            this.batches.get(id)?.kind === 'batch' ||
            countInventoryItem(stock, 'scrap') >= warehouseIron ||
            economy.hasWorkOrder(smithId) ||
            economy.customerOrders.hasPriority(smithId)
        ) {
            return false
        }
        return economy.warehouseHasMaterials(
            city,
            warehouseCosts,
            WAREHOUSE_FUEL_RESERVE
        )
    }

    private begin(
        actor: GameCharacter,
        site: WorldObjectDefinition,
        warehouse: boolean,
        now: number
    ): void {
        cancelCharacterControl(actor)
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        const readyAt = now + FURNACE_DURATION_MS
        this.batches.set(site.id, {
            kind: 'batch',
            site,
            readyAt,
            attendance: setFurnaceActivity(actor, { id: site.id, readyAt }),
            warehouse,
        })
    }

    private complete(batch: Batch, now: number): void {
        const iron = createItemInstance('scrap')
        const actor = batch.attendance?.actor
        this.batches.set(batch.site.id, {
            kind: 'public_iron',
            site: batch.site,
            iron,
        })
        if (actor !== undefined) {
            clearFurnaceActivity(actor, batch.site.id)
        }
        if (batch.warehouse) {
            if (
                this.economy.depositWarehouseMaterials(
                    batch.site.locationId,
                    [iron],
                    'scrap',
                    now
                )
            ) {
                this.batches.delete(batch.site.id)
            }
            return
        }
        if (actor === undefined) {
            return
        }
        if (addInventoryItem(actor.inventory, iron)) {
            this.batches.delete(batch.site.id)
            setAuthoredNotice(this.stateFor(actor.id), 'furnace.collected')
        } else {
            setAuthoredNotice(this.stateFor(actor.id), 'furnace.ready')
        }
    }
}
