import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory } from './ui-story-ready'

const storyId = 'game-player-hud'
const layouts = [
    { width: 1280, targetLeft: true, targetBelow: false, effectsLeft: true, effectsBelow: false },
    { width: 800, targetLeft: true, targetBelow: false, effectsLeft: false, effectsBelow: true },
    { width: 320, targetLeft: false, targetBelow: true, effectsLeft: false, effectsBelow: true },
]

for (const { width, ...expectedLayout } of layouts) {
    test(`selected target uses the player frame and fits the HUD at ${width}px`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(`/iframe.html?id=${storyId}--target-selected&viewMode=story`)
        const hud = page.locator('.game-player-status')
        const vitals = hud.locator('.game-player-status__vitals')
        const target = hud.getByRole('region', { name: 'Выбранная цель' })
        const effects = hud.locator('.player-effects-strip')
        const party = page.locator('.gameplay-party-panel')
        await expect(target.getByRole('heading', { name: 'Скелет' })).toBeVisible()
        await expect(target.getByRole('img', { name: 'Выбрано вручную' })).toBeVisible()
        await expect(target.locator('[data-fantasy-border="border-017"]')).toBeVisible()
        const hp = target.getByRole('progressbar', { name: 'Здоровье' })
        await expect(hp).toHaveAttribute('aria-valuenow', '68')
        await expect(hp).not.toHaveAttribute('aria-valuetext', /.*/)
        await expect(hp.locator('.bar-track')).toHaveCSS('height', '13px')
        await expect(target.getByRole('progressbar')).toHaveCount(1)

        await readyUiStory(page)
        const playerBounds = (await vitals.boundingBox())!
        const targetBounds = (await target.boundingBox())!
        const effectsBounds = (await effects.boundingBox())!
        const partyBounds = (await party.boundingBox())!
        expect(partyBounds.x + partyBounds.width).toBeLessThan((await hud.boundingBox())!.x)
        expect({
            targetLeft:
                targetBounds.x + targetBounds.width < playerBounds.x &&
                Math.abs(targetBounds.y - playerBounds.y) < 1,
            targetBelow:
                targetBounds.y > playerBounds.y + playerBounds.height &&
                Math.abs(targetBounds.x - playerBounds.x) < 1,
            effectsLeft: effectsBounds.x + effectsBounds.width < targetBounds.x,
            effectsBelow:
                effectsBounds.y >
                Math.max(
                    playerBounds.y + playerBounds.height,
                    targetBounds.y + targetBounds.height
                ),
        }).toEqual(expectedLayout)
        await expectUiFits(hud, width)
        await expect
            .poll(() =>
                hud.evaluate((node) => {
                    const host = node.closest<HTMLElement>('.game-screen')!
                    const published = Number.parseFloat(
                        host.style.getPropertyValue('--ratata-player-status-bottom')
                    )
                    const bottom = Math.max(
                        ...Array.from(
                            node.children,
                            (child) => child.getBoundingClientRect().bottom
                        )
                    )
                    return Math.abs(published - (bottom - host.getBoundingClientRect().top + 8))
                })
            )
            .toBeLessThan(0.1)
        await expect(hud).toHaveScreenshot(`player-status-target-selected-${width}.png`)
    })
}

for (const width of [320, 1280]) {
    test(`fallen target shows the rescue timer and refusal at ${width}px`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(`/iframe.html?id=${storyId}--fallen-target&viewMode=story`)
        const target = page.getByRole('region', { name: 'Выбранная цель' })
        await expect(target.getByRole('heading', { name: 'Ветеран Бран' })).toBeVisible()
        await expect(target.getByText('На спасение 34 с')).toBeVisible()
        await expect(target.getByText('Недостаточно маны для молитвы')).toBeVisible()
        await expect(target.getByRole('progressbar')).toHaveCount(0)
        await readyUiStory(page)
        await expectUiFits(target, width)
        await target.screenshot({ path: info.outputPath(`rescue-${width}.png`) })
    })
}

test('selected target clips a long name and renders authorized HP numbers', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await page.goto(`/iframe.html?id=${storyId}--target-exact-health&viewMode=story`)
    const target = page.getByRole('region', { name: 'Выбранная цель' })
    const heading = target.getByRole('heading', { name: 'МихаилСорокаНовгородский' })
    await expect(heading).toHaveAttribute('title', 'МихаилСорокаНовгородский')
    await expect(heading).toHaveCSS('text-overflow', 'ellipsis')
    await expect(target.getByRole('progressbar', { name: 'Здоровье' })).toHaveAttribute(
        'aria-valuetext',
        '18/30'
    )
})
