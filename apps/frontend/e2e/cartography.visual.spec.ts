import { expect, test } from '@playwright/test'

const atlas = '/iframe.html?id=pages-gameplay-characterwindow--cartography'
const drawing = '/iframe.html?id=pages-gameplay-cartographydrawing'

test('shows the region and its detailed drawing on desktop and a narrow screen', async ({
    page,
}) => {
    await page.goto(atlas)
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('tab', { name: 'Карта' })).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByText('Заполнено 3/25 · 12%')).toBeVisible()
    await expect(panel).toHaveScreenshot('cartography-region.png')
    await panel.getByRole('button', { name: 'Новогород' }).click()
    await expect(panel.getByRole('img', { name: 'Рисунок местности' })).toBeVisible()
    await expect(panel.getByText('Вы здесь')).toBeAttached()
    await expect(panel).toHaveScreenshot('cartography-detail.png')
    await page.setViewportSize({ width: 390, height: 844 })
    await panel.getByRole('button', { name: 'Обзор региона' }).click()
    await expect(panel).toHaveScreenshot('cartography-region-mobile.png')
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
