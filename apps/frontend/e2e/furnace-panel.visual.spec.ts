import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

for (const [story, expected] of [
    ['default', 'Начать плавку'],
    ['missing-fuel', 'Не хватает материалов для плавки. Древесина × 3.'],
    ['ready', 'Забрать железо'],
] as const) {
    test(`shows the ${story} furnace on a narrow screen`, async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 700 })
        await page.goto(uiStoryUrl(`pages-gameplay-furnacepanel--${story}`))
        const panel = page.getByRole('dialog', { name: 'Печь' })
        await expect(panel.getByText(expected, { exact: true })).toBeVisible()
        await readyUiStory(page)
        await expectUiFits(panel, 390)
        await expect(panel).toHaveScreenshot(`furnace-${story}-390.png`)
    })
}
