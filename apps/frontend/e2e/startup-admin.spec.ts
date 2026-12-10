import { DEFAULT_WORLD_EMPTY_MODE, type GameReadiness } from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

test('keeps the join button disabled until the AI availability check passes', async ({ page }) => {
    let state: GameReadiness['state'] | 'offline' = 'checking'
    await page.route('**/ready', (route) =>
        state === 'offline'
            ? route.abort('connectionfailed')
            : route.fulfill({
                  status: 503,
                  json: { state },
                  headers: { 'access-control-allow-origin': '*' },
              })
    )
    await page.goto('/')
    const join = page.getByRole('button', { name: 'Войти', exact: true })
    await expect(page.getByText('Проверяем доступность ИИ…')).toBeVisible()
    await expect(join).toBeDisabled()

    state = 'ai_unavailable'
    await expect(page.getByText('ИИ недоступен. Повторяем проверку.')).toBeVisible()
    await expect(join).toBeDisabled()

    state = 'offline'
    await expect(page.getByText('Не удалось связаться с игровым сервером.')).toBeVisible()
    await expect(join).toBeDisabled()

    await page.unroute('**/ready')
    await expect(join).toBeEnabled()
})

const viewports = [
    { name: 'desktop', width: 1280, height: 800, selectionKey: 'ArrowDown', nextMode: 'always' },
    {
        name: 'mobile',
        width: 390,
        height: 844,
        selectionKey: 'ArrowUp',
        nextMode: 'paused_when_empty',
    },
]

for (const { name, width, height, selectionKey, nextMode } of viewports) {
    test(`opens advanced settings and saves the world mode (${name})`, async ({ page }, info) => {
        const settingsUrl = String(info.config.metadata['settingsUrl'])

        await page.setViewportSize({ width, height })
        await page.goto('/')
        const link = page.getByRole('link', { name: 'Дополнительные настройки', exact: true })
        await expect(link).toHaveAttribute('href', settingsUrl)
        await expect(page.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0)
        await expect(page.locator('dialog[aria-label="Настройки мира"]')).toHaveCount(0)
        await link.press('Enter')
        await expect(page).toHaveURL(settingsUrl)
        await expect(
            page.getByRole('heading', { name: 'Дополнительные настройки', level: 1 })
        ).toBeVisible()

        const settings = page.getByRole('region', { name: 'Настройки мира' })
        const modes = settings.getByRole('group', { name: 'Когда в мире нет игроков' })
        const selected = modes.getByRole('radio', { checked: true })
        const save = settings.getByRole('button', { name: 'Сохранить', exact: true })
        const modeUrl = new URL('/api/world-mode', String(info.config.metadata['settingsApi'])).href
        const initial = await page.request.get(modeUrl)
        await expect(initial).toBeOK()
        expect(await initial.json()).toEqual({ mode: DEFAULT_WORLD_EMPTY_MODE })

        try {
            await expect(
                modes.getByRole('radio', { name: 'ИИ ждёт игрока', exact: true })
            ).toBeVisible()
            await expect(
                modes.getByRole('radio', { name: 'Мир живёт без игроков', exact: true })
            ).toBeVisible()
            await expect(
                modes.getByRole('radio', { name: 'Мир на паузе без игроков', exact: true })
            ).toBeVisible()
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth)
            ).toBeLessThanOrEqual(width)
            await expect(selected).toHaveValue(DEFAULT_WORLD_EMPTY_MODE)
            await expect(save).toBeDisabled()
            await settings.screenshot({ path: info.outputPath(`world-mode-${name}.png`) })

            await selected.press(selectionKey)
            await expect(save).toBeEnabled()
            await expect(selected).toHaveValue(nextMode)
            await save.press('Enter')
            await expect(settings.getByRole('status')).toHaveText('Сохранено')

            await page.reload()
            await expect(selected).toHaveValue(nextMode)
            await expect(save).toBeDisabled()
        } finally {
            const restored = await page.request.put(modeUrl, {
                data: { mode: DEFAULT_WORLD_EMPTY_MODE },
            })
            await expect(restored).toBeOK()
        }
    })
}
