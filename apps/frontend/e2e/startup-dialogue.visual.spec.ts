import { expect, test } from '@playwright/test'

for (const width of [390, 1280]) {
    test(`shows a keyboard-accessible advanced settings link at ${width}px`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(
            '/iframe.html?id=pages-start-game-startgamesettings--default&viewMode=story'
        )
        const link = page.getByRole('link', { name: 'Дополнительные настройки', exact: true })
        await expect(link).toBeVisible()
        await expect(link).toHaveAttribute('href', 'http://127.0.0.1:4174/')
        await page.keyboard.press('Tab')
        await expect(link).toBeFocused()
        await page.screenshot({ path: info.outputPath(`advanced-settings-link-${width}.png`) })
    })
}

test('shows a browser-ready error, mumble and merchant service stories', async ({ page }, info) => {
    await page.goto(
        '/iframe.html?id=pages-start-game-startgamereadiness--ai-unavailable&viewMode=story'
    )
    await expect(page.getByRole('status')).toHaveText('ИИ недоступен. Повторяем проверку.')
    await page.screenshot({ path: info.outputPath('ai-unavailable.png') })

    await page.goto('/iframe.html?id=game-speechbubbles--mumble&viewMode=story')
    await page.getByRole('button', { name: 'Воспроизвести мычание' }).click()
    const bubble = page.getByRole('article').filter({ hasText: 'М-м-м-м-м…' })
    await expect(bubble).toBeInViewport({ ratio: 1 })
    expect((await bubble.boundingBox())!.width).toBeLessThan(200)
    await page.screenshot({ path: info.outputPath('scripted-mumble.png') })

    await page.goto('/iframe.html?id=pages-gameplay-adventuredialogue--service&viewMode=story')
    await expect(page.getByRole('heading', { name: 'Товары' })).toBeVisible()
    const foodOffer = page.getByRole('button', { name: /^Еда/ })
    await expect(foodOffer).toBeEnabled()
    await expect(foodOffer.locator('img')).toHaveJSProperty('naturalWidth', 16)
    await page.screenshot({ path: info.outputPath('merchant-service.png') })
})

for (const width of [320, 1280]) {
    test(`keeps a long speech bubble readable at ${width}px`, async ({ page }, info) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/iframe.html?id=game-gameplay-controls--long-speech&viewMode=story')
        const bubble = page.getByRole('article').filter({ hasText: 'Я стражница Рада.' })
        await expect(bubble).toBeInViewport({ ratio: 1 })
        expect((await bubble.boundingBox())!.width).toBeLessThanOrEqual(Math.min(width - 24, 360))
        await page.screenshot({ path: info.outputPath(`long-speech-${width}.png`) })
    })
}

test('explains graphics loss and shows a recovery action on a narrow screen', async ({
    page,
}, info) => {
    await page.goto(
        '/iframe.html?id=pages-gameplay-maploaderror--restoring-graphics&viewMode=story'
    )
    const recovery = page.getByRole('status')
    await expect(recovery).toContainText('Восстанавливаем изображение')
    await expect(recovery.getByRole('button')).toHaveCount(0)
    await recovery.screenshot({ path: info.outputPath('graphics-restoring.png') })

    await page.setViewportSize({ width: 320, height: 480 })
    await page.goto('/iframe.html?id=pages-gameplay-maploaderror--graphics-retry&viewMode=story')
    const failure = page.getByRole('alert').filter({ hasText: 'WebGL' })
    await expect(failure.getByRole('button', { name: 'Восстановить графику' })).toBeVisible()
    const bounds = await failure.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
    await failure.screenshot({ path: info.outputPath('graphics-retry-320.png') })
})

for (const width of [320, 1280]) {
    test(`keeps connection recovery readable and keyboard accessible at ${width}px`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width, height: 480 })
        const dialog = page.getByRole('dialog', { name: 'Связь потеряна' })
        const cancel = 'К экрану входа'
        const retry = 'Переподключиться'
        const actions = dialog.locator('button:enabled')
        for (const [story, message, enabled, total] of [
            ['default', 'Восстанавливаем соединение…', [cancel], 2],
            ['failed', 'Не удалось восстановить соединение', [retry, cancel], 2],
            ['busy', 'Персонаж уже подключён', [retry, cancel], 2],
            ['unavailable', 'Нет ключа', [cancel], 1],
            ['invalid', 'Сервер отклонил ключ', [cancel], 1],
            ['incompatible', 'Не удалось подтвердить', [cancel], 1],
        ] as const) {
            await page.goto(
                `/iframe.html?id=pages-gameplay-connectionrecovery--${story}&viewMode=story`
            )
            await expect(dialog.getByRole('status')).toContainText(message)
            await expect(dialog).toBeInViewport({ ratio: 1 })
            await expect(dialog.getByRole('button')).toHaveCount(total)
            await expect(actions).toHaveText([...enabled])
            await expect(actions.first()).toBeInViewport({ ratio: 1 })
            await expect(actions.last()).toBeInViewport({ ratio: 1 })
            await expect(actions.first()).toBeFocused()
            await page.keyboard.press('Tab')
            await expect(dialog.getByRole('button', { name: cancel })).toBeFocused()
            await page.keyboard.press('Escape')
            await expect(actions.first()).toBeFocused()
            await page.screenshot({ path: info.outputPath(`recovery-${story}-${width}.png`) })
        }
    })
}
