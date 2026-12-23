import { expect, test } from '@playwright/test'

const atlas = '/iframe.html?id=pages-gameplay-characterwindow--cartography'
const drawing = '/iframe.html?id=pages-gameplay-cartographydrawing'

test('shows the region and its detailed drawing on desktop and a narrow screen', async ({
    page,
}) => {
    await page.goto(atlas)
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('tab', { name: 'Карта' })).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByText('Заполнено 5/25 · 20%')).toBeVisible()
    await expect(panel).toHaveScreenshot('cartography-region.png')
    await panel.getByRole('button', { name: 'Новогород' }).click()
    await expect(panel.getByRole('img', { name: 'Рисунок местности' })).toBeVisible()
    await expect(panel.getByText('Вы здесь')).toBeAttached()
    await expect(panel).toHaveScreenshot('cartography-detail.png')
    await page.setViewportSize({ width: 390, height: 844 })
    await panel.getByRole('button', { name: 'Обзор региона' }).click()
    await expect(panel).toHaveScreenshot('cartography-region-mobile.png')
})

test('joins roads and a lake on one drawing and keeps only mapped areas selectable', async ({
    page,
}) => {
    await page.goto(atlas)
    const panel = page.getByRole('dialog')
    const overview = panel.getByRole('img', { name: 'Обзор региона' })
    await expect(overview).toBeVisible()
    const region = await overview.evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext('2d')!
        const tile = canvas.width / (5 * 32)
        const pixel = (x: number, y: number) => {
            const rgba = context.getImageData(x * tile, y * tile, 1, 1).data
            return '#' + Array.from(rgba, (n) => n.toString(16).padStart(2, '0')).join('')
        }
        return {
            road: getComputedStyle(canvas).getPropertyValue('--ui-cartography-road').trim() + 'ff',
            water:
                getComputedStyle(canvas).getPropertyValue('--ui-cartography-water').trim() + 'ff',
            timber:
                getComputedStyle(canvas).getPropertyValue('--ui-cartography-timber').trim() + 'ff',
            decks: [pixel(2 * 32 + 17.5, 26 + 7), pixel(3 * 32 + 6, 26 + 11.5)],
            river: [0.5, -0.5].flatMap((step) => [
                pixel(3 * 32 + step, 26 + 8.5),
                pixel(3 * 32 + 3.5, 2 * 26 + step),
            ]),
            unknownRiver: pixel(2 * 32 - 0.5, 26 + 9.5),
            // Both sides of the two city exits and the two offset crossings.
            crossings: [0.5, -0.5].flatMap((step) => [
                pixel(3 * 32 + step, 2 * 26 + 13.5),
                pixel(2 * 32 + 16.5, 2 * 26 + step),
                pixel(3 * 32 + step, 26 + 11.5),
                pixel(3 * 32 + 14.5, 2 * 26 + step),
            ]),
            // The eastern gardens and the eastern road share a lake but no road.
            shore: [0.5, -0.5].map((step) =>
                Array.from({ length: 26 }, (_, row) => pixel(4 * 32 + step, 2 * 26 + row + 0.5))
            ),
            unknown: pixel(2 * 32 + 18.5, 26 - 0.5),
        }
    })
    expect(new Set(region.crossings)).toEqual(new Set([region.road]))
    expect(new Set(region.river)).toEqual(new Set([region.water]))
    expect(new Set(region.decks)).toEqual(new Set([region.timber]))
    expect(region.unknownRiver).toBe('#00000000')
    expect(region.shore[0]).toEqual(region.shore[1])
    expect(region.shore[0]!.slice(15, 24)).toEqual(Array(9).fill(region.water))
    expect(region.shore.flat()).not.toContain(region.road)
    expect(region.unknown).toBe('#00000000')
    await panel.getByTitle('Не зарисовано · 1, 1').click()
    await expect(overview).toBeVisible()
    const barrows = panel.getByRole('button', { name: 'Забытые курганы' })
    await barrows.press('Enter')
    const back = panel.getByRole('button', { name: 'Обзор региона' })
    await expect(back).toBeFocused()
    await expect(panel.getByText('Забытые курганы')).toBeVisible()
    await back.press('Space')
    await expect(barrows).toBeFocused()
})

test('shows the bridge on a detailed sheet and on the minimap', async ({ page }) => {
    await page.goto(drawing + '--river-bridge')
    const map = page.getByRole('img', { name: 'Рисунок местности' })
    await expect(map).toBeVisible()
    await expect(map).toHaveScreenshot('cartography-river-bridge.png')
    await page.goto('/iframe.html?id=pages-gameplay-cartographyminimap--river-bridge')
    const minimap = page.getByRole('complementary', { name: 'Миникарта' })
    await expect(minimap.getByText('Забытые курганы')).toBeVisible()
    await expect(minimap).toHaveScreenshot('cartography-river-minimap.png')
})

test.describe('touch navigation', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

    test('opens each mapped area and returns to the same sheet', async ({ page }) => {
        await page.goto(atlas)
        const panel = page.getByRole('dialog')
        for (const name of [
            'Новогород',
            'Северные предместья',
            'Восточные сады',
            'Восточный тракт',
            'Забытые курганы',
        ]) {
            await panel.getByRole('button', { name, exact: true }).tap()
            await expect(panel.getByText(name, { exact: true })).toBeVisible()
            await panel.getByRole('button', { name: 'Обзор региона' }).tap()
        }
        await expect(panel.getByRole('img', { name: 'Обзор региона' })).toBeVisible()
    })
})

test('renders a surveyed floor and hides the position marker when no pose is supplied', async ({
    page,
}) => {
    await page.goto(drawing + '--dungeon')
    const map = page.getByRole('img', { name: 'Рисунок местности' })
    await expect(map).toBeVisible()
    await expect(page.getByText('Вы здесь')).toBeAttached()
    await expect(map.locator('..')).toHaveScreenshot('cartography-dungeon.png')
    await page.goto(drawing + '--without-position')
    await expect(map).toBeVisible()
    await expect(page.getByText('Вы здесь')).toHaveCount(0)
    await expect(map.locator('..')).toHaveScreenshot('cartography-no-position.png')
})

test('a map reader can open and collapse the minimap without a position marker', async ({
    page,
}) => {
    await page.goto('/iframe.html?id=pages-gameplay-cartographyminimap--without-position')
    const minimap = page.getByRole('complementary', { name: 'Миникарта' })
    await expect(minimap.getByRole('button', { name: 'Открыть карту' })).toBeVisible()
    await expect(minimap.getByText('Вы здесь')).toHaveCount(0)
    await expect(minimap).toHaveScreenshot('cartography-minimap.png')
    await minimap.getByRole('button', { name: 'Свернуть миникарту' }).click()
    await expect(minimap.getByRole('button', { name: 'Открыть карту' })).toHaveCount(0)
    await expect(minimap).toHaveScreenshot('cartography-minimap-collapsed.png')
    await minimap.getByRole('button', { name: 'Развернуть миникарту' }).click()
    await expect(minimap.getByRole('button', { name: 'Открыть карту' })).toBeVisible()
})

test('shows private annotations on the detailed map', async ({ page }) => {
    await page.goto(drawing + '--personal-markers')
    const map = page.getByRole('img', { name: 'Рисунок местности' })
    await expect(map).toBeVisible()
    const marks = page.getByRole('list', { name: 'Личные метки' })
    await expect(marks.getByRole('listitem')).toContainText('N2 Место встречи')
    await expect(map.locator('..')).toHaveScreenshot('cartography-personal-markers.png')
})
