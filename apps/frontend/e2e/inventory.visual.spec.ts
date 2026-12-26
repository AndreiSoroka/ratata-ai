import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

test('inventory shows freshness, satiety and the use action for energy food', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await page.goto(uiStoryUrl('entities-items-inventoryitemdetails--fresh-food'))
    const details = page.locator('.inventory-actions')
    await expect(details.getByText('Свежий ещё 12 мин')).toBeVisible()
    await expect(details.getByText('+60 к сытости')).toBeVisible()
    await expect(details.getByRole('button', { name: 'Съесть' })).toBeEnabled()
    await expect(details.locator('.inventory-hotbar-help [data-input-icon="Shift"]')).toBeVisible()
    await expect(details.locator('.inventory-hotbar-slots [data-input-icon]')).toHaveCount(4)
    await readyUiStory(page)
    await expectUiFits(details, 390)
    await expect(details).toHaveScreenshot('inventory-fresh-food-390.png')
})

test('inventory shows the discard action for spoiled food', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 })
    await page.goto(uiStoryUrl('entities-items-inventoryitemdetails--spoiled-food'))
    const details = page.locator('.inventory-actions')
    await expect(details.getByText('Испорченная еда')).toBeVisible()
    await expect(details.getByText(/сытост/u)).toHaveCount(0)
    await expect(details.getByRole('button', { name: 'Утилизировать' })).toBeEnabled()
    await readyUiStory(page)
    await expectUiFits(details, 390)
    await expect(details).toHaveScreenshot('inventory-spoiled-food-390.png')
})

for (const width of [1280, 390, 320]) {
    for (const { state, equipped } of [
        { state: 'user-inventory', equipped: 0 },
        { state: 'equipment', equipped: 1 },
    ]) {
        test(`production inventory ${state} at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 })
            await page.goto(
                `/iframe.html?id=pages-gameplay-inventoryoverlay--${state}&viewMode=story`
            )
            const dialog = page.getByRole('dialog', {
                name: 'Инвентарь и снаряжение',
                exact: true,
            })
            await expect(dialog).toBeVisible()
            const body = dialog.locator('[data-equipment-slot="body"]')
            await expect(body).toBeVisible()
            await expect(body.getByRole('img', { name: 'Стёганка' })).toHaveCount(equipped)
            await expect(dialog.locator('.equipment-slot')).toHaveCount(6)
            await expect(body.getByRole('meter')).toHaveCount(equipped)
            const slots = dialog.locator('.inventory-slot')
            await expect(slots).toHaveCount(50)
            await slots.first().focus()
            await expect(slots.first()).toBeFocused()
            const bounds = await dialog.boundingBox()
            expect(bounds!.x).toBeGreaterThanOrEqual(0)
            expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
            expect(
                await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)
            ).toBe(true)
            await page.evaluate(async () => {
                await document.fonts.ready
                await Promise.all(Array.from(document.images, (image) => image.decode()))
            })
            await expect(dialog).toHaveScreenshot(`inventory-${state}-${width}.png`)
            await body.click()
            await expect(
                dialog.locator('.equipment-actions').filter({ hasText: /\+2.*брони/u })
            ).toHaveCount(equipped)
            await expect(dialog.locator('.equipment-actions button:focus')).toHaveCount(equipped)
        })
    }

    test(`two-handed bow and arrow choice at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(uiStoryUrl('pages-gameplay-inventoryoverlay--archery'))
        const dialog = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
        const blocked = dialog.locator('[data-equipment-slot="offhand"]')
        await expect(blocked).toHaveAccessibleDescription(/Обе руки заняты.*Длинный лук/u)
        await expect(dialog.locator('[data-equipment-slot="ammo"]')).toContainText('32')
        await readyUiStory(page)
        await expectUiFits(dialog.locator('.inventory-overlay__equipment'), width)
        await expect(dialog).toHaveScreenshot(`inventory-archery-${width}.png`)
        await dialog.locator('[data-item-instance-id="iron"]').click()
        await expect(
            dialog.getByRole('button', { name: 'Использовать', exact: true })
        ).toBeFocused()
        await dialog.locator('[data-item-instance-id="amulet"]').click()
        await expect(
            dialog.getByRole('button', { name: 'В основную руку', exact: true })
        ).toBeFocused()
        await page.keyboard.press('ArrowDown')
        await expect(
            dialog.getByRole('button', { name: 'Во вторую руку', exact: true })
        ).toBeFocused()
        await expectUiFits(dialog.locator('.inventory-actions'), width)
    })
}

for (const width of [1280, 390]) {
    const labels = {
        'unidentified-herbs': Array<string>(5).fill('Какая-то трава'),
        'identified-herbs': [
            'Лечебные травы × 2',
            'Ядовитая трава',
            'Простая трава',
            'Магическая трава',
        ],
    }

    for (const [state, names] of Object.entries(labels)) {
        test(`inventory shows ${state} at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 })
            await page.goto(
                `/iframe.html?id=pages-gameplay-inventoryoverlay--${state}&viewMode=story`
            )
            const dialog = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
            const occupied = dialog.locator('.inventory-slot[data-filled="true"]')
            await expect(occupied).toHaveCount(names.length)
            for (const [index, name] of names.entries()) {
                await expect(occupied.nth(index)).toHaveAccessibleName(name)
            }
            await page.evaluate(async () => {
                await document.fonts.ready
                await Promise.all(Array.from(document.images, (image) => image.decode()))
            })
            await expect(dialog).toHaveScreenshot(`inventory-${state}-${width}.png`)
        })
    }
}

for (const width of [1280, 390]) {
    for (const { surface, story, item, screenshot } of [
        {
            surface: 'inventory',
            story: 'pages-gameplay-inventoryoverlay--changing-equipment',
            item: 'Простой меч',
            screenshot: '.inventory-overlay',
        },
        {
            surface: 'hud',
            story: 'game-actionchannelstatus--equipment-swap',
            item: 'Кольчуга',
            screenshot: '.equipment-change-progress',
        },
    ]) {
        test(`equipment change progress in the ${surface} at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 })
            await page.goto(`/iframe.html?id=${story}&viewMode=story`)
            const panel = page.locator('.equipment-change-progress')
            const progress = panel.getByRole('progressbar', { name: `Смена снаряжения · ${item}` })
            await expect(progress).toBeVisible()
            await expect(progress).toHaveAttribute('aria-valuenow', '60')
            await expect(panel.getByRole('button', { name: 'Отменить переодевание' })).toBeVisible()
            await page.evaluate(async () => {
                await document.fonts.ready
                await Promise.all(Array.from(document.images, (image) => image.decode()))
            })
            await expect(page.locator(screenshot)).toHaveScreenshot(
                `equipment-progress-${surface}-${width}.png`
            )
        })
    }
}
