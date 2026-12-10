import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

for (const [story, width] of [
    ['ploteditor--default', 1280],
    ['ploteditor--yard', 390],
    ['ploteditor--chapel', 1280],
    ['ploteditor--waiting-for-level', 390],
    ['plotsite--default', 390],
    ['plotsite--working', 1280],
] as const) {
    test(`renders ${story} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 860 })
        await page.goto(uiStoryUrl(`pages-gameplay-${story}`))
        const dialog = page.getByRole('dialog')
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('canvas')).toHaveAttribute('data-art', 'ready')
        await readyUiStory(page)
        await expectUiFits(dialog, width)
        await expect(dialog).toHaveScreenshot(`${story}-${width}.png`)
    })
}
