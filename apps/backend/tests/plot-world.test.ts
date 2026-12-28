import {
    type AdventureClientMessage,
    CENTER_LOCATION_ID,
    compilePlot,
    type DoorAction,
    FURNACE_DURATION_MS,
    INVENTORY_CAPACITY,
    type PlotPiece,
    type PlotSnapshot,
} from '@my-game-ratata/contracts'
import { expect, it, vi } from 'vitest'

import { AdventureService } from '../src/game/adventure'
import { prepareAdventureBroadcast } from '../src/game/adventureViews'
import type { GameCharacter } from '../src/game/character'
import { snapshotControl } from '../src/game/characterControl'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
    snapshotItem,
    transferInventoryItem,
} from '../src/game/inventory'
import { parseClientMessage } from '../src/game/messages'
import { giveDeed, hasDeed, voidDeed } from '../src/game/plotItems'
import { PlotWorld } from '../src/game/plotWorld'
import { WorldLocations } from '../src/game/worldLocations'
import { chestHero, chestNavigation } from './chestTestHelpers'
import { required } from './containerTestHelpers'

const city = CENTER_LOCATION_ID
const house = {
    x: 1,
    y: 1,
    width: 6,
    height: 6,
    doorX: 3,
    stone: false,
    red: false,
}
const lock: PlotPiece = { kind: 'lock', id: 'lock', x: 3, y: 6 }
const site = {
    kind: 'furnace',
    id: 'smith',
    name: 'Горн',
    text: '',
    locationId: city,
    bounds: { x: 24, y: 32, width: 32, height: 16 },
} as const

function fixture() {
    const navigation = chestNavigation('construction-fixture')
    navigation.grid.plantable = Array<boolean>(400).fill(true)
    const locations = new WorldLocations(navigation)
    const adventure = new AdventureService({
        navigationForLocation: (id) => locations.get(id).navigation,
        worldObjects: [site],
        resourceNodes: [],
        now: () => 0,
        ovenRandom: () => 0,
    })
    const world = new PlotWorld(locations, adventure)
    const plot: PlotSnapshot = {
        id: 'demo',
        revision: 1,
        locationId: city,
        x: 2,
        y: 2,
        marker: { x: 8, y: 8 },
        blueprint: {
            version: 1,
            width: 14,
            height: 14,
            name: 'Дом',
            pieces: [lock],
            house,
        },
        built: [],
        canEdit: true,
        canWork: true,
        stock: {},
        remaining: {},
        complete: true,
        paused: false,
        plannerName: 'Маша',
        level: 3,
    }
    const point = (x: number, y: number) =>
        navigation.tileToWorld({ x: x + plot.x, y: y + plot.y })
    const owner = chestHero('owner', point(3, 7))
    const guest = chestHero('guest', point(3, 7))
    const actors = [owner, guest]
    const install = (piece: PlotPiece) => {
        plot.built.push(piece)
        world.install(plot, piece)
        return plot.id + ':' + piece.id
    }
    const send = (actor: GameCharacter, message: AdventureClientMessage) =>
        adventure.handleResult(actor, message, actors, navigation, 0)
    const view = (actor: GameCharacter) =>
        adventure.snapshot(actor.id, city, actor, 0)
    const advance = (now: number) =>
        adventure.update(now, () => navigation, actors)
    const build = () => {
        for (const piece of compilePlot(plot.blueprint)) {
            install(piece)
        }
        const doorId = required(
            view(owner).worldObjects?.find((object) => object.kind === 'door')
        ).id
        return (
            actor: GameCharacter,
            doorAction: DoorAction,
            requestId?: string
        ) =>
            send(actor, {
                type: 'world_interact',
                objectId: doorId,
                doorAction,
                ...(requestId === undefined ? {} : { requestId }),
            }).accepted
    }
    return {
        navigation,
        world,
        adventure,
        plot,
        point,
        owner,
        guest,
        install,
        send,
        view,
        advance,
        build,
        containers: locations.get().inventory.containers,
    }
}

it('keeps walls through resource refreshes, covers the interior and restores footprint and soil on removal', () => {
    const f = fixture()
    const cell = (f.plot.y + 1) * 20 + f.plot.x + 1
    f.world.reserve(f.plot)
    expect(f.navigation.grid.plantable?.[cell]).toBe(false)
    f.build()
    expect(f.navigation.grid.buildings?.at(-1)).toMatchObject({
        id: 'demo',
        bounds: { x: 48, y: 48, width: 96, height: 96 },
    })
    f.navigation.setResourceObstacles([])
    expect(f.navigation.isSolidTile({ x: 3, y: 3 })).toBe(true)
    expect(f.navigation.surfaceAt(f.point(3, 3))).toBe('wood')
    expect(f.navigation.isPathBlocked(f.point(3, 6), false)).toBe(true)
    expect(f.navigation.isPathBlocked(f.point(3, 6), true)).toBe(false)
    const table: PlotPiece = { id: 'table', kind: 'table', x: 2, y: 3 }
    f.install(table)
    expect(f.navigation.hasLineOfSight(f.point(2, 2), f.point(2, 4))).toBe(
        false
    )
    expect(f.navigation.hasSpeechLine(f.point(2, 2), f.point(2, 4))).toBe(true)
    for (const piece of [...f.plot.built].reverse()) {
        f.world.remove(f.plot, piece)
    }
    f.world.release(f.plot)
    expect(f.navigation.grid.solid.every((v) => !v)).toBe(true)
    expect(f.navigation.grid.plantable?.[cell]).toBe(true)
    expect(f.navigation.surfaceAt(f.point(3, 3))).toBe('grass')
    expect(f.navigation.grid.buildings).toEqual([])
    expect(f.view(f.owner).worldObjects?.map((o) => o.id)).toEqual([site.id])
})

it('shares public workstations for one broadcast and projects keys, deeds and interiors per viewer', () => {
    const f = fixture()
    const act = f.build()
    expect(giveDeed(f.owner, f.plot.id)).toBe(true)
    expect(act(f.owner, 'claim_key')).toBe(true)
    expect(act(f.owner, 'lock')).toBe(true)
    f.guest.position = f.point(3, 5)
    const expected = [f.view(f.owner), f.view(f.guest)]
    const furnace = vi.spyOn(f.adventure.furnace, 'snapshot')
    const broadcast = prepareAdventureBroadcast([])
    const view = (actor: GameCharacter, cache = broadcast) =>
        f.adventure.snapshot(actor.id, city, actor, 0, cache)
    const owner = view(f.owner)
    const guest = view(f.guest)
    expect([owner, guest]).toEqual(expected)
    expect(furnace).toHaveBeenCalledTimes(1)
    const door = (snapshot: typeof owner) =>
        snapshot.worldObjects?.find(({ kind }) => kind === 'door')?.door
    expect(door(owner)?.lock).toMatchObject({
        hasDeed: true,
        hasKey: true,
        inside: false,
    })
    expect(door(guest)?.lock).toMatchObject({
        hasDeed: false,
        hasKey: false,
        inside: true,
    })
    expect(act(f.owner, 'unlock')).toBe(true)
    expect(door(view(f.owner, prepareAdventureBroadcast([])))?.state).toBe(
        'closed'
    )
    expect(door(owner)?.state).toBe('locked')
    expect(furnace).toHaveBeenCalledTimes(2)
})

it('uses bearer deeds, matching keys and an inside bolt. Changing a lock invalidates every earlier copy', () => {
    const f = fixture()
    const { guest, owner } = f
    const act = f.build()
    expect(giveDeed(owner, f.plot.id)).toBe(true)
    expect(act(guest, 'claim_key')).toBe(false)
    expect(f.world.canRemove(f.plot, lock)).toBe(true)
    expect(act(owner, 'claim_key')).toBe(true)
    expect(f.world.canRemove(f.plot, lock)).toBe(false)
    expect(act(owner, 'claim_key')).toBe(false)
    expect(act(owner, 'lock')).toBe(true)
    expect(f.navigation.isPathBlocked(f.point(3, 6), true)).toBe(true)
    expect(f.world.canRemove(f.plot, lock)).toBe(false)
    expect(act(guest, 'unlock')).toBe(false)
    expect(act(guest, 'open')).toBe(false)
    expect(act(guest, 'knock')).toBe(true)
    const deed = required(owner.inventory.find((i) => i.itemId === 'plot_deed'))
    expect(
        transferInventoryItem(owner.inventory, guest.inventory, deed.instanceId)
    ).toBeDefined()
    expect(hasDeed(owner, f.plot.id)).toBe(false)
    expect(hasDeed(guest, f.plot.id)).toBe(true)
    expect(act(guest, 'unlock')).toBe(false)
    const view = (actor: GameCharacter) =>
        f.view(actor).worldObjects?.find((o) => o.kind === 'door')?.door?.lock
    expect(view(owner)).toMatchObject({ hasKey: true, hasDeed: false })
    expect(view(guest)).toMatchObject({ hasKey: false, hasDeed: true })
    expect(
        addInventoryItems(owner.inventory, [createItemInstance('scrap', 2)])
    ).toBe(true)
    expect(act(owner, 'copy_key', 'copy')).toBe(true)
    expect(act(owner, 'copy_key', 'copy')).toBe(false)
    expect(countInventoryItem(owner.inventory, 'scrap')).toBe(1)
    expect(countInventoryItem(owner.inventory, 'door_key')).toBe(2)
    const copy = required(owner.inventory.find((i) => i.itemId === 'door_key'))
    expect(snapshotItem(copy)).toMatchObject({ plotId: f.plot.id })
    expect(snapshotItem(copy)).not.toHaveProperty('lockId')
    expect(
        transferInventoryItem(owner.inventory, guest.inventory, copy.instanceId)
    ).toBeDefined()
    expect(act(guest, 'unlock')).toBe(true)
    expect(f.world.canRemove(f.plot, lock)).toBe(false)
    expect(act(guest, 'lock')).toBe(true)
    expect(act(owner, 'change_lock', 'outside')).toBe(false)
    expect(countInventoryItem(owner.inventory, 'scrap')).toBe(1)
    const visitor = chestHero('visitor', f.point(3, 5))
    expect(act(visitor, 'unlock')).toBe(true)
    expect(act(guest, 'lock')).toBe(true)
    expect(act(visitor, 'change_lock', 'missing')).toBe(false)
    visitor.inventory.push(createItemInstance('scrap'))
    expect(act(visitor, 'change_lock', 'replace')).toBe(true)
    expect(act(owner, 'unlock')).toBe(false)
    expect(act(guest, 'unlock')).toBe(false)
    expect(view(visitor)).toMatchObject({
        issued: true,
        hasKey: true,
        inside: true,
        hasDeed: false,
    })
    expect(act(visitor, 'unlock')).toBe(true)
    voidDeed(guest, f.plot.id)
    expect(hasDeed(guest, f.plot.id)).toBe(false)
})

it('fails atomically when claiming a key without bag space and rejects unvalidated duplicate requests', () => {
    const { owner, build, plot } = fixture()
    const use = build()
    expect(giveDeed(owner, plot.id)).toBe(true)
    expect(
        addInventoryItems(owner.inventory, [
            createItemInstance('wood', INVENTORY_CAPACITY - 1),
        ])
    ).toBe(true)
    expect(use(owner, 'claim_key')).toBe(false)
    owner.inventory.pop()
    expect(use(owner, 'claim_key')).toBe(true)
    const message = {
        type: 'world_interact',
        objectId: 'front',
        doorAction: 'copy_key',
    }
    expect(parseClientMessage(JSON.stringify(message)).message).toBeUndefined()
    expect(
        parseClientMessage(
            JSON.stringify({
                ...message,
                requestId: 'verified',
                lockId: 'untrusted',
            })
        ).message
    ).toEqual({ ...message, requestId: 'verified' })
})

it('moves the same shared chest, revokes inspection and refuses to demolish its contents', () => {
    const f = fixture()
    const chest: PlotPiece = { kind: 'chest', id: 'cache', x: 3, y: 6 }
    const chestId = f.install(chest)
    const open = () =>
        f.containers.handle(f.owner, { type: 'open_chest', chestId }, 0)
    open()
    expect(f.containers.snapshot(f.owner, 0)?.items).toEqual([])
    const item = createItemInstance('wood')
    f.owner.inventory.push(item)
    f.containers.handle(
        f.owner,
        { type: 'put_chest_item', chestId, itemInstanceId: item.instanceId },
        0
    )
    expect(f.world.canRemove(f.plot, chest)).toBe(false)
    const moved = { ...chest, x: 4 }
    expect(f.world.canMove(f.plot, chest, moved)).toBe(true)
    f.world.move(f.plot, chest, moved)
    expect(f.containers.snapshot(f.owner, 0)).toBeNull()
    expect(f.navigation.isPathBlocked(f.point(3, 6), false)).toBe(false)
    expect(f.navigation.isPathBlocked(f.point(4, 6), false)).toBe(true)
    open()
    expect(f.containers.snapshot(f.owner, 0)?.items).toEqual([
        snapshotItem(item),
    ])
    f.containers.handle(f.owner, { type: 'take_all_chest_items', chestId }, 0)
    f.world.remove(f.plot, moved)
    expect(f.containers.snapshot(f.owner, 0)).toBeNull()
    expect(f.owner.inventory).toEqual([item])
})

it('registers a bare 3×3 bed and regular signs, and blocks demolition while sowing or baking', () => {
    const f = fixture()
    const farm: PlotPiece = { kind: 'farm', id: 'wheat', x: 2, y: 6 }
    const plotId = f.install(farm)
    expect(f.view(f.owner).farmPlots).toContainEqual(
        expect.objectContaining({
            id: plotId,
            phase: 'bare',
            position: f.point(3, 7),
        })
    )
    expect(f.navigation.surfaceAt(f.point(4, 8))).toBe('dirt')
    f.owner.inventory.push(createItemInstance('wheat_seed'))
    expect(
        f.send(f.owner, { type: 'farm_action', plotId, action: 'sow' }).accepted
    ).toBe(true)
    expect(f.world.canRemove(f.plot, farm)).toBe(false)
    f.owner.interruptWork?.()
    expect(f.world.canRemove(f.plot, farm)).toBe(true)
    f.world.remove(f.plot, farm)
    expect(f.view(f.owner).farmPlots.some((p) => p.id === plotId)).toBe(false)
    const objectId = f.install({
        kind: 'sign',
        id: 'sign',
        x: 3,
        y: 6,
        text: 'Вход со двора',
    })
    expect(f.send(f.guest, { type: 'world_interact', objectId }).accepted).toBe(
        true
    )
    expect(f.view(f.guest).dialogue?.text).toBe('Вход со двора')
    const oven: PlotPiece = { kind: 'oven', id: 'bake', x: 4, y: 7 }
    const ovenId = f.install(oven)
    expect(
        addInventoryItems(f.owner.inventory, [
            createItemInstance('grain', 9),
            createItemInstance('wood', 4),
        ])
    ).toBe(true)
    expect(
        f.send(f.owner, {
            type: 'oven_start',
            ovenId,
            recipeId: 'bread',
            requestId: 'bake',
        }).accepted
    ).toBe(true)
    expect(f.world.canRemove(f.plot, oven)).toBe(false)
})

it('runs an authored furnace and a player furnace independently, retaining unattended iron at its own site', () => {
    const f = fixture()
    const furnace: PlotPiece = { kind: 'furnace', id: 'forge', x: 3, y: 6 }
    const second = f.install(furnace)
    const smith = chestHero('smith-visitor', { x: 40, y: 56 })
    const launch = (actor: GameCharacter, furnaceId: string) => {
        expect(
            addInventoryItems(actor.inventory, [
                createItemInstance('iron_ore'),
                createItemInstance('wood', 5),
                createItemInstance('brushwood'),
            ])
        ).toBe(true)
        return f.send(actor, {
            type: 'furnace_start',
            input: { kind: 'ore' },
            fuel: 'wood',
            furnaceId,
            requestId: furnaceId,
        }).accepted
    }
    expect(launch(smith, site.id)).toBe(true)
    expect(launch(f.owner, second)).toBe(true)
    expect(f.world.canRemove(f.plot, furnace)).toBe(false)
    expect(snapshotControl(f.owner).furnace?.id).toBe(second)
    f.owner.position = f.point(12, 12)
    f.advance(FURNACE_DURATION_MS)
    expect(f.adventure.furnace.snapshot(site.id).status).toBe('idle')
    expect(countInventoryItem(smith.inventory, 'scrap')).toBe(1)
    expect(f.adventure.furnace.snapshot(second).status).toBe('ready')
    expect(f.world.canRemove(f.plot, furnace)).toBe(false)
    expect(
        f.send(f.guest, {
            type: 'furnace_collect',
            furnaceId: second,
            requestId: 'pickup',
        }).accepted
    ).toBe(true)
    expect(countInventoryItem(f.guest.inventory, 'scrap')).toBe(1)
    expect(f.world.canRemove(f.plot, furnace)).toBe(true)
    f.world.remove(f.plot, furnace)
    expect(f.view(f.owner).worldObjects?.some((o) => o.id === second)).toBe(
        false
    )
})

it('swaps an installed chest and a closed interior door before applying the new collisions', () => {
    const f = fixture()
    const chest = { id: 'cache', kind: 'chest', x: 3, y: 5 } as const
    const door = { id: 'inner', kind: 'door', x: 4, y: 5 } as const
    const chestId = f.install(chest)
    const doorId = f.install(door)
    f.world.moveAll(f.plot, [
        { before: door, after: { ...door, x: 3 } },
        { before: chest, after: { ...chest, x: 4 } },
    ])
    expect(f.navigation.doorAt(f.point(3, 5))?.id).toBe(doorId)
    expect(f.navigation.doorAt(f.point(4, 5))).toBeUndefined()
    expect(f.navigation.isPathBlocked(f.point(3, 5), true)).toBe(false)
    expect(f.navigation.isPathBlocked(f.point(3, 5), false)).toBe(true)
    expect(f.navigation.isPathBlocked(f.point(4, 5), true)).toBe(true)
    f.containers.handle(f.owner, { type: 'open_chest', chestId }, 0)
    expect(f.containers.snapshot(f.owner, 0)?.items).toEqual([])
})
