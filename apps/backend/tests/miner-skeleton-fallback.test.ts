import {
    type AdventureResourceNode,
    ARTISAN_MINING_RULES,
    CENTER_LOCATION_ID,
    formatAuthoredText,
    INVENTORY_CAPACITY,
    type PartyClientMessage,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { distance } from '../src/game/math'
import { RewardReservations } from '../src/game/rewardReservations'
import { createWorkerGuildGateway } from '../src/game/roomWorkerRequests'
import { readWorkerActivity } from '../src/game/workerActivityState'
import { required } from './containerTestHelpers'
import { createWorkerDialogues } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

const approachLocation = 'map-2-1'
const mineLocation = 'map-2-0'
const nearStone = stone('near-stone', 1048)
const farStone = stone('far-stone', 1240)

it('keeps the fallback worksite during an accepted swing and reports an actual stun', () => {
    const f = openOreRequest()
    f.until(() => f.commands.length === 1)
    const receipt = readWorkerActivity(f.worker)?.lastResult
    expect(receipt).toMatchObject({ command: 'gather', accepted: true })
    const duringSwing = f.now + 500
    f.until(() => f.now === duringSwing)
    expect(f.worker.isActionLocked(f.now)).toBe(true)
    expect(readWorkerActivity(f.worker)).toMatchObject({
        reason: 'working',
        intent: 'work',
        stage: 'waiting',
        requestId: f.current().id,
        until: f.worker.actionLockUntil,
        worksite: { sourceId: nearStone.id },
        lastResult: receipt,
    })

    f.worker.stunUntil = f.now + 1000
    const duringStun = f.now + 500
    f.until(() => f.now === duringStun)
    expect(readWorkerActivity(f.worker)).toMatchObject({
        reason: 'unavailable',
        stage: 'waiting',
        lastResult: receipt,
    })
    expect(f.commands).toHaveLength(1)
})

it('publishes the blocked route at Mira, works only the nearest stone, and verifies the original vein for one payout', () => {
    const f = openOreRequest()
    expect(f.current()).toMatchObject({
        locationId: mineLocation,
        dangerLocationId: approachLocation,
        stage: 'waiting',
        requiredTrophyItemId: 'bone',
    })
    const offer = required(
        createWorkerGuildGateway(f.requests, () => f.room).list()[0]
    )
    expect(offer.description).toContain('Северные предместья')
    expect(offer.description).toContain('Северная застава')
    const english = formatAuthoredText(required(offer.descriptionMessage), 'en')
    expect(english).toContain('Northern Outskirts')
    expect(english).toContain('Northern Outpost')

    f.until(() => f.stock('stone') === 12)
    expect(f.stock('iron_ore')).toBe(0)
    expect(f.requests.list()).toHaveLength(1)
    expect(
        f.requests.allowsWork(f.worker.id, {
            type: 'gather',
            nodeId: nearStone.id,
        })
    ).toBe(false)
    expect(
        f.requests.allowsWork(f.worker.id, {
            type: 'gather',
            nodeId: f.node.id,
        })
    ).toBe(false)
    expect(f.requests.allowsWork(f.worker.id, 'worker_delivery')).toBe(false)
    expect(
        f.requests.allowsWork(f.worker.id, 'worker_fallback_stone_delivery')
    ).toBe(false)
    expect(f.commands.length).toBeGreaterThan(0)
    expect(
        f.commands.every(
            ({ message, permitted }) =>
                permitted &&
                message.type === 'gather' &&
                message.nodeId === nearStone.id
        )
    ).toBe(true)

    expect(
        f.adventure.economy.consumeWarehouseMaterials(
            CENTER_LOCATION_ID,
            { stone: 1 },
            f.now
        )
    ).toBe(true)
    f.until(
        () =>
            readWorkerActivity(f.worker)?.intent === 'work' &&
            f.worker.hasPath() &&
            distance(f.worker.position, f.clerk.position) > 64
    )
    const { parties } = createWorkerDialogues(f)
    const send = (message: PartyClientMessage) =>
        parties.handle(f.player, message, f.characters.values(), f.now)
    send({ type: 'guild_accept', questId: f.current().id })
    const { instanceId } = required(parties.snapshot(f.player.id).activeJobs[0])
    f.player.inventory.push(createItemInstance('bone'))
    send({ type: 'guild_report', instanceId })
    expect(f.current()).toMatchObject({
        stage: 'outbound',
        proofAccepted: true,
    })
    expect(f.worker.hasPath()).toBe(false)
    expect(countInventoryItem(f.player.inventory, 'bone')).toBe(0)
    f.until(() => f.current().stage === 'waiting')
    send({ type: 'guild_turn_in', instanceId })
    expect(f.adventure.walletFor(f.player.id).gold).toBe(0)

    f.enemy.applyDamage(f.enemy.hp, f.now)
    send({ type: 'guild_report', instanceId })
    expect(f.current().stage).toBe('outbound')
    const beforeTrial = f.commands.length
    f.until(() => f.current().stage === 'ready')
    const trial = f.commands.slice(beforeTrial)
    expect(trial.length).toBeGreaterThan(0)
    expect(
        trial.every(
            ({ message, locationId, permitted }) =>
                permitted &&
                message.type === 'gather' &&
                message.nodeId === f.node.id &&
                locationId === mineLocation
        )
    ).toBe(true)
    expect(trial.at(-1)?.result.events).toContainEqual(
        expect.objectContaining({ kind: 'resource_gather', itemId: 'stone' })
    )
    expect(countInventoryItem(f.worker.inventory, 'iron_ore')).toBe(0)
    expect(f.worker.locationId).toBe(CENTER_LOCATION_ID)
    send({ type: 'guild_turn_in', instanceId })
    send({ type: 'guild_turn_in', instanceId })
    expect(f.current().stage).toBe('completed')
    expect(f.adventure.walletFor(f.player.id).gold).toBe(30)
    expect(
        f.requests.allowsWork(f.worker.id, 'worker_fallback_stone_delivery')
    ).toBe(false)
})

it('leaves a farther stone alone when the nearest approach becomes dangerous in transit', () => {
    const f = openOreRequest()
    f.until(
        () => f.worker.hasPath() && f.worker.locationId === CENTER_LOCATION_ID
    )
    f.enemy.locationId = CENTER_LOCATION_ID
    f.enemy.position = { x: nearStone.position.x, y: nearStone.position.y + 42 }
    f.until(
        () =>
            distance(f.worker.position, f.clerk.position) <= 64 &&
            !f.worker.hasPath()
    )
    const parked = { ...f.worker.position }
    for (let tick = 0; tick < 220; tick += 1) {
        f.tick()
    }

    expect(f.current().stage).toBe('waiting')
    expect(f.requests.list()).toHaveLength(1)
    expect(f.worker.position).toEqual(parked)
    expect(distance(f.worker.position, f.clerk.position)).toBeGreaterThan(12)
    expect(f.commands).toHaveLength(0)
    expect(f.stock('stone')).toBe(10)

    f.enemy.applyDamage(f.enemy.hp, f.now)
    f.until(() => f.commands.length > 0)
    expect(f.commands[0]?.message).toMatchObject({
        type: 'gather',
        nodeId: nearStone.id,
    })
})

it.each([1, 2])(
    'rechecks warehouse space after %i extra stone arrives and keeps reserved cargo',
    (added) => {
        const f = openOreRequest()
        const ore = createItemInstance('iron_ore')
        const reservedStone = createItemInstance('stone')
        f.worker.inventory.push(ore, reservedStone)
        const reservations = new RewardReservations()
        expect(
            reservations.reserve(
                'promised-stone',
                {
                    inventory: f.worker.inventory,
                    wallet: f.adventure.walletFor(f.worker.id),
                },
                0,
                [{ instanceId: reservedStone.instanceId, quantity: 1 }]
            )
        ).toBe(true)

        f.until(
            () =>
                readWorkerActivity(f.worker)?.intent === 'deliver' &&
                distance(f.worker.position, f.clerk.position) > 64
        )
        const carried = countInventoryItem(f.worker.inventory, 'stone')
        addStock(f, added)
        f.until(
            () =>
                f.stock('stone') === 12 &&
                distance(f.worker.position, f.clerk.position) <= 64 &&
                !f.worker.hasPath()
        )
        expect(countInventoryItem(f.worker.inventory, 'stone')).toBe(
            carried - (2 - added)
        )
        expect(f.worker.inventory).toContainEqual(reservedStone)
        expect(f.worker.inventory).toContainEqual(ore)
        expect(f.stock('iron_ore')).toBe(0)
        expect(f.current().stage).toBe('waiting')
    }
)

it('does not spend the two slots needed to verify the ore vein on fallback stone', () => {
    const f = openOreRequest()
    f.worker.inventory.push(
        ...Array.from({ length: INVENTORY_CAPACITY - 2 }, () =>
            createItemInstance('food')
        )
    )
    for (let tick = 0; tick < 220; tick += 1) {
        f.tick()
    }
    expect(f.commands).toHaveLength(0)
    expect(f.worker.inventory).toHaveLength(INVENTORY_CAPACITY - 2)
    expect(f.stock('stone')).toBe(10)
    expect(f.current().stage).toBe('waiting')
})

it('waits with a broken pickaxe instead of repeatedly walking to the stone', () => {
    const f = openOreRequest()
    required(f.worker.equipment.weapon).durability = 0
    const walkedAtReport = f.movedPixels

    for (let tick = 0; tick < 320; tick += 1) {
        f.tick()
    }

    expect(f.commands).toHaveLength(0)
    expect(f.movedPixels - walkedAtReport).toBeLessThan(16)
    expect(f.current().stage).toBe('waiting')
    expect(f.current().reason).toMatch(/кирк/iu)
    expect(f.worker.hasPath()).toBe(false)
})

it('switches back to the nearest stone when its temporary path obstruction clears', () => {
    const f = openOreRequest()
    const navigation = f.room.navigationFor(f.clerk)
    const cells = navigation.cellsInBounds({
        x: nearStone.position.x - 64,
        y: nearStone.position.y - 64,
        width: 128,
        height: 128,
    })
    const setObstruction = (solid: boolean) =>
        navigation.applyDungeonReveal(
            cells.map((index) => ({
                index,
                solid,
                floorGid: 0,
                wallGid: 0,
                surfaceGid: 0,
            }))
        )
    setObstruction(true)
    expect(
        f.adventure.economy.consumeWarehouseMaterials(
            CENTER_LOCATION_ID,
            { stone: 10 },
            f.now
        )
    ).toBe(true)
    const struck = (nodeId: string) =>
        f.commands.some(
            ({ message }) =>
                message.type === 'gather' && message.nodeId === nodeId
        )
    f.until(() => struck(farStone.id))
    expect(struck(nearStone.id)).toBe(false)
    setObstruction(false)
    f.until(() => struck(nearStone.id))

    expect(
        f.adventure.resourceSnapshot(CENTER_LOCATION_ID, farStone.id)[0]
            ?.remaining
    ).toBeGreaterThan(0)
    expect(f.current().stage).toBe('waiting')
})

it('waits for the exhausted original vein even when another iron vein is nearby', () => {
    const alternate = {
        ...stone('alternate-vein', 460),
        kind: 'iron_ore' as const,
        locationId: mineLocation,
        position: { x: 460, y: 744 },
        bounds: { x: 452, y: 728, width: 16, height: 16 },
    }
    const f = openOreRequest({ sourceRemaining: 1, alternate })
    f.enemy.applyDamage(f.enemy.hp, f.now)
    f.player.equipment.weapon = createItemInstance('pickaxe')
    f.player.locationId = mineLocation
    f.player.position = { x: f.node.position.x + 32, y: f.node.position.y }
    for (
        let strike = 0;
        strike < ARTISAN_MINING_RULES.baseStrikes;
        strike += 1
    ) {
        expect(
            f.room.requestAdventure(
                f.player,
                { type: 'gather', nodeId: f.node.id },
                f.now
            ).accepted
        ).toBe(true)
        f.now += 2_000
    }
    expect(
        f.adventure.resourceSnapshot(mineLocation, f.node.id)[0]?.phase
    ).toBe('depleted')
    f.player.locationId = CENTER_LOCATION_ID
    f.player.position = { ...f.clerk.position }
    f.player.inventory.push(createItemInstance('bone'))
    f.accept()
    expect(f.report()).toBeNull()
    const prior = f.commands.length

    f.until(
        () => f.current().reason === 'Исходная рудная жила пока недоступна.'
    )
    expect(f.current()).toMatchObject({ stage: 'working', proofAccepted: true })
    expect(f.commands).toHaveLength(prior)
    expect(
        f.adventure.resourceSnapshot(mineLocation, alternate.id)[0]?.remaining
    ).toBe(8)
    expect(
        f.requests.checkTurnIn(f.current().id, 'solo:hero', f.room, f.now)
    ).not.toBeNull()
})

function openOreRequest({
    sourceRemaining = 8,
    alternate,
}: {
    sourceRemaining?: number
    alternate?: AdventureResourceNode
} = {}): WorkerSimulation {
    let roll = 0
    const f = new WorkerSimulation('miner', {
        ironMine: true,
        mineRandom: () => (roll++ % 2 === 0 ? 0.99 : 0),
        workerIdentity: { id: 'npc_miner_1', nickname: 'Каменщик Гордей' },
        workerStart: {
            locationId: CENTER_LOCATION_ID,
            position: { x: 768, y: 180 },
        },
        worksiteLocationId: mineLocation,
        sourceRemaining,
        additionalSources:
            alternate === undefined
                ? [farStone, nearStone]
                : [farStone, nearStone, alternate],
    })
    f.enemy.alive = false
    addStock(f, 10 - f.stock('stone'))
    f.until(() => f.worker.locationId === approachLocation)
    f.enemy.locationId = approachLocation
    f.enemy.position = {
        x: f.worker.position.x + 48,
        y: f.worker.position.y - 48,
    }
    f.enemy.alive = true
    f.attack()
    f.until(() => f.requests.forWorker(f.worker.id) !== null)
    expect(f.current().stage).toBe('reporting')
    expect(f.requests.list()).toEqual([])
    f.until(() => f.requests.list().length === 1)
    expect(f.worker.locationId).toBe(CENTER_LOCATION_ID)
    expect(f.reports).toHaveLength(1)
    return f
}

function addStock(f: WorkerSimulation, quantity: number): void {
    const stone = Array.from({ length: quantity }, () =>
        createItemInstance('stone')
    )
    expect(
        f.adventure.economy.depositWarehouseMaterials(
            CENTER_LOCATION_ID,
            stone,
            'stone',
            f.now
        )
    ).toBe(true)
}

function stone(id: string, x: number): AdventureResourceNode {
    return {
        id,
        locationId: CENTER_LOCATION_ID,
        kind: 'stone',
        source: 'stone',
        phase: 'ready',
        remaining: 8,
        position: { x, y: 96 },
        bounds: { x: x - 8, y: 80, width: 16, height: 16 },
    }
}
