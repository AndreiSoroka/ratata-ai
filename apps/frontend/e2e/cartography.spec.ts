import assert from 'node:assert/strict'

import { CARTOGRAPHER_ID, CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { WorldLocations } from '../../backend/src/game/worldLocations'
import { WorldMaps } from '../../backend/src/game/worldMaps'
import { crossDungeon, currentPassage, expectViewportFor } from './dungeon-navigation'
import { joinSocial } from './social-helpers'
import { approachForestMarket, gatherStarterMaterial, tradeStarterItem } from './starter-market'
import { captureInitialSnapshot, walkTo } from './world-navigation'

const seed = process.env['GAME_WORLD_SEED'] ?? 'fortifications-browser-2026'
const maps = new WorldMaps({ seed })

const cityDungeon = maps.dungeons.find(
    ({ surfaceLocationId, floor }) => surfaceLocationId === CENTER_LOCATION_ID && floor === 1
)

// GAME_WORLD_SEED=dungeon-106 has an active market and a quiet dungeon entrance chamber.
if (seed !== 'dungeon-106') {
    test('learns cartography from Nestor and surveys a region with surface flags', async ({
        page,
    }, info) => {
        test.setTimeout(240_000)
        const actor = await learnCartography(page, `Картограф ${info.project.name}`, 2, true)
        await surveyCity(page, actor)
        await expect.poll(() => sheetSurveyCount(page)).toBe(3)
        await collectArchiveCopy(page)
    })
} else {
    test('sketches a dungeon room from its own flag', async ({ page }) => {
        test.setTimeout(180_000)
        await learnCartography(page, 'Картограф подземелья', 1)
        const dungeon = cityDungeon
        assert(dungeon !== undefined)
        await crossDungeon(page, await currentPassage(page, dungeon.id))
        await expectViewportFor(page, dungeon.id)
        const flag = await initialRoomFlag(page)
        await walkTo(page, flag.position, 6)
        await clickFlag(page, flag.position)
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot?.cartography?.maps.some((sheet) =>
                                sheet.floors.some((floor) =>
                                    floor.rooms.some((room) => room.id === id)
                                )
                            ),
                    flag.id
                )
            )
            .toBe(true)
        await openAtlas(page)
        await expect(atlas(page).getByRole('button', { name: 'Зарисовать комнату' })).toHaveCount(0)
    })
}

async function surveyCity(page: Page, actor: { id: string }) {
    const world = new WorldLocations(maps.navigation(CENTER_LOCATION_ID), undefined, maps)
    const viewpoints = maps.cartographyViewpoints(
        CENTER_LOCATION_ID,
        actor,
        world.get(CENTER_LOCATION_ID).navigation
    )
    expect(viewpoints).toHaveLength(4)
    const [first, ...others] = [...viewpoints].reverse().slice(0, 3)
    assert(first !== undefined)
    await approachFlag(page, first)

    await test.step('Reports the missing paper through the first survey flag', async () => {
        const previousDrops = await page.evaluate(() => {
            const api = window.__ratataTest!
            const { player, snapshot } = api.getState()
            for (const paper of player!.inventory.filter(({ itemId }) => itemId === 'map_paper')) {
                api.send({
                    type: 'inventory_action',
                    action: 'drop',
                    itemInstanceId: paper.instanceId,
                })
            }
            return snapshot!.items
                .filter(({ itemId }) => itemId === 'map_paper')
                .map(({ id }) => id)
        })
        await expect.poll(() => paperCount(page)).toBe(0)
        await clickFlag(page, first.position)
        await expect(page.locator('.game-notice')).toHaveText(
            'Для карты не хватает бумаги (1 лист).'
        )
        await expect.poll(() => sheetSurveyCount(page)).toBe(0)
        await page.evaluate((previousIds) => {
            const api = window.__ratataTest!
            for (const item of api.getState().snapshot!.items) {
                if (item.itemId === 'map_paper' && !previousIds.includes(item.id)) {
                    api.send({ type: 'pickup_item', worldItemId: item.id })
                }
            }
        }, previousDrops)
        await expect.poll(() => paperCount(page)).toBe(2)
    })

    await clickFlag(page, first.position)
    await expect.poll(() => sheetSurveyCount(page)).toBe(1)
    for (const [index, point] of others.entries()) {
        await approachFlag(page, point)
        await clickFlag(page, point.position)
        const existingSheet = page.getByRole('menuitem', { name: /Земли Новогорода/u })
        await expect(existingSheet).toBeVisible()
        await existingSheet.press('KeyF')
        await expect.poll(() => sheetSurveyCount(page)).toBe(index + 2)
        await expect(atlas(page)).toBeHidden()
    }

    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyN')
    await expect
        .poll(() =>
            page.evaluate(
                () => window.__ratataTest!.getState().snapshot?.automation?.markers.length
            )
        )
        .toBe(1)

    const minimap = page.getByRole('complementary', { name: 'Миникарта' })
    await expect(minimap.getByText('Вы здесь', { exact: true })).toBeAttached()
    await minimap.getByRole('button', { name: 'Открыть карту' }).click()
    await expect(atlas(page).getByText('Заполнено 1/25 · 4%')).toBeVisible()
    await atlas(page)
        .getByRole('button', { name: /Новогород/u })
        .click()
    await expect(atlas(page).getByLabel('Рисунок местности')).toBeVisible()
    await expect(atlas(page).getByLabel('Приблизить карту')).toBeEnabled()
    await expect(atlas(page).getByText('Вы здесь', { exact: true })).toBeAttached()
    const marks = atlas(page).getByRole('list', { name: 'Личные метки' })
    await expect(marks.getByRole('listitem')).toContainText('N1')
    await expect(atlas(page).getByRole('button', { name: 'Зафиксировать область' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(atlas(page)).toBeHidden()
}

async function learnCartography(page: Page, nickname: string, paper: number, orderCopy = false) {
    const initial = captureInitialSnapshot(page)
    const id = await joinSocial(page, nickname, 'ranger')
    const resources = initial()?.adventure?.resourceNodes
    assert(resources !== undefined)

    await openAtlas(page)
    await expect(page.getByText('В сумке нет карт.', { exact: false })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Миникарта' })).toHaveCount(0)
    await page.keyboard.press('KeyM')
    await expect(atlas(page)).toBeHidden()

    await gatherStarterMaterial(page, resources, 'fiber', 8)
    if (orderCopy) await gatherStarterMaterial(page, resources, 'brushwood', 5)
    await approachForestMarket(page)
    await tradeStarterItem(page, 'fiber', 'sell')
    if (orderCopy) await tradeStarterItem(page, 'brushwood', 'sell')

    const archive = await openNestor(page)
    await archive.getByRole('button', { name: 'Изучить картографию' }).click()
    await expect.poll(() => learnedCartography(page)).toBe(true)
    for (const [price, itemId, count] of [
        [2, 'map_paper', paper],
        [4, 'quill', 1],
        [3, 'map_ink', 1],
    ] as const) {
        for (let bought = 1; bought <= count; bought++) {
            await archive.getByRole('button', { name: `Купить за ${price} ◈` }).click()
            await expect
                .poll(() =>
                    page.evaluate(
                        (id) =>
                            window
                                .__ratataTest!.getState()
                                .player!.inventory.filter((item) => item.itemId === id)
                                .reduce((total, item) => total + (item.quantity ?? 1), 0),
                        itemId
                    )
                )
                .toBe(bought)
        }
    }
    await page.keyboard.press('Escape')
    await expect(archive).toBeHidden()
    return { id }
}

async function openNestor(page: Page) {
    const navigation = maps.navigation(CENTER_LOCATION_ID)
    const nestor = navigation.grid.cityAnchors?.['service.cartographer']
    assert(nestor !== undefined)
    const house = navigation.grid.buildings?.find(
        ({ interior }) => interior.x === nestor.x && interior.y === nestor.y
    )
    assert(house !== undefined)
    await navigateTo(page, { x: house.entry.x, y: house.entry.y + 32 })
    await navigateTo(page, nestor, 16)
    await expect
        .poll(() =>
            page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.characters.some((actor) => actor.id === id),
                CARTOGRAPHER_ID
            )
        )
        .toBe(true)
    await page.evaluate(() => window.__ratataTest!.send({ type: 'cartography', action: 'open' }))
    const archive = page.getByRole('dialog', { name: 'Картография у Нестора' })
    await expect(archive).toBeVisible()
    return archive
}

async function collectArchiveCopy(page: Page) {
    const archive = await openNestor(page)
    await archive.getByRole('button', { name: /Заказать за 8/u }).click()
    await expect(archive.getByText(/^Готовится · \d+ с$/u)).toBeVisible()
    await archive.getByRole('button', { name: /Забрать за 4/u }).click()
    await expect(archive.getByRole('heading', { name: 'Ваши заказы' })).toHaveCount(0)
    await expect
        .poll(() =>
            page.evaluate(() =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.cartography?.maps.map(({ coverage }) => coverage)
            )
        )
        .toEqual([1, 3])
}

async function approachFlag(
    page: Page,
    { id, position }: { id: string; position: { x: number; y: number } }
) {
    await walkTo(page, position, 6)
    await expect.poll(() => visibleViewpoints(page)).toContain(id)
}

async function clickFlag(page: Page, position: { x: number; y: number }) {
    const point = await page.evaluate(
        ({ x, y }) => window.__ratataTest!.worldToPage({ x, y: y - 18 }),
        position
    )
    assert(point !== undefined)
    await page.mouse.click(point.x, point.y)
}

async function initialRoomFlag(page: Page) {
    const flag = () =>
        page.evaluate(() => window.__ratataTest!.getState().snapshot?.cartography?.surveys[0])
    await expect.poll(flag).toBeDefined()
    const point = await flag()
    assert(point !== undefined)
    return point
}

function atlas(page: Page) {
    return page.getByRole('dialog', { name: 'Персонаж', exact: true })
}

async function navigateTo(
    page: Page,
    destination: { x: number; y: number },
    tolerance = 8
): Promise<void> {
    const result = await page.evaluate(
        ({ destination, tolerance }) =>
            window.__ratataTest!.navigate(destination, { tolerance, timeoutMs: 25_000 }),
        { destination, tolerance }
    )
    expect(result.status, JSON.stringify(result)).toBe('arrived')
}

async function openAtlas(page: Page): Promise<void> {
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyM')
    await expect(atlas(page).getByRole('tab', { name: 'Карта', exact: true })).toHaveAttribute(
        'aria-selected',
        'true'
    )
}

function learnedCartography(page: Page): Promise<boolean> {
    return page.evaluate(
        () => window.__ratataTest!.getState().snapshot?.cartography?.learned === true
    )
}

function visibleViewpoints(page: Page): Promise<string[]> {
    return page.evaluate(
        () =>
            window.__ratataTest!.getState().snapshot?.cartography?.surveys.map(({ id }) => id) ?? []
    )
}

function paperCount(page: Page): Promise<number> {
    return page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .player!.inventory.filter(({ itemId }) => itemId === 'map_paper')
            .reduce((count, { quantity }) => count + (quantity ?? 1), 0)
    )
}

function sheetSurveyCount(page: Page): Promise<number> {
    return page.evaluate(
        (id) =>
            window.__ratataTest!.getState().snapshot?.cartography?.maps[0]?.observations[id] ?? 0,
        CENTER_LOCATION_ID
    )
}
