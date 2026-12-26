import { writeFile } from 'node:fs/promises'

import {
    CENTER_LOCATION_ID,
    DEBUG_COMBAT_CAVE_ID,
    DEBUG_PROCEDURAL_CAVE_ID,
    REGION_NAME,
} from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

import {
    debugDungeonDefinitions,
    generateDebugDungeonMap,
} from '../../../../scripts/generate-debug-dungeons.mjs'
import {
    generateDungeonFloors,
    generateDungeonMap,
} from '../../../../scripts/generate-dungeons.mjs'
import { buildDungeonFloorMaps } from '../../../backend/src/game/dungeonCollapseData'
import { readDungeonSecrets } from '../../../backend/src/game/dungeonSecretData'
import type { TiledMap } from '../../../backend/src/game/navigationGrid'
import type { SideStairView } from './dungeonSideStairsProbe'
import type { StairView } from './dungeonStairPerspectiveProbe'
import type { WallJunctionView } from './dungeonWallJunctionProbe'
import type {} from './harness'

const webgl2 = { webgl2: true, lost: false, lostEvents: 0, preserve: false }

test.beforeEach(async ({ page }) => {
    await page.goto('/e2e/engine/')
    await page.getByRole('button', { name: 'Enable engine audio' }).click()
})

test('joins the cap across the flush surface exit and shades its arch', async ({ page }, info) => {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_COMBAT_CAVE_ID
    )!
    const [floor] = generateDungeonFloors(cave)
    const map = generateDebugDungeonMap(floor!, 'ratata-debug', REGION_NAME)
    await page.route('**/game/map/debug-combat-exit.json', (route) => route.fulfill({ json: map }))
    const result = await page.evaluate(() => window.engineHarness.dungeonExit())
    const { dark, lit, left, right } = result
    for (const [name, view] of Object.entries({ dark, lit, left, right })) {
        const frame = info.outputPath(`surface-exit-${name}.png`)
        await writeFile(frame, Buffer.from(view.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path: frame, contentType: 'image/png' })
    }
    expect(result).toMatchObject(webgl2)
    expect(result.art).toEqual({
        behind: 0,
        acrossOpening: 128,
        matchesWallCap: true,
        leftShoulder: 64,
        rightShoulder: 64,
    })
    expect(
        Math.max(...dark.acrossOpening, ...dark.crown, ...dark.jambs, dark.tread, ...dark.walls)
    ).toBeLessThan(15)
    expect(
        Math.min(...lit.acrossOpening, ...lit.crown, ...lit.jambs, lit.tread, ...lit.walls)
    ).toBeGreaterThan(75)
    for (const side of [left, right]) {
        expect(Math.min(...side.acrossOpening, ...side.crown, ...side.jambs)).toBeGreaterThan(55)
        expect(Math.min(...side.walls)).toBeGreaterThan(75)
    }
    expect(Math.max(...lit.above, ...left.above, ...right.above)).toBeLessThan(15)
})

test('joins the masonry to both side walls at the wide descent', async ({ page }, info) => {
    const [floor] = generateDungeonFloors(debugDungeonDefinitions(CENTER_LOCATION_ID)[1]!)
    const map = generateDebugDungeonMap(floor!, 'ratata-debug', REGION_NAME)
    await page.route('**/game/map/debug-stair-masonry.json', (route) =>
        route.fulfill({ json: map })
    )
    const result = await page.evaluate(() => window.engineHarness.dungeonStairMasonry())
    const frame = info.outputPath('wide-descent-masonry.png')
    await writeFile(frame, Buffer.from(result.imageUrl.split(',')[1]!, 'base64'))
    await info.attach('wide descent masonry', { path: frame, contentType: 'image/png' })
    expect(result).toMatchObject(webgl2)
    expect(Math.min(...result.leftJoin)).toBeGreaterThan(70)
    expect(Math.min(...result.rightJoin)).toBeGreaterThan(70)
    expect(Math.min(...result.brickwork)).toBeGreaterThan(45)
    expect(Math.min(...result.rails)).toBeGreaterThan(70)
    expect(Math.max(...result.voidBesideRails)).toBeLessThan(15)
})

test('joins lateral wide stairs to the masonry and lights their shared wall from either side', async ({
    page,
}, info) => {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )!
    const floors = generateDungeonFloors(cave)
    const views: SideStairView[] = []
    for (const [entry, direction, floor, seed] of [
        ['east', 'up', floors[1]!, 'masonry-layout-1'],
        ['west', 'down', floors[2]!, 'masonry-layout-0'],
    ] as const) {
        const asset = `debug-${entry}-stair.json`
        const map = generateDebugDungeonMap(floor, seed, REGION_NAME) as TiledMap
        const passage = map.layers
            .find(({ name }) => name === 'Dungeon passages')
            ?.objects?.find(
                ({ properties }) =>
                    properties?.some(
                        ({ name, value }) => name === 'entrySide' && value === entry
                    ) &&
                    properties.some(
                        ({ name, value }) => name === 'direction' && value === direction
                    )
            )
        expect(passage, `the fixture has a ${entry} stair`).toBeDefined()
        const x = Number(passage!.properties?.find(({ name }) => name === 'triggerX')?.value)
        const y = Number(passage!.properties?.find(({ name }) => name === 'triggerY')?.value)
        views.push({ asset, x, y, entry })
        await page.route(`**/game/map/${asset}`, (route) =>
            route.fulfill({
                json: {
                    ...map,
                    layers: map.layers.filter(({ name }) => name !== 'Dungeon lights'),
                },
            })
        )
    }
    const result = await page.evaluate(
        (views) => window.engineHarness.dungeonSideStairs(views),
        [views[0]!, { ...views[0]!, below: true }, views[1]!]
    )
    expect(result).toMatchObject(webgl2)
    for (const [index, name] of ['east-stair', 'east-stair-from-below', 'west-stair'].entries()) {
        const capture = result.captures[index]!
        const path = info.outputPath(`${name}.png`)
        await writeFile(path, Buffer.from(capture.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path, contentType: 'image/png' })
    }
    for (const { rawCoping, redrawnCoping, lowerCap, lowerMasonry, outside } of result.captures) {
        expect(rawCoping).toBe(true)
        expect(redrawnCoping).toBe(true)
        expect(Math.min(...lowerMasonry), `lower masonry: ${lowerMasonry}`).toBeGreaterThan(55)
        expect(Math.min(...lowerCap), `lower cap: ${lowerCap}`).toBeGreaterThan(65)
        expect(Math.max(...outside), `rear shadow: ${outside}`).toBeLessThan(15)
    }
    const [east, below, west] = result.captures
    for (const { upperCap, upperMasonry } of [east!, west!]) {
        expect(Math.min(...upperCap), `upper cap: ${upperCap}`).toBeGreaterThan(55)
        expect(Math.min(...upperMasonry), `upper masonry: ${upperMasonry}`).toBeGreaterThan(55)
    }
    expect(Math.max(...below!.upperMasonry)).toBeLessThan(15)
})

test('distinguishes wide stair ascents and descents from all four approaches', async ({
    page,
}, info) => {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )!
    const views: StairView[] = []
    const landings = { north: [16, -8], east: [40, 16], south: [16, 40], west: [-8, 16] }
    for (const floor of generateDungeonFloors(cave)) {
        const map = generateDebugDungeonMap(floor, 'masonry-layout-2', REGION_NAME) as TiledMap
        const asset = `stair-perspective-${floor.id}.json`
        await page.route(`**/game/map/${asset}`, (route) => route.fulfill({ json: map }))
        const passages = map.layers.find(({ name }) => name === 'Dungeon passages')!.objects!
        const wide = passages.filter(({ properties }) =>
            properties?.some(({ name }) => name === 'entrySide')
        )
        for (const { properties } of wide) {
            const read = (key: string) => properties?.find(({ name }) => name === key)?.value
            const x = Number(read('triggerX'))
            const y = Number(read('triggerY'))
            const arrival = { x: Number(read('arrivalX')), y: Number(read('arrivalY')) }
            const entry = read('entrySide') as StairView['entry']
            const direction = read('direction') as StairView['direction']
            expect([arrival.x - x, arrival.y - y]).toEqual(landings[entry])
            views.push({ asset, entry, direction, arrival, x, y })
        }
    }
    const result = await page.evaluate(
        (views) => window.engineHarness.dungeonStairPerspective(views),
        views
    )
    expect(result).toMatchObject(webgl2)
    const profiles = new Map(result.captures.map((capture) => [capture.name, capture]))
    for (const { imageUrl, name } of result.captures) {
        const frame = info.outputPath(`stair-${name}.png`)
        await writeFile(frame, Buffer.from(imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path: frame, contentType: 'image/png' })
    }
    expect(profiles.size).toBe(8)
    for (const side of ['north', 'south']) {
        const up = profiles.get(`${side}-up`)!
        const down = profiles.get(`${side}-down`)!
        expect(up.far - up.near, up.name).toBeGreaterThanOrEqual(4)
        expect(down.near - down.far, down.name).toBeGreaterThanOrEqual(4)
    }
    for (const side of ['east', 'west']) {
        const up = profiles.get(`${side}-up`)!
        const down = profiles.get(`${side}-down`)!
        expect(Math.abs(up.near), up.name).toBeLessThanOrEqual(3)
        expect(up.far, up.name).toBeLessThanOrEqual(-12)
        expect(down.near, down.name).toBeGreaterThanOrEqual(0)
        expect(down.far - down.near, down.name).toBeGreaterThanOrEqual(12)
    }
})

test('lights the full brick courses at mirrored room and corridor junctions', async ({
    page,
}, info) => {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )!
    const [floor] = generateDungeonFloors(cave)
    const junctionMap = (length: number) =>
        generateDungeonMap({ ...floor!, floorCount: 1 }, 'wall-junction', REGION_NAME, {
            width: 24,
            height: 22,
            rooms: [{ x: 4, y: 7, width: 14, height: 6, centerX: 11, centerY: 10 }],
            corridors: [{ x: 7, y: 13, width: 1, height: length }],
        }) as TiledMap
    for (const [asset, map] of [
        ['debug-junction-rails.json', junctionMap(4)],
        ['debug-junction-ends.json', junctionMap(1)],
    ] as const) {
        await page.route(`**/game/map/${asset}`, (route) =>
            route.fulfill({
                json: {
                    ...map,
                    layers: map.layers.filter(({ name }) => name !== 'Dungeon lights'),
                },
            })
        )
    }
    const views: WallJunctionView[] = [
        { asset: 'debug-junction-rails.json', column: 6, row: 13, side: 'east', continues: true },
        { asset: 'debug-junction-rails.json', column: 8, row: 13, side: 'west', continues: true },
        {
            asset: 'debug-junction-rails.json',
            column: 8,
            row: 13,
            side: 'west',
            continues: true,
            approachX: 16,
        },
        { asset: 'debug-junction-ends.json', column: 6, row: 13, side: 'east', continues: false },
        { asset: 'debug-junction-ends.json', column: 8, row: 13, side: 'west', continues: false },
    ]
    const result = await page.evaluate(
        (views) => window.engineHarness.dungeonWallJunctions(views),
        views
    )
    expect(result).toMatchObject(webgl2)
    for (const capture of result.captures) {
        const { name } = capture
        const path = info.outputPath(`${name}.png`)
        await writeFile(path, Buffer.from(capture.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path, contentType: 'image/png' })
        expect(capture.cap, name).toBeGreaterThan(75)
        expect(capture.masonry, name).toBeGreaterThan(55)
        expect(Math.min(...capture.rails, ...capture.rearCap), name).toBeGreaterThan(75)
        expect(Math.max(...capture.void), name).toBeLessThan(15)
    }
})

test('joins the exit rail and reveals just the narrow strip below the visible wall edge', async ({
    page,
}, info) => {
    const cave = debugDungeonDefinitions(CENTER_LOCATION_ID).find(
        ({ id }) => id === DEBUG_PROCEDURAL_CAVE_ID
    )!
    const [floor] = generateDungeonFloors({ ...cave, size: 'small', floorCount: 1 })
    const map = generateDungeonMap(floor!, 'wall-edge', REGION_NAME, {
        width: 42,
        height: 60,
        rooms: [{ x: 32, y: 47, width: 5, height: 7, centerX: 34, centerY: 50 }],
        corridors: [
            { x: 33, y: 41, width: 3, height: 3 },
            { x: 34, y: 44, width: 2, height: 3 },
            { x: 26, y: 50, width: 11, height: 3 },
        ],
    }) as TiledMap
    await page.route('**/game/map/debug-masonry-edges.json', (route) =>
        route.fulfill({
            json: { ...map, layers: map.layers.filter(({ name }) => name !== 'Dungeon lights') },
        })
    )
    const result = await page.evaluate(() => window.engineHarness.dungeonMasonryEdges())
    expect(result).toMatchObject(webgl2)
    const { wallRaw, wallLit, exitRaw, exitLit } = result
    for (const [name, frame] of Object.entries({ wallRaw, wallLit, exitRaw, exitLit })) {
        const path = info.outputPath(`${name}.png`)
        await writeFile(path, Buffer.from(frame.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path, contentType: 'image/png' })
    }
    expect
        .soft(Math.min(...wallRaw.adjacentBrick), 'bare bricks beside the edge')
        .toBeGreaterThan(65)
    expect
        .soft(Math.min(...wallLit.edge), `five-pixel brick edge ${wallLit.edge}`)
        .toBeGreaterThanOrEqual(64)
    expect.soft(Math.max(...wallLit.edge), 'shaded brick edge').toBeLessThan(85)
    expect.soft(Math.min(...wallLit.edgeMortar), 'visible mortar on the edge').toBeGreaterThan(14)
    expect
        .soft(Math.min(...wallLit.edge) - Math.max(...wallLit.edgeMortar), 'brick course contrast')
        .toBeGreaterThan(30)
    expect.soft(Math.max(...wallLit.adjacentBrick), 'brick body beside the edge').toBeLessThan(9)
    expect.soft(wallLit.visibleRail, 'directly lit rail').toBeGreaterThan(75)
    expect.soft(wallLit.shadowedFloor, 'actual floor behind the wall').toBeLessThan(9)
    expect.soft(Math.min(...exitRaw.rail), 'raw corridor rail above the arch').toBeGreaterThan(130)
    expect.soft(Math.min(...exitLit.rail), 'lit corridor rail above the arch').toBeGreaterThan(65)
    expect.soft(exitRaw.void, 'void above the arch').toBeLessThan(9)
    expect.soft(exitLit.void, 'void above the arch with the lantern').toBeLessThan(9)
})

test('lights the compact wall ascent and masonry around the wide stairs', async ({
    page,
}, info) => {
    const { floors } = buildDungeonFloorMaps(
        debugDungeonDefinitions(CENTER_LOCATION_ID),
        'ratata-debug',
        REGION_NAME,
        true
    )
    for (const [asset, locationId] of [
        ['debug-ascents', 'dungeon-debug-deep-floor-2'],
        ['debug-descent-backing', 'dungeon-debug-deepest-floor-2'],
    ]) {
        const map = floors.find(({ id }) => id === locationId)!.map
        await page.route(`**/game/map/${asset}.json`, (route) =>
            route.fulfill({
                json: {
                    ...map,
                    layers: map.layers.filter(({ name }) => name !== 'Dungeon lights'),
                },
            })
        )
    }
    const result = await page.evaluate(() => window.engineHarness.dungeonAscents())
    const { wide, left, right, insideBacking, outsideBacking } = result
    for (const [name, view] of Object.entries({
        wide,
        left,
        right,
        insideBacking,
        outsideBacking,
    })) {
        const frame = info.outputPath(`ascent-${name}.png`)
        await writeFile(frame, Buffer.from(view.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path: frame, contentType: 'image/png' })
    }
    expect(result).toMatchObject(webgl2)
    expect(Math.min(...wide.rearCap)).toBeGreaterThan(80)
    expect(Math.min(...wide.returns)).toBeGreaterThan(80)
    expect(Math.max(...wide.voidBesideCap)).toBeLessThan(15)
    expect(Math.min(...insideBacking.wall, ...outsideBacking.wall)).toBeGreaterThan(80)
    for (const side of [left, right]) {
        expect(Math.min(...side.cap)).toBeGreaterThan(70)
        expect(Math.min(...side.sides)).toBeGreaterThan(50)
    }
})

test('lights a revealed secret corridor from the correct sides of the walls', async ({
    page,
}, info) => {
    const secondFloor = generateDungeonFloors(debugDungeonDefinitions(CENTER_LOCATION_ID)[1]!)[1]!
    const map = generateDebugDungeonMap(secondFloor, 'ratata-debug', REGION_NAME) as TiledMap
    const reveals = readDungeonSecrets(map, secondFloor.id).map(({ id, cells }) => ({ id, cells }))
    await page.route('**/game/map/debug-landing-lighting.json', (route) =>
        route.fulfill({
            json: { ...map, layers: map.layers.filter(({ name }) => name !== 'Dungeon secrets') },
        })
    )
    const result = await page.evaluate(
        (reveals) => window.engineHarness.secretMouth(reveals),
        reveals
    )
    const { north, south, chamber } = result
    for (const [side, view] of Object.entries({ north, south, chamber })) {
        const frame = info.outputPath(`secret-from-${side}.png`)
        await writeFile(frame, Buffer.from(view.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(`secret-from-${side}`, { path: frame, contentType: 'image/png' })
    }
    expect(result).toMatchObject(webgl2)
    expect(Math.max(...north.shoulders)).toBeLessThan(15)
    expect(Math.max(...north.flame)).toBeLessThan(15)
    expect(Math.min(...north.rims)).toBeGreaterThan(70)
    expect(north.corridor).toBeGreaterThan(35)
    expect(Math.min(...south.shoulders)).toBeGreaterThan(35)
    expect(south.flame[0]).toBeGreaterThan(210)
    expect(Math.min(...chamber.joined)).toBeGreaterThan(70)
})

test('animates dungeon springs and spikes, and extinguishes a removed wall torch', async ({
    page,
}, info) => {
    const firstFloor = generateDungeonFloors(debugDungeonDefinitions(CENTER_LOCATION_ID)[0]!)[0]!
    const map = generateDebugDungeonMap(firstFloor, 'ratata-debug', REGION_NAME) as TiledMap
    const index = 18 * map.width + 10
    const spikes = {
        id: `${firstFloor.id}:spikes`,
        cells: [
            {
                index,
                floorGid: 2433,
                wallGid: 0,
                solid: false,
                surfaceGid: map.layers.find(({ name }) => name === 'Footstep surfaces')!.data![
                    index
                ]!,
            },
        ],
    }
    await page.route('**/game/map/debug-fixtures.json', (route) =>
        route.fulfill({
            json: { ...map, layers: map.layers.filter(({ name }) => name !== 'Dungeon secrets') },
        })
    )
    const result = await page.evaluate(
        (spikes) => window.engineHarness.dungeonFixtures(spikes),
        spikes
    )
    const { torch, spring, springLast, dark, held, holder, strike } = result
    for (const [name, view] of Object.entries({
        torch,
        spring,
        springLast,
        held,
        holder,
        strike,
    })) {
        const frame = info.outputPath(`dungeon-${name}.png`)
        await writeFile(frame, Buffer.from(view.imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path: frame, contentType: 'image/png' })
    }
    expect(result).toMatchObject(webgl2)
    expect(torch.flame[0]).toBeGreaterThan(210)
    expect(torch.halo[0]).toBeGreaterThan(45)
    expect(held.haloProfile).toEqual(torch.haloProfile)
    expect(held.haloProfile[0]).toBeGreaterThan(dark.haloProfile[0]! + 20)
    expect(held.haloProfile[1]).toBeGreaterThan(dark.haloProfile[1]! + 8)
    expect(Math.max(...held.haloProfile.slice(2))).toBeLessThan(15)
    expect(Math.max(...dark.halo, ...dark.flame)).toBeLessThan(15)
    expect(holder.holder[0]).toBeGreaterThan(70)
    expect(holder.flame[0]).toBeLessThan(torch.flame[0]! - 100)
    expect(new Set([torch, spring, springLast].map(({ flow }) => flow.join(','))).size).toBe(3)
    expect(spring.masonry).toEqual(torch.masonry)
    expect(springLast.masonry).toEqual(torch.masonry)
    expect(strike.raised).not.toEqual(strike.dormant)
    expect(strike.retracted).toEqual(strike.dormant)
    expect(strike.replay).toEqual(strike.dormant)
})
