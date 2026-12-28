import { expect, test } from '@playwright/test'

const controls = '/iframe.html?id=shared-external-kenney-mobile-controls-kenneymobile'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

test('the stick stays inside its pad at rest and at full diagonal travel', async ({ page }) => {
    for (const story of ['default', 'active']) {
        await page.goto(`${controls}stick--${story}&viewMode=story`)
        const pad = page.locator('.kenney-mobile-stick')
        await expect(pad).toHaveCSS('touch-action', 'none')
        const travel = await pad.evaluate((element) => {
            const base = element.getBoundingClientRect()
            const nub = element.querySelector('.kenney-mobile-stick__nub')!.getBoundingClientRect()
            const x = nub.x + nub.width / 2 - (base.x + base.width / 2)
            const y = nub.y + nub.height / 2 - (base.y + base.height / 2)
            return Math.hypot(x, y) / ((base.width - nub.width) / 2)
        })
        expect(travel).toBeCloseTo(story === 'active' ? 1 : 0)
        await expect(pad).toHaveScreenshot(`kenney-stick-${story}.png`)
    }
})

test('the five icons, pressed and disabled buttons fit the phone preview', async ({ page }) => {
    await page.goto(`${controls}button--variants&viewMode=story`)
    const variants = page.getByTestId('mobile-button-variants')
    await expect(variants.getByRole('button')).toHaveCount(7)
    await expect(variants.getByRole('button', { name: 'Нажата' })).toHaveAttribute(
        'data-active',
        'true'
    )
    await expect(variants.getByRole('button', { name: 'Недоступна' })).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await expect(variants).toHaveScreenshot('kenney-mobile-buttons.png')
})

test('custom content replaces the icon without changing the accessible name', async ({ page }) => {
    await page.goto(`${controls}button--default&viewMode=story&args=content:example`)
    const button = page.getByRole('button', { name: 'Атака' })
    await expect(button).toHaveCSS('touch-action', 'none')
    await expect(button.locator('[data-input-icon="F"]')).toBeVisible()
    await expect(button.locator('.kenney-mobile-button__icon')).toHaveCount(0)
    await expect(button).toHaveScreenshot('kenney-mobile-slot.png')
})
