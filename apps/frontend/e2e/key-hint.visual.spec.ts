import { expect, test } from '@playwright/test'

import { readyUiStory, uiStoryUrl } from './ui-story-ready'

test('wrapped planting shortcuts stay within the bottom edge of the game', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 280 })
    await page.goto(uiStoryUrl('pages-gameplay-plantinghint--bottom-edge'))
    const hint = page.locator('.planting-hint')
    await expect(hint).toBeVisible()
    await readyUiStory(page)
    await expect(hint.getByRole('button', { name: 'Посадить · F / Enter' })).toBeVisible()
    const box = (await hint.boundingBox())!
    expect(box.x + box.width).toBeCloseTo(312, 0)
    expect(box.y + box.height).toBeCloseTo(272, 0)
})

for (const [story, selector, keys] of [
    ['shared-common-uikeyhint--default', '.ui-key-hint', 'ArrowUp ArrowDown W S F Enter Esc'],
    ['shared-common-uikeyhint--shortcuts', '.ui-key-hint', 'W A S D Shift Tab E Shift 1 4'],
    ['pages-gameplay-gameplayoverlay--controls', '.target-help', 'Q Tab E Shift Tab E F'],
    ['pages-gameplay-gameplayoverlay--default', '.nearby-prompt', 'F'],
    [
        'pages-gameplay-plantinghint--default',
        '.planting-hint',
        'F Enter Esc ArrowLeft ArrowUp ArrowDown ArrowRight',
    ],
    ['pages-gameplay-plantinghint--approaching', '.planting-hint', 'W A S D Esc Esc'],
    ['pages-gameplay-markerpanel--default', '.automation-muted', 'N'],
    ['entities-player-effects-theftalert--default', '.theft-alert', 'F'],
    ['entities-dialogues-dialoguepanel--sign-with-keys', '.dialogue-panel__text', 'Tab F'],
    ['entities-chats-privatechatview--default', '.private-conversation__form', 'Enter'],
    [
        'entities-constellations-constellationgraph--default',
        '.constellation-map__help',
        '+ - ArrowLeft ArrowUp ArrowDown ArrowRight',
    ],
] as const) {
    test(`keyboard hints fit at 320px in ${story}`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 844 })
        await page.goto(uiStoryUrl(story))
        const hint = page.locator(selector).first()
        await expect(hint).toBeVisible()
        await readyUiStory(page)
        const icons = hint.locator('[data-input-icon]')
        expect(
            await icons.evaluateAll((nodes) =>
                nodes.map((node) => node.getAttribute('data-input-icon'))
            )
        ).toEqual(keys.split(' '))
        const bounds = await hint.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
        expect(await hint.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
            true
        )
        await expect(hint).toHaveScreenshot(`${story}-320.png`)
    })
}
