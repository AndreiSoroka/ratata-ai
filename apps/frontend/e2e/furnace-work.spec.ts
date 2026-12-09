import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    FURNACE_FUEL_OPTIONS,
    getWorldLocationDefinition,
    interactionApproachPoints,
    ironMineLocation,
    itemDurability,
    OVEN_FUEL_WOOD,
    type Vector2,
    type WorldChestSnapshot,
    type WorldDirection,
    type WorldObjectBounds,
    type WorldObjectSnapshot,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { WAREHOUSE_FUEL_RESERVE } from '../../backend/src/game/warehouseFuelReserve'
import { WorldMaps } from '../../backend/src/game/worldMaps'
import { currentMap, mapObjects, property } from './dungeon-navigation'
import { collapseTestControls } from './forest-work-helpers'
import { joinSocial } from './social-helpers'
import {
    approachForestMarket,
    buyStarterTool,
    gatherStarterMaterial,
    materialCount,
    tradeStarterItem,
} from './starter-market'
import { captureInitialSnapshot, enterBuilding, walkTo } from './world-navigation'

const seed = process.env['GAME_WORLD_SEED'] ?? 'fortifications-browser-2026'
const furnaceId = `${CENTER_LOCATION_ID}:furnace:smithy`

test.use({ actionTimeout: 10_000 })

test('smelts a usable sword with logs and brushwood without crypto.randomUUID', async ({
    page,
}) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await disableRandomUuid(page)
    const initial = captureInitialSnapshot(page)
    await joinSocial(page, 'Переплавщик')
    await collapseTestControls(page)

    await takeSimpleSword(page, initial()!.chests)
    await collectBarrelWood(page, 5)
    await expect.poll(() => materialCount(page, 'wood')).toBe(5)
    await gatherStarterMaterial(page, initial()!.adventure!.resourceNodes, 'brushwood', 1)
    await expect.poll(() => materialCount(page, 'simple_sword')).toBe(1)
    const sword = await page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .player!.inventory.find(({ itemId }) => itemId === 'simple_sword')
    )
    expect(sword).toBeDefined()
    expect(itemDurability(sword!)).toBeGreaterThan(0)
    const brushwood = await materialCount(page, 'brushwood')

    await approachFurnace(page)
    await startSmelt(page, sword!.instanceId)
    await expect.poll(async () => (await furnace(page))?.furnace?.status).toBe('working')
    await expect(page.getByRole('dialog', { name: 'Печь' })).toBeHidden()
    await expect.poll(() => materialCount(page, 'simple_sword')).toBe(0)
    await expect.poll(() => materialCount(page, 'wood')).toBe(0)
    await expect.poll(() => materialCount(page, 'brushwood')).toBe(brushwood - 1)
    await expect.poll(() => materialCount(page, 'scrap'), { timeout: 40_000 }).toBe(1)
    await expect.poll(async () => (await furnace(page))?.furnace?.status).toBe('idle')
})

test('buys the first pickaxe, mines ore and shares the furnace result through F', async ({
    page,
}) => {
    // Ordinary market provisioning can require another harvest before Ignat's timed batch.
    test.setTimeout(780_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    const initial = captureInitialSnapshot(page)
    await joinSocial(page, 'Плавильщик')
    await collapseTestControls(page)
    const world = initial()!

    await test.step('Pay for both tools with ordinary starter materials', async () => {
        expect(world.adventure!.resourceNodes.some(({ kind }) => kind === 'scrap')).toBe(false)
        await buyStarterTool(page, world, 'pickaxe', true)
    })

    await test.step('Gather fuel and mine at the exterior ore face', async () => {
        await collectFurnaceMaterials(page, world.adventure!.resourceNodes)
    })

    await test.step('Smelt after using the furnace interaction and collect automatically', async () => {
        const brushwood = await materialCount(page, 'brushwood')
        await approachFurnace(page)
        await startSmelt(page)
        await expect.poll(async () => (await furnace(page))?.furnace?.status).toBe('working')
        await expect
            .poll(() =>
                page.evaluate(() => window.__ratataTest!.getState().player?.control?.furnace?.id)
            )
            .toBe(furnaceId)
        await expect.poll(() => materialCount(page, 'scrap'), { timeout: 40_000 }).toBe(1)
        await expect.poll(() => materialCount(page, 'wood')).toBe(5)
        await expect.poll(() => materialCount(page, 'brushwood')).toBe(brushwood - 1)
    })

    const other = await page.context().newPage()
    try {
        await test.step('Leave the second batch for another player to collect', async () => {
            await disableRandomUuid(other)
            await joinSocial(other, 'Подмастерье')
            await collapseTestControls(other)
            await approachFurnace(other)
            await startSmelt(page)
            await expect.poll(async () => (await furnace(page))?.furnace?.status).toBe('working')
            await page.evaluate(() => {
                const api = window.__ratataTest!
                api.send({ type: 'move_input', axis: { x: -1, y: 0 } })
            })
            await expect
                .poll(() =>
                    page.evaluate(() => window.__ratataTest!.getState().player?.control?.furnace)
                )
                .toBeUndefined()
            await page.evaluate(() =>
                window.__ratataTest!.send({ type: 'move_input', axis: { x: 0, y: 0 } })
            )
            await expect
                .poll(async () => (await furnace(other))?.furnace?.status, { timeout: 40_000 })
                .toBe('ready')
            await useByKey(other, `world:${furnaceId}`)
            const panel = other.getByRole('dialog', { name: 'Печь' })
            await panel.getByRole('button', { name: 'Забрать железо' }).click()
            await expect.poll(() => materialCount(other, 'scrap')).toBe(1)
            await expect.poll(() => materialCount(page, 'scrap')).toBe(1)
            await expect.poll(async () => (await furnace(other))?.furnace?.status).toBe('idle')
        })

        const warehouse = await test.step('Supply the warehouse through normal trades', () =>
            supplySmithAtMarket(page, world.adventure!.resourceNodes))

        await test.step('Ignat smelts sold ore in the same furnace and stocks the iron', async () => {
            await expect
                .poll(async () => (await furnace(other))?.furnace?.status, {
                    timeout: 60_000,
                    message: `Ignat starts smelting with warehouse stock ${JSON.stringify(warehouse)}`,
                })
                .toBe('working')
            const { iron: before } = await smithMarketRows(other)
            // An older delivery can age out of the market's ten-minute window during this batch.
            await expect
                .poll(
                    async () => {
                        const { iron: row } = await smithMarketRows(other)
                        return (
                            row.stock > before.stock ||
                            row.deliveredLast10Minutes > before.deliveredLast10Minutes
                        )
                    },
                    {
                        timeout: 45_000,
                        message: 'Ignat delivers another iron to the city warehouse',
                    }
                )
                .toBe(true)
            await expect.poll(async () => (await furnace(other))?.furnace?.status).toBe('idle')
            await expect.poll(() => materialCount(other, 'scrap')).toBe(1)
        })
    } finally {
        await other.close()
    }
})

async function disableRandomUuid(page: Page): Promise<void> {
    await page.addInitScript(() => {
        Object.defineProperty(Crypto.prototype, 'randomUUID', {
            configurable: true,
            value: undefined,
        })
    })
}

async function takeSimpleSword(page: Page, chests: readonly WorldChestSnapshot[]): Promise<void> {
    for (const chest of chests.filter(
        ({ id, itemCount }) => /^chest_forest_[2-5]$/u.test(id) && itemCount > 0
    )) {
        const found = await page.evaluate(async ({ id, position }) => {
            const api = window.__ratataTest!
            const reached = await api.navigate(position, { tolerance: 20, timeoutMs: 20_000 })
            if (reached.status !== 'arrived') return false
            const opened = await api.act(
                { type: 'open_chest', chestId: id },
                { until: { type: 'chest', chestId: id } }
            )
            if (opened.status !== 'condition_met') return false
            const sword = api
                .getState()
                .snapshot?.chest?.items.find(({ itemId }) => itemId === 'simple_sword')
            const taken =
                sword &&
                (
                    await api.act(
                        { type: 'take_chest_item', chestId: id, itemInstanceId: sword.instanceId },
                        { until: { type: 'inventory', itemId: 'simple_sword', atLeast: 1 } }
                    )
                ).status === 'condition_met'
            await api.act(
                { type: 'close_chest', chestId: id },
                { until: { type: 'chest', chestId: null } }
            )
            return Boolean(taken)
        }, chest)
        if (found) return
    }
    expect(await materialCount(page, 'simple_sword'), 'A forest chest provides a sword').toBe(1)
}

async function equip(page: Page, itemId: 'pickaxe' | 'stone_axe'): Promise<void> {
    await page.evaluate((id) => {
        const api = window.__ratataTest!
        if (api.getState().player!.equipment.weapon?.itemId === id) return
        const item = api.getState().player!.inventory.find(({ itemId }) => itemId === id)!
        api.send({ type: 'inventory_action', action: 'equip', itemInstanceId: item.instanceId })
    }, itemId)
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player?.equipment.weapon?.itemId)
        )
        .toBe(itemId)
}

async function gatherWood(
    page: Page,
    resources: readonly AdventureResourceNode[],
    target = 10
): Promise<void> {
    await equip(page, 'stone_axe')
    const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    const distance = (point: Vector2) => Math.hypot(position.x - point.x, position.y - point.y)
    const trees = resources
        .filter(
            ({ source, treeSize, bounds }) => source === 'tree' && treeSize !== 'small' && bounds
        )
        .sort((a, b) => distance(a.position) - distance(b.position))
    for (const tree of trees) {
        const carried = await materialCount(page, 'wood')
        if (carried >= target) break
        if (!(await approachBounds(page, tree.bounds!))) continue
        await chopTree(page, tree.id, carried, target)
    }
    await expect.poll(() => materialCount(page, 'wood')).toBeGreaterThanOrEqual(target)
}

async function approachBounds(page: Page, bounds: WorldObjectBounds): Promise<boolean> {
    const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    const point = interactionApproachPoints(position, [bounds], 16)[0]!
    return page.evaluate(
        async (target) =>
            (await window.__ratataTest!.navigate(target, { tolerance: 8, timeoutMs: 25_000 }))
                .status === 'arrived',
        point
    )
}

async function chopTree(
    page: Page,
    nodeId: string,
    carried: number,
    target: number
): Promise<void> {
    const harvest = await page.evaluate((nodeId) => {
        const api = window.__ratataTest!
        const snapshot = api.getState().snapshot!
        const tree = snapshot.adventure!.resourceNodes.find(({ id }) => id === nodeId)
        if (tree?.phase !== 'ready') return undefined
        api.send({ type: 'auto_action', action: { kind: 'gather', nodeId } })
        return { tick: snapshot.tick, remaining: tree.remaining }
    }, nodeId)
    if (!harvest) return

    const goal = Math.min(target, carried + harvest.remaining)
    try {
        await page.waitForFunction(
            ({ tick, goal, nodeId }) => {
                const state = window.__ratataTest!.getState()
                if (!state.snapshot || state.snapshot.tick <= tick + 3) return false
                const action = state.player?.control?.action
                return (
                    (state.snapshot.adventure?.materials.wood ?? 0) >= goal ||
                    action?.kind !== 'gather' ||
                    action.nodeId !== nodeId
                )
            },
            { tick: harvest.tick, goal, nodeId },
            // Repeat chopping can pause for energy recovery between several logs.
            { timeout: 120_000 }
        )
    } finally {
        await page.evaluate(() => window.__ratataTest!.stop())
    }
}

async function collectBarrelWood(page: Page, count = 6): Promise<void> {
    const navigation = new WorldMaps({ seed }).navigation(CENTER_LOCATION_ID)
    const barrels = navigation.grid.containers?.filter(({ contents }) =>
        contents.some(({ itemId }) => itemId === 'wood')
    )
    for (const barrel of barrels ?? []) {
        if ((await materialCount(page, 'wood')) >= count) break
        const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
        const approaches = interactionApproachPoints(position, [barrel.bounds], 8).filter(
            (point) => navigation.findPathWorld(position, point, true).length > 0
        )
        await page.evaluate(
            async ({ chestId, approaches }) => {
                const api = window.__ratataTest!
                for (const point of approaches) {
                    const reached = await api.navigate(point, { tolerance: 4, timeoutMs: 25_000 })
                    if (reached.status !== 'arrived') continue
                    const opened = await api.act(
                        { type: 'open_chest', chestId },
                        { until: { type: 'chest', chestId }, timeoutMs: 1000 }
                    )
                    if (opened.status !== 'condition_met') continue
                    const state = api.getState().snapshot!
                    const wood = state.chest?.items.find(({ itemId }) => itemId === 'wood')
                    if (wood) {
                        await api.act(
                            { type: 'take_chest_item', chestId, itemInstanceId: wood.instanceId },
                            {
                                until: {
                                    type: 'inventory',
                                    itemId: 'wood',
                                    atLeast: state.adventure!.materials.wood + 1,
                                },
                            }
                        )
                    }
                    await api.act(
                        { type: 'close_chest', chestId },
                        { until: { type: 'chest', chestId: null } }
                    )
                    break
                }
            },
            { chestId: barrel.id, approaches }
        )
    }
}

async function collectFurnaceMaterials(
    page: Page,
    cityResources: readonly AdventureResourceNode[]
): Promise<void> {
    const locationId = ironMineLocation(seed)
    const city = getWorldLocationDefinition(CENTER_LOCATION_ID)!
    const site = getWorldLocationDefinition(locationId)!
    const direction: WorldDirection =
        site.column < city.column
            ? 'west'
            : site.column > city.column
              ? 'east'
              : site.row < city.row
                ? 'north'
                : 'south'
    const back = { west: 'east', east: 'west', north: 'south', south: 'north' } as const
    await collectBarrelWood(page)
    await gatherWood(page, cityResources)
    await gatherStarterMaterial(page, cityResources, 'brushwood', 2)
    await equip(page, 'pickaxe')
    await travel(page, direction)
    await travel(page, direction)
    const nodeId = `${locationId}:mine:iron`
    const face = mapObjects(await currentMap(page), 'Harvest sources').find(
        (object) => property(object, 'sourceId') === nodeId
    )
    expect(face).toBeDefined()
    await walkTo(page, { x: face!.x + 8, y: face!.y + 25 }, 7)
    await useByKey(page, `resource:${nodeId}`)
    await expect
        .poll(() => materialCount(page, 'iron_ore'), { timeout: 125_000 })
        .toBeGreaterThanOrEqual(3)
    await page.evaluate(() => window.__ratataTest!.stop())
    for (let leg = 0; leg < 2; leg += 1) await travel(page, back[direction])
}

async function travel(page: Page, direction: WorldDirection): Promise<void> {
    const result = await page.evaluate(
        (step) => window.__ratataTest!.travel(step, { timeoutMs: 35_000 }),
        direction
    )
    expect(result.status, result.reason).toBe('arrived')
}

async function useByKey(page: Page, key: string): Promise<void> {
    await selectByKey(page, key)
    await page.keyboard.press('KeyF')
}

async function selectByKey(page: Page, key: string, explicit = false): Promise<void> {
    await page.bringToFront()
    await page.locator('canvas[data-game-canvas=true]').focus()
    const hotbar = page.locator('.hotbar')
    const attribute = explicit ? 'data-selected-target-key' : 'data-focused-target-key'
    for (let count = 0; count < 20; count += 1) {
        if ((await hotbar.getAttribute(attribute)) === key) break
        await page.keyboard.press('Tab')
    }
    await expect(hotbar).toHaveAttribute(attribute, key)
}

async function furnace(page: Page): Promise<WorldObjectSnapshot | undefined> {
    return page.evaluate(
        (id) =>
            window
                .__ratataTest!.getState()
                .snapshot?.adventure?.worldObjects?.find((object) => object.id === id),
        furnaceId
    )
}

async function supplySmithAtMarket(page: Page, resources: readonly AdventureResourceNode[]) {
    await page.bringToFront()
    const stockBefore = await smithMarketRows(page)
    const fuel = FURNACE_FUEL_OPTIONS.wood
    const woodShortage = Math.max(
        0,
        WAREHOUSE_FUEL_RESERVE.wood + fuel.wood - stockBefore.wood.stock
    )
    // The bakery and residents can draw wood from the same warehouse during the delivery.
    const wood =
        woodShortage > 0
            ? woodShortage + OVEN_FUEL_WOOD + Math.ceil(stockBefore.wood.consumptionPer10Minutes)
            : 0
    const brushwood = Math.max(
        0,
        WAREHOUSE_FUEL_RESERVE.brushwood + fuel.brushwood - stockBefore.brushwood.stock
    )
    if (wood > 0) await gatherWood(page, resources, wood)
    if (brushwood > 0) await gatherStarterMaterial(page, resources, 'brushwood', brushwood)
    await approachForestMarket(page)
    if (wood > 0) await tradeStarterItem(page, 'wood', 'sell', wood)
    if (brushwood > 0) await tradeStarterItem(page, 'brushwood', 'sell', brushwood)

    const stock = await smithMarketRows(page)
    for (let surplus = stock.iron.stock - stock.iron.target + 1; surplus > 0; surplus -= 1)
        await tradeStarterItem(page, 'scrap', 'buy')
    if (stock.ore.stock >= stock.ore.capacity) await tradeStarterItem(page, 'iron_ore', 'buy')
    const ore = await materialCount(page, 'iron_ore')
    await tradeStarterItem(page, 'iron_ore', 'sell', 1)
    await expect.poll(() => materialCount(page, 'iron_ore')).toBe(ore - 1)
    const stockAfter = await smithMarketRows(page)
    return {
        wood: stockAfter.wood.stock,
        brushwood: stockAfter.brushwood.stock,
        iron: stockAfter.iron.stock,
        ore: stockAfter.ore.stock,
    }
}

function smithMarketRows(page: Page) {
    return page.evaluate(() => {
        const rows = window.__ratataTest!.getState().snapshot!.adventure!.market!.rows
        return {
            wood: rows.find(({ itemId }) => itemId === 'wood')!,
            brushwood: rows.find(({ itemId }) => itemId === 'brushwood')!,
            iron: rows.find(({ itemId }) => itemId === 'scrap')!,
            ore: rows.find(({ itemId }) => itemId === 'iron_ore')!,
        }
    })
}

async function approachFurnace(page: Page): Promise<void> {
    await enterBuilding(page, 'Кузница')
    const oven = mapObjects(await currentMap(page), 'World interactions').find(
        (object) => object.type === 'furnace'
    )
    expect(oven).toBeDefined()
    await walkTo(page, { x: oven!.x + 16, y: oven!.y + 27 }, 6)
    await expect.poll(async () => (await furnace(page))?.id).toBe(furnaceId)
}

async function startSmelt(page: Page, swordInstanceId?: string): Promise<void> {
    const status = async () => (await furnace(page))?.furnace?.status
    await expect.poll(status, { timeout: 95_000 }).toBe('idle')
    await selectByKey(page, `world:${furnaceId}`, swordInstanceId !== undefined)
    if (swordInstanceId !== undefined) await expectFurnaceLabel(page)
    await page.keyboard.press('KeyF')
    const panel = page.getByRole('dialog', { name: 'Печь' })
    const material = panel.getByRole('combobox', { name: 'Сырьё' })
    if (swordInstanceId !== undefined) {
        await material.selectOption(swordInstanceId)
        await panel.getByRole('combobox', { name: 'Топливо' }).selectOption('wood')
    }
    await expect(material).toHaveValue(swordInstanceId ?? 'iron_ore')
    await panel.getByRole('button', { name: 'Начать плавку' }).click()
}

async function expectFurnaceLabel(page: Page): Promise<void> {
    await expect
        .poll(() => page.evaluate(() => window.__ratataGameDebug?.displayedTargetName?.()))
        .toBe('Печь')
    const bounds = (await furnace(page))!.bounds
    const { frame, whitePixels } = await page.evaluate(async ({ x, y, width, height }) => {
        const debug = window.__ratataGameDebug!
        // The chimney is one footprint height above the interaction rectangle.
        const from = debug.worldToPage!({ x, y: y - 2 * height })!
        const to = debug.worldToPage!({ x: x + width, y: y - height })!
        const canvas = document.querySelector('canvas[data-game-canvas=true]')!
        const viewport = canvas.getBoundingClientRect()
        const frame = (await debug.captureFrame!())!
        const image = new Image()
        image.src = frame
        await image.decode()
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const scaleX = image.width / viewport.width
        const scaleY = image.height / viewport.height
        const { data } = ctx.getImageData(
            (from.x - viewport.left - scrollX) * scaleX,
            (from.y - viewport.top - scrollY) * scaleY,
            (to.x - from.x) * scaleX,
            (to.y - from.y) * scaleY
        )
        let whitePixels = 0
        for (let index = 0; index < data.length; index += 4) {
            if (data[index]! >= 240 && data[index + 1]! >= 240 && data[index + 2]! >= 240)
                whitePixels += 1
        }
        return { frame, whitePixels }
    }, bounds)
    await test.info().attach('selected furnace', {
        body: Buffer.from(frame.split(',')[1]!, 'base64'),
        contentType: 'image/png',
    })
    expect(whitePixels, 'White label pixels above the furnace chimney').toBeGreaterThan(10)
}
