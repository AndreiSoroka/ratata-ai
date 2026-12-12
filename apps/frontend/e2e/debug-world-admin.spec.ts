import { expect, test } from '@playwright/test'

test('the proving ground exposes scripted NPC profiles without model calls', async ({ page }) => {
    const port = process.env.GAME_ADMIN_UI_PORT ?? '7502'
    const origin = 'http://127.0.0.1:' + port
    await page.addInitScript((adminOrigin) => {
        if (window.location.origin === adminOrigin)
            localStorage.setItem('ratata.admin.locale', 'ru')
    }, origin)
    await page.goto(origin + '/#/characters')
    await expect(page.getByRole('button', { name: 'Начать запись' })).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Настройки ИИ' })).toHaveCount(0)
    const list = page.getByRole('navigation', { name: 'Выбор NPC' })
    await list.getByRole('link').first().click()
    await expect(page.getByText('Без модели', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Промпт' }).click()
    await expect(page.getByText('Нет собственной модели и промпта.')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Записанные ходы' })).toHaveCount(0)
})
