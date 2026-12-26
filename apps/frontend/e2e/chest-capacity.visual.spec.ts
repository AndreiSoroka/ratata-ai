import { expect, test } from '@playwright/test'

for (const width of [1280, 390, 320]) {
    test(`full chest shows available transfers at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/iframe.html?id=pages-gameplay-chestcontainer--full-chest&viewMode=story')
        const dialog = page.getByRole('dialog', { name: 'Рюкзак и сундук' })
        await expect(dialog.getByRole('button', { name: 'Закрыть контейнер' })).toBeInViewport()
        await expect(dialog.getByRole('heading', { name: 'Сундук 25 / 25' })).toBeVisible()
        const bag = dialog.locator('[data-chest-pane="bag"]')
        await expect(bag.getByRole('button', { name: /Топор/ })).toBeDisabled()
        await expect(bag.getByRole('button', { name: /Лечебные травы × 2/ })).toBeEnabled()
        const first = dialog.locator('[data-dialog-action="chest:chest-herbs"]')
        await expect(first).toBeFocused()
        await expect(first).toBeInViewport()
        const all = dialog.getByRole('button', { name: 'Забрать всё' })
        await expect(all).toHaveAccessibleName('Забрать всё Удерживайте F')
        await expect(all.locator('[data-input-icon="F"]')).toBeInViewport()
        await expect(dialog.locator('.chest-hint [data-input-icon]')).toHaveCount(11)
        await expect(all).toBeInViewport()
        const bounds = await dialog.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.y).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
        expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
            true
        )
        await page.evaluate(async () => {
            await document.fonts.ready
            await Promise.all(Array.from(document.images, (image) => image.decode()))
        })
        await expect(dialog).toHaveScreenshot(`full-chest-${width}.png`)
    })
}

test('full chest shows hold progress without moving focus and cancels it on navigation', async ({
    page,
}) => {
    await page.goto('/iframe.html?id=pages-gameplay-chestcontainer--full-chest&viewMode=story')
    const first = page.locator('[data-dialog-action="chest:chest-herbs"]')
    const all = page.getByRole('button', { name: 'Забрать всё' })
    await expect(first).toBeFocused()
    await page.evaluate(() => document.fonts.ready)
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
    await page.keyboard.down('f')
    try {
        await expect(first).toBeFocused()
        await expect(all).toHaveAttribute('data-highlighted', 'true')
        await expect(all).toHaveScreenshot('take-all-hold.png')
        await page.keyboard.press('ArrowDown')
        await expect(page.locator('[data-dialog-action="chest:boots"]')).toBeFocused()
        await expect(all).not.toHaveAttribute('data-highlighted', 'true')
    } finally {
        await page.keyboard.up('f')
    }
})
