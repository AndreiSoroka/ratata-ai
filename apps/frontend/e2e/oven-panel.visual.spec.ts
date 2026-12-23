import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

for (const [story, expected] of [
    ['default', 'ещё не открыт'],
    ['missing-ingredients', 'Не хватает материалов для выпечки.'],
    ['ready', 'Готово: Хлеб × 2'],
    ['reserved', 'Повар может забрать выпечку первым ещё 30 с'],
    ['burnt', 'Партия сгорела'],
] as const) {
    test(`shows the ${story} oven on a narrow screen`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 700 })
        await page.goto(uiStoryUrl(`pages-gameplay-ovenpanel--${story}`))
        const panel = page.getByRole('dialog', { name: 'Пекарская печь' })
        await expect(panel.getByText(expected).first()).toBeVisible()
        await readyUiStory(page)
        await expectUiFits(panel, 390)
        await expect(panel).toHaveScreenshot(`oven-${story}-390.png`)
    })
}
