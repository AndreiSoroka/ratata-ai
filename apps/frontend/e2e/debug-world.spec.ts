import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    DEBUG_COMBAT_CAVE_ID,
    type GameEventPayload,
    healthNeedsRestoration,
    healthPercent,
    HERB_ITEM_IDS,
    HERB_KINDS,
    HERBALIST_MERCHANT_ID,
    readTrainingMapData,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { debugDungeonSpike } from '../../../scripts/generate-debug-dungeons.mjs'
import {
    dungeonCrackedFloorGid,
    dungeonHoleGid,
} from '../../../scripts/generate-dungeon-collapses.mjs'
import { WorldMaps } from '../../backend/src/game/worldMaps'
import { exerciseCombatCave } from './debug-world-combat'
import {
    attackFromHotbar,
    captureDungeonAudio,
    clearSpringApproach,
    exerciseDungeonSpikeWarning,
    exerciseDungeonWallFixtures,
    playingDungeonAudio,
    prepareSpringSlimeFight,
    prepareSpringVisit,
    recordEvents,
    stageMarkedSecret,
} from './debug-world-dungeon-fixtures'
import { exerciseDebugGrove } from './debug-world-forest'
import { exerciseGeneratedCave, exerciseGeneratedShortcut } from './debug-world-generated-cave'
import { exerciseDebugShops } from './debug-world-merchant'
import { exerciseDebugPonds } from './debug-world-ponds'
import { exerciseDebugStorage } from './debug-world-storage'
import {
    cross,
    currentMap,
    type DungeonMap,
    expectViewportFor,
    mapObjects,
    openDungeonContainer,
    type Passage,
    passageBounds,
    property,
} from './dungeon-navigation'
import { joinSocial, socialMenu } from './social-helpers'
import { walkTo } from './world-navigation'

test('shares the debug surface and keeps Mira offline', async ({ page }) => {
    test.setTimeout(180_000)
    const playerId = await joinSocial(page, 'debug-shopper')
    await expectViewportFor(page, CENTER_LOCATION_ID)
    const map = await debugMap(page)
    expect(map).toMatchObject({ width: 50, height: 50 })
    expect(await page.evaluate(() => window.__ratataTest!.observe().exits)).toEqual([])

    const observer = await page.context().newPage()
    try {
        await joinSocial(observer, 'debug-observer')
        await expectViewportFor(observer, CENTER_LOCATION_ID)
        const seesShopper = () =>
            observer.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.characters.some((npc) => npc.id === id),
                playerId
            )
        await expect.poll(seesShopper).toBe(true)
    } finally {
        await observer.close()
    }
    await exerciseDebugShops(page, 'offline')
})

test('walks to the open corner and stays on the debug map', async ({ page }) => {
    await joinSocial(page, 'debug-boundary')
    await expectViewportFor(page, CENTER_LOCATION_ID)
    const corner = { x: 792, y: 792 }
    await walkTo(page, corner, 1)
    await page.evaluate(() => window.__ratataTest!.moveFor({ x: 1, y: 1 }, 650))
    const state = await page.evaluate(() => {
        const { player, location } = window.__ratataTest!.getState()
        return { position: player?.position, locationId: location?.id }
    })
    expect(state).toEqual({ position: corner, locationId: CENTER_LOCATION_ID })
})

test('walks south across the grass behind the low ruin', async ({ page }) => {
    await joinSocial(page, 'debug-ruin-grass')
    await walkTo(page, { x: 344, y: 8 }, 1)
    await page.evaluate(() => window.__ratataTest!.moveFor({ x: 0, y: 1 }, 650))
    const state = await page.evaluate(() => window.__ratataTest!.getState())
    expect(state.player!.position.y).toBeGreaterThan(32)
    expect(state.location?.id).toBe(CENTER_LOCATION_ID)
})

test('takes a wall torch with F and drinks from the cave spring', async ({ page }) => {
    const events = recordEvents(page)
    await joinSocial(page, 'debug-wall-fixtures')
    await prepareSpringVisit(page)
    await crossDebugPassage(page, 'dungeon-debug-shallow')
    await clearSpringApproach(page, events)
    const before = await exerciseDungeonWallFixtures(page, await debugMap(page))
    await expect.poll(() => events.some((event) => event.kind === 'water_drink')).toBe(true)
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().player!.resources.satiety))
        .toBeGreaterThan(before)
})

test('reads the spike warning with F and triggers the marked floor tile', async ({ page }) => {
    const { locationId } = debugDungeonSpike
    const events = recordEvents(page)
    await joinSocial(page, 'debug-spike-tester')
    await crossDebugPassage(page, locationId)
    expect(await exerciseDungeonSpikeWarning(page, await debugMap(page), events)).toMatchObject({
        kind: 'dungeon_spikes',
        locationId,
    })
})

test('fells and shortens the same tree in the debug grove, then clears its stump', async ({
    page,
}) => {
    test.setTimeout(180_000)
    expect(await exerciseDebugGrove(page)).toMatchObject({ phase: 'removed' })
})

test('opens the debug jar and returns a real item through the shared storage UI', async ({
    page,
}) => {
    expect(await exerciseDebugStorage(page)).toBe(3)
})

test('enters a tower northbound at either edge without taking a passing character inside', async ({
    page,
}) => {
    const destination = 'dungeon-debug-deep'
    await joinSocial(page, 'debug-tower-flanks')
    const tower = await debugPassage(page, destination)
    const bounds = passageBounds(tower)
    assert(bounds, 'The tower has a rectangular entrance')
    const south = bounds.y + bounds.height

    await walkTo(page, { x: bounds.x - 6, y: south + 2 }, 1)
    await page.evaluate(() => window.__ratataTest!.moveFor({ x: 1, y: 0 }, 550))
    await expectViewportFor(page, CENTER_LOCATION_ID)
    const passed = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    expect(passed.x).toBeGreaterThan(bounds.x + bounds.width)
    expect(passed.y).toBeCloseTo(south + 2, 0)

    for (const x of [bounds.x + 2, bounds.x + bounds.width - 2]) {
        await walkTo(page, { x, y: south + 7 }, 1)
        await page.evaluate(() => window.__ratataTest!.moveFor({ x: 0, y: -1 }, 300))
        await expectViewportFor(page, destination)
        await crossDebugPassage(page, CENTER_LOCATION_ID)
    }
})

const firstCollapsePosition = { x: 136, y: 296 }
const firstCollapseLanding = { x: 136, y: 168 }

test('opens a shared fragile floor with a keyboard swing and keeps the hole after returning', async ({
    page,
}) => {
    const upper = 'dungeon-debug-deep'
    const below = `${upper}-floor-2`
    const id = `${upper}:collapse`
    const events = recordEvents(page)
    const striker = await joinSocial(page, 'debug-pit-striker')
    const peer = await page.context().newPage()
    try {
        const peerEvents = recordEvents(peer)
        const walker = await joinSocial(peer, 'debug-pit-walker', 'cleric')
        await crossDebugPassage(peer, upper)
        await stageByFirstCollapse(peer, id)

        await page.bringToFront()
        await crossDebugPassage(page, upper)
        const { index } = await stageByFirstCollapse(page, id)

        await page.locator('canvas[data-game-canvas=true]').focus()
        await page.keyboard.press('Digit1')
        await expect
            .poll(() =>
                events.find(({ actorId, kind }) => actorId === striker && kind === 'attack')
            )
            .toMatchObject({ attackOrigin: 'basic', delivery: 'melee_physical' })
        const attack = events.find(({ actorId, kind }) => actorId === striker && kind === 'attack')
        expect(attack?.targetId).toBeUndefined()
        expect(attack?.target).toBeUndefined()
        await expect
            .poll(() => collapsePatch(page, id))
            .toMatchObject({ id, cells: [{ index, floorGid: dungeonHoleGid, solid: false }] })
        const opened = await collapsePatch(page, id)
        await expect.poll(() => collapsePatch(peer, id)).toEqual(opened)
        await expectViewportFor(page, upper)
        await expectViewportFor(peer, upper)

        await peer.bringToFront()
        await cross(peer, firstCollapsePosition)
        // A full-health cleric survives a deliberate fall, where a 30-point hit would be fatal.
        await expectPitLanding(peer, below, firstCollapseLanding, peerEvents, walker)
        await expectViewportFor(page, upper)
        expect(await collapsePatch(page, id)).toEqual(opened)
        await crossDebugPassage(peer, upper)
        await expect.poll(() => collapsePatch(peer, id)).toEqual(opened)
    } finally {
        await peer.close()
    }
})

test('collapses fragile floor under a heavy character and carries the fall sound to the linked landing', async ({
    page,
}) => {
    await captureDungeonAudio(page)
    const upper = 'dungeon-debug-deepest'
    const below = `${upper}-floor-2`
    const id = `${upper}:collapse`
    const events = recordEvents(page)
    const walker = await joinSocial(page, 'debug-pit-weight', 'ranger')
    await page.evaluate(() => {
        history.replaceState(null, '', location.pathname)
        localStorage.setItem('ratata:audio-muted', 'false')
    })
    await page.keyboard.press('Shift')
    await crossDebugPassage(page, upper)
    const { index, tilewidth, tileheight } = await stageByFirstCollapse(page, id)
    await expect.poll(() => playingDungeonAudio(page, 10)).toBe(1)

    const { x, y } = firstCollapsePosition
    await walkTo(page, { x: x + tilewidth, y: y + tileheight }, 1)
    await walkTo(page, { x: x + tilewidth, y: y - tileheight }, 1)
    await walkTo(page, { x, y: y - tileheight }, 1)
    await expectViewportFor(page, upper)
    expect(await collapsePatch(page, id)).toBeUndefined()

    await cross(page, firstCollapsePosition)
    // At 40 starting HP, a ranger ends in the lowest health band after the original collapse.
    await expectPitLanding(page, below, firstCollapseLanding, events, walker)
    await expect.poll(() => playingDungeonAudio(page, 4.2)).toBe(1)
    await crossDebugPassage(page, upper)
    await expect
        .poll(() => collapsePatch(page, id))
        .toMatchObject({ id, cells: [{ index, floorGid: dungeonHoleGid, solid: false }] })
})

test('water from both debug lakes counts toward fullness through ordinary shore interactions', async ({
    page,
}) => {
    const events = recordEvents(page)
    const actorId = await joinSocial(page, 'debug-ponds')
    await expectViewportFor(page, CENTER_LOCATION_ID)
    const drinkCount = () =>
        events.filter(({ actorId: id, kind }) => id === actorId && kind === 'water_drink').length
    await exerciseDebugPonds(page, await debugMap(page), drinkCount)
    expect(drinkCount()).toBe(3)
})

test('collects four kinds, learns from Zlata and harvests after regrowth', async ({ page }) => {
    await joinSocial(page, 'debug-herbalist')
    const world = new WorldMaps({ profile: 'debug', seed: 'ratata-debug' })
    const plants = (world.adventureData().resourceNodes ?? []).filter(
        ({ kind }) => kind === 'herbs'
    )
    expect(plants).toHaveLength(32)
    const samples = HERB_KINDS.map((kind) => {
        const matching = plants.filter(({ herbKind }) => herbKind === kind)
        expect(matching).toHaveLength(8)
        return matching[0]!
    })
    for (const [index, node] of samples.entries()) {
        await walkTo(page, node.position, 6)
        const result = await page.evaluate(
            async ({ nodeId, atLeast }) => {
                const api = window.__ratataTest!
                const result = await api.act(
                    { type: 'auto_action', action: { kind: 'gather', nodeId } },
                    { until: { type: 'inventory', itemId: 'unknown_herb', atLeast } }
                )
                api.stop()
                return result.status
            },
            { nodeId: node.id, atLeast: index + 1 }
        )
        expect(result).toBe('condition_met')
    }

    await walkTo(page, { x: 344, y: 104 }, 20)
    await socialMenu(page, HERBALIST_MERCHANT_ID, /^Объяснить травы$/u)
    await page
        .getByRole('dialog', { name: /^Разговор:/u })
        .getByRole('button', { name: 'Да', exact: true })
        .click()
    const sample = samples[0]!
    const itemId = HERB_ITEM_IDS[sample.herbKind!]
    await walkTo(page, sample.position, 6)
    await expect
        .poll(
            () =>
                page.evaluate(
                    (id) =>
                        window.__ratataTest!.observe().targets.find((target) => target.id === id)
                            ?.name,
                    sample.id
                ),
            { timeout: 12_000 }
        )
        .toBe('Лечебные травы')
    const repeated = await page.evaluate(
        ({ nodeId, itemId }) =>
            window.__ratataTest!.act(
                { type: 'gather', nodeId },
                { until: { type: 'inventory', itemId, atLeast: 2 } }
            ),
        { nodeId: sample.id, itemId }
    )
    expect(repeated.status, repeated.reason).toBe('condition_met')
})

for (const [depth, floors] of [
    ['shallow', 1],
    ['deep', 2],
    ['deepest', 3],
] as const) {
    test(`reaches and opens the ${depth} cave's marked secret and returns`, async ({ page }) => {
        const events = recordEvents(page)
        await joinSocial(page, `debug-cave-${depth}`)
        const hasSpringSlime = depth === 'shallow'
        await prepareSpringSlimeFight(page, hasSpringSlime)
        const firstId = `dungeon-debug-${depth}`
        const route = [
            firstId,
            ...Array.from(
                { length: floors - 1 },
                (_, index) => `${firstId}-floor-${String(index + 2)}`
            ),
        ]
        for (const destination of route) {
            await crossDebugPassage(page, destination)
        }
        const floorId = route.at(-1)!
        const secretId = `${floorId}:secret`
        const chestId = `${secretId}:chest`
        const map = await debugMap(page)
        expect(map.layers.some(({ name }) => name === 'Dungeon secrets')).toBe(false)
        expect(
            mapObjects(map, 'World interactions').some(
                (sign) => property(sign, 'text') === 'Тут скрытый проход'
            )
        ).toBe(true)
        await stageMarkedSecret(page, events, hasSpringSlime)
        await expect
            .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot?.dungeonDraft))
            .toBe(true)
        const hotbar = page.locator('.hotbar')
        const signKey = `world:${floorId}:secret-sign`
        await expect(hotbar).toHaveAttribute('data-focused-target-key', signKey)
        await attackFromHotbar(page, depth === 'shallow')
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot?.dungeonReveals?.some((secret) => secret.id === id),
                    secretId
                )
            )
            .toBe(true)
        await expect
            .poll(() => events.find((event) => event.kind === 'dungeon_secret_open')?.audioCue)
            .toMatchObject({ effect: 'dungeonSecretOpen', locationId: floorId })
        await expect(hotbar).toHaveAttribute('data-focused-target-key', signKey)
        await walkTo(page, { x: 280, y: 168 }, 1)
        const chest = await openDungeonContainer(page, chestId)
        expect(chest.items.map(({ itemId }) => itemId)).toEqual([
            'food',
            'torch',
            expect.stringMatching(/^(lantern|boots|scrap|simple_sword)$/u),
        ])
        for (const destination of [...route.slice(0, -1).reverse(), CENTER_LOCATION_ID]) {
            await crossDebugPassage(page, destination)
        }
    })
}

test('uses the open training yard and hits its dummy without reducing its health', async ({
    page,
}) => {
    const events = recordEvents(page)
    const playerId = await joinSocial(page, 'debug-training-dummy')
    await expectViewportFor(page, CENTER_LOCATION_ID)
    const {
        targets: [dummy],
    } = readTrainingMapData(await debugMap(page), CENTER_LOCATION_ID)
    assert(dummy, 'The training yard has an authored dummy')
    const dummyState = () =>
        page.evaluate(
            (id) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.characters.find((actor) => actor.id === id),
            dummy.id
        )
    await walkTo(page, { x: 136, y: 264 }, 3)
    await walkTo(page, { x: dummy.position.x, y: dummy.position.y + 12 }, 1)
    const canvas = page.locator('canvas[data-game-canvas=true]')
    await expect(canvas).toHaveAttribute('data-training-guides', dummy.areaId)
    const before = await dummyState()
    assert(before?.alive)
    await attackFromHotbar(page, true)
    await expect
        .poll(() =>
            events.some(
                ({ kind, actorId, targetId }) =>
                    kind === 'damage' && actorId === playerId && targetId === dummy.id
            )
        )
        .toBe(true)
    expect(await dummyState()).toMatchObject({ alive: true, health: before.health })
    await walkTo(page, { x: 136, y: 264 }, 3)
    await expect(canvas).not.toHaveAttribute('data-training-guides')
})

test('opens the four combat cave rooms separately and leaves the monsters underground', async ({
    page,
}) => {
    const events = recordEvents(page)
    const playerId = await joinSocial(page, 'debug-combat-cave')
    await crossDebugPassage(page, DEBUG_COMBAT_CAVE_ID)
    const encountered = await exerciseCombatCave(page, await debugMap(page), playerId, events)
    await crossDebugPassage(page, CENTER_LOCATION_ID)
    const surfaceActors = await page.evaluate(() =>
        window.__ratataTest!.getState().snapshot!.characters.map(({ id }) => id)
    )
    for (const id of encountered) expect(surfaceActors).not.toContain(id)
})

test('explores all five floors of the generated proving-ground cave and returns', async ({
    page,
}) => {
    test.setTimeout(360_000)
    expect(await exerciseGeneratedCave(page, debugMap)).toBe(5)
})

test('walks down to a differently sized floor and back through reciprocal stairs', async ({
    page,
}) => {
    test.setTimeout(180_000)
    expect(await exerciseGeneratedCave(page, debugMap, 2)).toBe(2)
})

test('descends two floors using a generated shortcut and returns to its own landing', async ({
    page,
}) => {
    test.setTimeout(300_000)
    expect(await exerciseGeneratedShortcut(page, debugMap)).toBe(2)
})

async function crossDebugPassage(page: Page, destination: string): Promise<void> {
    await cross(page, await debugPassage(page, destination))
    await expectViewportFor(page, destination)
}

async function debugPassage(page: Page, destination: string): Promise<Passage> {
    const door = mapObjects(await debugMap(page), 'Dungeon passages').find(
        (object) => property(object, 'destinationLocationId') === destination
    )
    assert(door, `Authored passage to ${destination}`)
    return door
}

async function stageByFirstCollapse(page: Page, id: string) {
    const { x, y } = firstCollapsePosition
    await walkTo(page, { x: x + 48, y: y + 32 }, 1)
    await walkTo(page, { x, y: y + 32 }, 1)
    await walkTo(page, { x, y: y + 11 }, 1)
    await expect
        .poll(() =>
            page.evaluate(() => {
                const { player, snapshot } = window.__ratataTest!.getState()
                return { player, draft: snapshot?.dungeonDraft, rubble: snapshot?.dungeonRubble }
            })
        )
        .toMatchObject({
            player: { facing: 'up', health: { percent: 100 }, path: [], velocity: { x: 0, y: 0 } },
            draft: true,
            rubble: true,
        })
    const { layers, width, tilewidth, tileheight } = await debugMap(page)
    const index = Math.floor(y / tileheight) * width + Math.floor(x / tilewidth)
    const floor = layers.find(({ name }) => name === 'Stone floor')
    expect(floor?.data?.[index]).toBe(dungeonCrackedFloorGid)
    expect(await collapsePatch(page, id)).toBeUndefined()
    return { index, tilewidth, tileheight }
}

function collapsePatch(page: Page, id: string) {
    return page.evaluate((id) => {
        const { snapshot } = window.__ratataTest!.getState()
        return snapshot?.dungeonReveals?.find((patch) => patch.id === id)
    }, id)
}

async function expectPitLanding(
    page: Page,
    floor: string,
    point: Vector2,
    events: GameEventPayload[],
    playerId: string
): Promise<void> {
    await expectViewportFor(page, floor)
    const player = await page.evaluate(() => window.__ratataTest!.getState().player!)
    expect(player.position).toEqual(point)
    expect(player.alive).toBe(true)
    expect(healthNeedsRestoration(player.health)).toBe(true)
    expect(healthPercent(player.health)).toBeLessThanOrEqual(40)
    await expect
        .poll(
            () =>
                events.filter(
                    ({ kind, targetId, damageKind }) =>
                        kind === 'damage' && targetId === playerId && damageKind === 'physical'
                ).length
        )
        .toBe(1)
}

function debugMap(page: Page): Promise<DungeonMap> {
    return currentMap(page, '3000')
}
