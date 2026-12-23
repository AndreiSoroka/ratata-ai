import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

test('shows unavailable craft materials on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 })
    await page.goto(uiStoryUrl('pages-gameplay-charactercrafting--missing-materials'))
    const panel = page.getByRole('region', { name: /ремесло/iu })
    await expect(panel.getByText('Не хватает материалов для ремесла. Волокно × 1.')).toBeVisible()
    await readyUiStory(page)
    await expectUiFits(panel, 390)
    await expect(panel).toHaveScreenshot('crafting-missing-materials-390.png')
})

for (const [story, reason] of [
    ['default', 'В очереди'],
    ['missing-supplies', 'На городском складе не хватает бумаги (1 лист) и чернил (2 ед.).'],
] as const) {
    test(`shows the ${story} archive order on a narrow screen`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 800 })
        await page.goto(uiStoryUrl(`pages-gameplay-nestorcartography--${story}`))
        const panel = page.getByRole('dialog', { name: 'Картография у Нестора' })
        await expect(panel.getByText(reason, { exact: true })).toBeVisible()
        await readyUiStory(page)
        await expectUiFits(panel, 390)
        await expect(panel).toHaveScreenshot(`nestor-${story}-390.png`)
    })
}
