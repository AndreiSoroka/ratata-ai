import { DEFAULT_WORLD_EMPTY_MODE, type GameReadiness } from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

test.use({ locale: 'ru-RU', storageState: { cookies: [], origins: [] } })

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
    const join = page.getByRole('button', { name: 'Enter game', exact: true })
    await expect(page.getByText('Checking AI availability…')).toBeVisible()
    await expect(join).toBeDisabled()

    state = 'ai_unavailable'
    await expect(page.getByText('AI is unavailable. Retrying.')).toBeVisible()
    await expect(join).toBeDisabled()

    state = 'offline'
    await expect(page.getByText('Could not reach the game server.')).toBeVisible()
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
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
        const link = page.getByRole('link', { name: 'Advanced settings', exact: true })
        await expect(link).toHaveAttribute('href', settingsUrl)
        await expect(page.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0)
        await expect(page.getByRole('dialog', { name: 'World settings' })).toHaveCount(0)
        await link.press('Enter')
        await expect(page).toHaveURL(settingsUrl)
        await expect(
            page.getByRole('heading', { name: 'Advanced settings', level: 1 })
        ).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
        await expect(page).toHaveTitle(/Advanced settings/)

        const settings = page.getByRole('region', { name: 'World settings' })
        const modes = settings.getByRole('group', { name: 'When the world is empty' })
        const selected = modes.getByRole('radio', { checked: true })
        const save = settings.getByRole('button', { name: 'Save', exact: true })
        const modeUrl = new URL('/api/world-mode', String(info.config.metadata['settingsApi'])).href
        const initial = await page.request.get(modeUrl)
        await expect(initial).toBeOK()
        expect(await initial.json()).toEqual({ mode: DEFAULT_WORLD_EMPTY_MODE })

        try {
            await expect(modes.getByRole('radio')).toHaveCount(3)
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
            await expect(settings.getByRole('status')).toHaveText('Saved')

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

test('keeps separate locale preferences and translates an error without clearing the draft', async ({
    page,
}, info) => {
    const settingsUrl = String(info.config.metadata['settingsUrl'])
    const modeUrl = new URL('/api/world-mode', String(info.config.metadata['settingsApi'])).href

    await page.goto('/')
    await page.getByLabel('Interface language', { exact: true }).selectOption('ru')
    await page.getByRole('link', { name: 'Дополнительные настройки', exact: true }).click()
    await expect(page).toHaveURL(settingsUrl)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    const settings = page.getByRole('region', { name: 'World settings' })
    const picked = settings.locator('input[value="always"]')
    await picked.check()
    await page.route(modeUrl, async (route) => {
        if (route.request().method() !== 'PUT') {
            await route.continue()
            return
        }
        await route.fulfill({
            status: 400,
            headers: { 'access-control-allow-origin': new URL(settingsUrl).origin },
            json: { code: 'invalid_world_mode', error: 'Legacy server detail' },
        })
    })
    await settings.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(settings.getByRole('status')).toHaveText('Choose a valid world mode.')

    await page.getByLabel('Interface language', { exact: true }).selectOption('ru')
    const russianSettings = page.getByRole('region', { name: 'Настройки мира' })
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
    await expect(page).toHaveTitle(/Дополнительные настройки/)
    await expect(page).toHaveURL(settingsUrl)
    await expect(russianSettings.locator('input[value="always"]')).toBeChecked()
    await expect(russianSettings.getByRole('status')).toHaveText('Выберите допустимый режим мира.')
    await expect(
        russianSettings.getByRole('button', { name: 'Сохранить', exact: true })
    ).toBeEnabled()
    await page.unroute(modeUrl)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')

    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
    await page.getByLabel('Язык интерфейса', { exact: true }).selectOption('en')
    await page.getByRole('link', { name: 'Advanced settings', exact: true }).click()
    await expect(page).toHaveURL(settingsUrl)
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
})
