import { expect, type Locator, test } from '@playwright/test'

import { readyUiStory, uiStoryUrl } from './ui-story-ready'

async function checkFocus(frame: Locator): Promise<void> {
    await frame.page().keyboard.press('Tab')
    await expect(frame.getByRole('textbox')).toBeFocused()
    await expect(frame).toHaveCSS('outline-width', '2px')
    await expect(frame.locator('.ui-input')).toHaveCSS('outline-style', 'none')
}

for (const { variant, borders, check } of [
    { variant: 'default', borders: 1, check: undefined },
    { variant: 'with-input', borders: 1, check: checkFocus },
    { variant: 'unframed', borders: 0, check: undefined },
]) {
    test(`UiFieldFrame ${variant} in an isolated story`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 600 })
        await page.goto(uiStoryUrl(`shared-common-uifieldframe--${variant}`))
        const frame = page.locator('.ui-field-frame')
        await expect(frame).toBeVisible()
        await readyUiStory(page)
        await expect(frame.locator('[data-fantasy-border]')).toHaveCount(borders)
        await check?.(frame)
        await expect(page.locator('#storybook-root > div').first()).toHaveScreenshot(
            `ui-field-frame-${variant}.png`
        )
    })
}
