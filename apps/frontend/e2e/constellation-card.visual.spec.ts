import { expect, test } from '@playwright/test'

for (const width of [320, 390, 1280]) {
    test(`spell card spacing and classification at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(
            '/iframe.html?id=entities-constellations-constellationstarcard--default&viewMode=story'
        )
        const card = page.getByLabel('Выбранная звезда')
        await expect(card).toContainText('Активное заклинание')
        const spacing = await card.evaluate((element) => {
            const blocks = [...element.children]
                .filter((child) => child.getAttribute('aria-hidden') !== 'true')
                .map((child) => child.getBoundingClientRect())
            const bullets = [...element.querySelectorAll('li')].map((child) =>
                child.getBoundingClientRect()
            )
            return {
                blocks: blocks.slice(1).map((block, index) => block.y - blocks[index]!.bottom),
                bullets: bullets.slice(1).map((block, index) => block.y - bullets[index]!.bottom),
                padding: getComputedStyle(element.querySelector('ul')!).paddingLeft,
            }
        })
        expect(spacing.blocks).toEqual([12, 12, 12])
        expect(spacing.bullets.length).toBeGreaterThan(0)
        expect(spacing.bullets.every((gap) => gap === 4)).toBe(true)
        expect(spacing.padding).toBe('18px')
        await page.screenshot({ path: info.outputPath(`spell-card-${width}.png`) })
        await page.goto(
            '/iframe.html?id=entities-constellations-constellationstarcard--physical-passive&viewMode=story'
        )
        await expect(card).toContainText('Пассивный навык')
        await expect(card).not.toContainText('Пассивная способность')
        await page.goto(
            '/iframe.html?id=entities-constellations-constellationstarcard--resurrection&viewMode=story'
        )
        await expect(card).toContainText('Пассивный навык')
        await page.goto(
            '/iframe.html?id=entities-constellations-constellationstarcard--unknown&viewMode=story'
        )
        await expect(card).toHaveText('Неизвестно')
    })
}

test('stealth cards show both requirements before and after discovery', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const state of ['requirements', 'unlocked']) {
        await page.goto(
            `/iframe.html?id=entities-constellations-constellationstarcard--stealth-${state}&viewMode=story`
        )
        const card = page.getByLabel('Выбранная звезда')
        await expect(card).toContainText('Скрытность достигает уровня 6')
        await expect(card).toContainText('Стрела или Клинок — уровня 4')
        await expect(card.getByRole('heading')).toHaveText(
            state === 'requirements' ? 'Следующая звезда' : 'Удар из тени'
        )
        await card.screenshot({ path: info.outputPath(`stealth-${state}.png`) })
    }
})

test('the slime card shows progress toward the next herb rank', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(
        '/iframe.html?id=entities-constellations-constellationstarcard--slime-herb-progress&viewMode=story'
    )
    const card = page.getByLabel('Выбранная звезда')
    await expect(card).toContainText('Лечебные травы · съедено 2 из 4')
    await card.screenshot({ path: info.outputPath('slime-herb-progress.png') })
})
