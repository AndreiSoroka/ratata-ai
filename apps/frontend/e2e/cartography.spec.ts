import assert from 'node:assert/strict'

import { CARTOGRAPHER_ID, CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { WorldMaps } from '../../backend/src/game/worldMaps'
import { joinSocial, socialMenu } from './social-helpers'
import { approachForestMarket, gatherStarterMaterial, tradeStarterItem } from './starter-market'
import { captureInitialSnapshot, walkTo } from './world-navigation'

test('learns cartography from Nestor and surveys a region from three viewpoints', async ({
    page,
}, info) => {
    test.setTimeout(180_000)
    const initial = captureInitialSnapshot(page)
    await joinSocial(page, `Картограф ${info.project.name}`, 'ranger')
    const resources = initial()?.adventure?.resourceNodes
    assert(resources !== undefined)

    await openAtlas(page)
    await expect(page.getByText('В сумке нет карт.', { exact: false })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Миникарта' })).toHaveCount(0)
    await page.keyboard.press('KeyM')
    await expect(atlas(page)).toBeHidden()

    await gatherStarterMaterial(page, resources, 'fiber', 8)
    await approachForestMarket(page)
    await tradeStarterItem(page, 'fiber', 'sell')

    const maps = new WorldMaps({
        seed: process.env['GAME_WORLD_SEED'] ?? 'fortifications-browser-2026',
    })
    const navigation = maps.navigation(CENTER_LOCATION_ID)
    const nestor = navigation.grid.cityAnchors?.['service.cartographer']
    const viewpoints = maps.cartographySurface(CENTER_LOCATION_ID)?.points
    assert(nestor !== undefined && viewpoints !== undefined)
    const house = navigation.grid.buildings?.find(
        ({ interior }) => interior.x === nestor.x && interior.y === nestor.y
    )
    assert(house !== undefined)
    await navigateTo(page, { x: house.entry.x, y: house.entry.y + 32 })
    await navigateTo(page, nestor, 16)
    await socialMenu(page, CARTOGRAPHER_ID, /^Картография у Нестора$/u)
    const archive = page.getByRole('dialog', { name: 'Картография у Нестора' })
    await archive.getByRole('button', { name: 'Изучить картографию' }).click()
    await expect.poll(() => learnedCartography(page)).toBe(true)
    for (const [price, itemId] of [
        [2, 'map_paper'],
        [4, 'quill'],
        [3, 'map_ink'],
    ] as const) {
        await archive.getByRole('button', { name: `Купить за ${price} ◈` }).click()
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .player!.inventory.some((item) => item.itemId === id),
                    itemId
                )
            )
            .toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(archive).toBeHidden()

    for (const [index, point] of [...viewpoints].reverse().slice(0, 3).entries()) {
        await walkTo(page, point.position, 6)
        await expect.poll(() => visibleViewpoints(page)).toContain(point.id)
        await openAtlas(page)
        await atlas(page).getByRole('button', { name: 'Зафиксировать область' }).click()
        await expect.poll(() => sheetSurveyCount(page)).toBe(index + 1)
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
})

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

function sheetSurveyCount(page: Page): Promise<number> {
    return page.evaluate(
        (id) =>
            window.__ratataTest!.getState().snapshot?.cartography?.maps[0]?.observations[id] ?? 0,
        CENTER_LOCATION_ID
    )
}
