import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory } from './ui-story-ready'

for (const width of [320, 1280]) {
    test(`player HUD shows segmented pools and numeric satiety at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/iframe.html?id=game-player-hud--segmented-resources&viewMode=story')
        const frame = page.locator('.game-player-status__vitals')
        for (const [name, percent, count] of [
            ['Здоровье', 60, 2],
            ['Мана', 50, 2],
            ['Энергия', 70, 4],
        ] as const) {
            const bar = frame.getByRole('progressbar', { name })
            await expect(bar).toHaveAttribute('aria-valuenow', String(percent))
            const segments = bar.locator('.game-bar__segment')
            await expect(segments).toHaveCount(count)
            await expect(segments.first()).toHaveCSS('border-radius', '3px')
        }
        await expect(frame.locator('.game-bar__label')).toHaveCount(1)
        const satiety = frame.getByRole('progressbar', { name: 'Сытость' })
        await expect(satiety).toHaveAttribute('aria-valuenow', '23')
        await expect(satiety).toHaveAttribute('aria-valuetext', '23/100')
        await expect(satiety).toHaveText('23/100')
        await expectUiFits(frame, width)
        await readyUiStory(page)
        await expect(frame).toHaveScreenshot(`player-status-satiety-${width}.png`)
    })
}
