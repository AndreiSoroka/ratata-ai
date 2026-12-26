import { expect, type Locator, test } from '@playwright/test'

const storyId = 'shared-external-kenneyinputprompt'

async function waitForAtlas(icon: Locator): Promise<void> {
    await expect(icon).toHaveCSS('image-rendering', 'pixelated')
    await icon.evaluate(async (element) => {
        const source = getComputedStyle(element).backgroundImage.match(/^url\("(.+)"\)$/)?.[1]
        if (!source) throw new Error('Input prompt atlas is missing')
        const image = new Image()
        image.src = source
        await image.decode()
    })
}

for (const width of [1280, 320]) {
    for (const [story, testId, count] of [
        ['keyboard', 'keyboards', 230],
        ['atlas', 'input-atlas', 816],
    ] as const) {
        test(`Kenney ${story} fits at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 })
            await page.goto(`/iframe.html?id=${storyId}--${story}&viewMode=story`)
            const stage = page.getByTestId(testId)
            const icons = stage.locator('[data-input-icon]')
            await expect(icons).toHaveCount(count)
            await waitForAtlas(icons.first())
            await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(133, 93, 48)')
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth)
            ).toBeLessThanOrEqual(width)
            await expect(stage).toHaveScreenshot(`kenney-${story}-${width}.png`)
        })
    }
}

test('Kenney Default Controls select a named key, a dark wide key and a raw tile', async ({
    page,
}) => {
    await page.goto(`/?path=/story/${storyId}--default`)
    const preview = page.frameLocator('#storybook-preview-iframe')
    const icon = preview.locator('#storybook-root > div > [data-input-icon]')
    await waitForAtlas(icon)
    await expect(icon).toHaveAccessibleName('F')
    await expect(icon).toHaveCSS('background-position', '-672px -96px')
    await expect(icon).toHaveScreenshot('kenney-default.png')
    await page.getByRole('tab', { name: /^Controls/ }).click()
    const selector = page.locator('#control-icon')
    await selector.selectOption('Enter')
    await page.locator('#control-variant').selectOption('dark')
    await expect(icon).toHaveAccessibleName('Enter')
    await expect(icon).toHaveCSS('width', '64px')
    await expect(icon).toHaveCSS('height', '64px')
    await expect(icon).toHaveCSS('background-position', '-1024px -320px')
    await selector.selectOption('tile-815')
    await expect(icon).toHaveAttribute('aria-hidden', 'true')
    await expect(icon).toHaveCSS('background-position', '-1056px -736px')
})
