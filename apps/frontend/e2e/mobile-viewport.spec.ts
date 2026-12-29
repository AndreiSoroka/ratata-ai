import { expect, test } from '@playwright/test'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })

test('keeps the game canvas and WebGL buffer inside the mobile viewport', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/')
    await page.getByLabel('Имя героя').fill('Canvas Traveller')
    await page.getByRole('button', { name: 'Войти', exact: true }).tap()
    const canvas = page.locator('canvas[data-game-canvas="true"]')
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('html')).toHaveCSS('--ratata-viewport-height', '100dvh')

    async function expectCanvas(width: number, height: number) {
        await expect
            .poll(() =>
                canvas.evaluate((element: HTMLCanvasElement) => {
                    const rect = element.getBoundingClientRect()
                    return {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                        bufferWidth: element.width / window.devicePixelRatio,
                        bufferHeight: element.height / window.devicePixelRatio,
                        pageHeight: document.body.scrollHeight,
                    }
                })
            )
            .toEqual({
                left: 0,
                top: 0,
                width,
                height,
                bufferWidth: width,
                bufferHeight: height,
                pageHeight: height,
            })
    }

    await expectCanvas(390, 844)
    // Headless browsers have no address bar. Shrink the dynamic height while 100vh stays fixed.
    const bars = await page.addStyleTag({
        content: ':root { --ratata-viewport-height: calc(100dvh - 80px) }',
    })
    await expectCanvas(390, 764)
    await page.setViewportSize({ width: 844, height: 390 })
    await expectCanvas(844, 310)
    await bars.evaluate((style) => style.remove())
    await expectCanvas(844, 390)
})
