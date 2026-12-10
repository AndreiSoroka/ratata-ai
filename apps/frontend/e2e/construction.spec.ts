import { expect, test } from '@playwright/test'

import { selectBuildStar } from './atlas-build-workflow'

for (const width of [1280, 390]) {
    test(`edits a blueprint and rejects a city claim through normal commands at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 840 })
        await page.goto('/?test=1')
        await page.waitForFunction(() => Boolean(window.__ratataTest))
        await page.evaluate((id) => window.__ratataTest!.join(id, 'vanguard'), `builder-${width}`)
        await expect(page.locator('canvas[data-game-canvas]')).toBeVisible()
        await page.keyboard.press('KeyP')
        await page.getByRole('tab', { name: 'Ремесло' }).click()
        await page.getByRole('button', { name: 'Чертежи', exact: true }).click()
        const editor = page.getByRole('dialog', { name: 'Чертежи' })
        await expect(editor.locator('canvas')).toHaveAttribute('data-art', 'ready')
        await expect(editor.getByRole('textbox', { name: 'Название проекта' })).toHaveValue('Изба')
        await editor.getByRole('textbox', { name: 'Название проекта' }).fill('Летний дом')
        const cell = editor.getByRole('button', { name: /Клетка 4, 4/u })
        await cell.focus()
        await page.keyboard.press('KeyF')
        await expect(cell).toHaveAccessibleName(/Сундук/u)
        await editor.getByRole('button', { name: 'Сохранить', exact: true }).click()
        await expect(editor.getByRole('status')).toContainText('сохранён')
        await editor.getByRole('button', { name: 'Выбрать место' }).click()
        const placement = page.getByRole('dialog', { name: 'Выбрать место' })
        await expect(placement.getByRole('status')).toContainText('Здесь нельзя строить')
        await page.keyboard.press('Escape')
        await expect(editor.getByRole('textbox', { name: 'Название проекта' })).toHaveValue(
            'Летний дом'
        )
        await page.keyboard.press('Escape')
        await expect(editor).toHaveCount(0)
        await expect
            .poll(() =>
                page.evaluate(() => window.__ratataTest!.getState().snapshot?.plots?.length ?? 0)
            )
            .toBe(0)
    })
}

test('Artisan shows independent planning and building milestones', async ({ page }) => {
    await page.goto('/?debug=constellations&class=vanguard&seed=construction')
    await expect(page.getByTestId('constellation-debug')).toBeVisible({ timeout: 20_000 })
    const card = page.getByTestId('selected-star-card')
    const conditions = page.getByTestId('debug-unlock-conditions')
    await selectBuildStar(page, 'artisan.planner.5')
    await expect(card.getByRole('heading')).toHaveText('Планировщик 5')
    await expect(card).toContainText('До 300 клеток')
    await expect(conditions).toContainText('по вашим чертежам должно достичь 15')
    await selectBuildStar(page, 'artisan.builder.4')
    await expect(card.getByRole('heading')).toHaveText('Строитель 4')
    await expect(card).toContainText('затраты сил −50%')
    await expect(conditions).toContainText('Число построенных деталей должно достичь 60')
})
