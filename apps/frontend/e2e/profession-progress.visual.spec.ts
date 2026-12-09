import { expect, test } from '@playwright/test'

import { uiStoryUrl } from './ui-story-ready'

test('shows progress directly below each profession icon', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 })
    await page.goto(uiStoryUrl('game-professionprogress--default'))
    const canvas = page.locator('canvas[data-gallery-ready=true]')
    await expect(canvas).toBeVisible()
    await expect(canvas).toHaveScreenshot('profession-progress.png')
})
