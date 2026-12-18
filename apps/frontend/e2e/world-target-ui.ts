import { expect, type Locator, type Page } from '@playwright/test'

export function selectedWorldTarget(page: Page): Locator {
    return page.locator('.hotbar[data-selected-target-key]')
}

export async function clickVisibleCharacter(
    page: Page,
    id: string,
    clickCount: 1 | 2
): Promise<void> {
    await page.bringToFront()
    const point = await page.evaluate((targetId) => {
        const target = window.__ratataTest!.observe().targets.find(({ id }) => id === targetId)
        return target && window.__ratataGameDebug?.worldToPage(target.position)
    }, id)
    expect(point).toBeDefined()
    await page.mouse.click(point!.x, point!.y, { clickCount })
}

export async function selectWorldTarget(page: Page, key: string): Promise<void> {
    await page.waitForFunction(
        (key) => window.__ratataTest!.observe().targets.some((target) => target.key === key),
        key
    )
    await page.locator('canvas[data-game-canvas=true]').focus()
    const selected = selectedWorldTarget(page)
    const limit = await page.evaluate(() => window.__ratataTest!.observe().targets.length + 1)
    for (let attempt = 0; attempt < limit; attempt++) {
        if (
            (await selected.count()) &&
            (await selected.getAttribute('data-selected-target-key')) === key
        )
            break
        await page.keyboard.press('Tab')
    }
    await expect(selected).toHaveAttribute('data-selected-target-key', key)
}
