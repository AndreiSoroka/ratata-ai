import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { selectedWorldTarget } from './world-target-ui'

interface CityMap {
    tilewidth: number
    layers: {
        name: string
        objects?: {
            type?: string
            x: number
            y: number
            width: number
            height: number
            properties?: { name: string; value: unknown }[]
        }[]
    }[]
}

for (const mobile of [false, true]) {
    test(`returns from chat reading and typing to movement (${mobile ? 'mobile' : 'desktop'})`, async ({
        browserName,
        page,
    }, info) => {
        test.setTimeout(90_000)
        await page.setViewportSize(
            mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
        )
        await joinOnPlaza(page, `chat-focus-${info.workerIndex}-${mobile}`)
        const canvas = page.locator('canvas[data-game-canvas]')
        const chat = page.locator('.game-chat')
        const toolbar = chat.getByRole('navigation', { name: 'Каналы чата' })
        const history = chat.getByRole('list', { name: 'Услышанные реплики' })
        const historyPanel = chat.getByRole('complementary', { name: 'История чата' })
        const draft = chat.getByRole('textbox', { name: 'Сообщение в чат' })
        const expand = chat.getByRole('button', { name: 'Развернуть историю чата' })
        const copyText = 'Копирование'
        const message = history.getByText(copyText, { exact: true })
        await expect(expand).toHaveAttribute('aria-expanded', 'false')
        await chat.locator('.chat-history__preview').click()
        await moveRight(page)
        await expect(history).toBeHidden()
        await expect(toolbar).toBeHidden()
        await expand.click()
        const nearby = toolbar.getByRole('button', { name: 'Рядом', exact: true })
        await nearby.click()
        await expect(nearby).toHaveAttribute('aria-pressed', 'true')
        await moveRight(page)
        await expectHistoryScrolling(page, history)
        await page.evaluate((text) => window.__ratataTest!.send({ type: 'chat', text }), copyText)
        await expectChatMessageCopy(page, canvas, message, copyText, browserName)
        await moveRight(page)
        await page.keyboard.press('KeyQ')
        await expect(selectedWorldTarget(page)).toHaveCount(1)
        await page.keyboard.press('KeyQ')
        await expect(selectedWorldTarget(page)).toHaveCount(0)

        const [readingFrame, readingToolbar, readingHistory] = await Promise.all([
            chat.boundingBox(),
            toolbar.boundingBox(),
            historyPanel.boundingBox(),
        ])
        await page.keyboard.press('Enter')
        await expect(draft).toBeFocused()
        expect(await chat.boundingBox()).toEqual(readingFrame)
        expect(await toolbar.boundingBox()).toEqual(readingToolbar)
        expect((await historyPanel.boundingBox())!.height).toBeLessThan(readingHistory!.height)
        await page.keyboard.insertText('Привет ')
        await page.keyboard.type('first drat')
        await page.keyboard.press('ArrowLeft')
        await expectTabKeepsDraft(page, draft, 'Привет first drat')
        await page.keyboard.insertText('f')
        await page.keyboard.press('ArrowRight')
        await expect(draft).toHaveValue('Привет first draft')
        await expectDraftClearOfHotbar(page, draft)
        const typingAt = await position(page)
        await page.keyboard.press('KeyW')
        await settled(page)
        expect(await position(page)).toEqual(typingAt)
        await expect(draft).toHaveValue('Привет first draftw')
        await page.keyboard.press('KeyQ')
        await page.keyboard.press('Digit1')
        await expect(selectedWorldTarget(page)).toHaveCount(0)
        await expect(draft).toHaveValue('Привет first draftwq1')
        await page.keyboard.down('Enter')
        await page.keyboard.down('Enter')
        await expect(draft).toHaveCount(0)
        await page.keyboard.up('Enter')
        await expect(canvas).toBeFocused()
        await moveRight(page)
        await expect(
            history.getByRole('listitem').filter({ hasText: /^Вы:\s*Привет first draftwq1$/ })
        ).toHaveCount(1)

        await page.keyboard.press('Enter')
        await page.keyboard.type('keep draft')
        const beforeClick = await position(page)
        const bounds = await canvas.boundingBox()
        await canvas.click({ position: { x: bounds!.width * 0.85, y: bounds!.height * 0.4 } })
        await expect(draft).toHaveCount(0)
        await expect(canvas).toBeFocused()
        await settled(page)
        expect(await position(page)).toEqual(beforeClick)
        await moveRight(page)
        await page.keyboard.press('Enter')
        await expect(draft).toBeFocused()
        await expect(draft).toHaveValue('keep draft')
        await expectTabKeepsDraft(page, draft, 'keep draft')
        await selectChatMessage(page, message, copyText)
        await expect(draft).toHaveCount(0)
        await expect(canvas).toBeFocused()
        await moveRight(page)
        await page.keyboard.press('Enter')
        await expect(draft).toBeFocused()
        await expect(draft).toHaveValue('keep draft')
        await page.keyboard.press('Escape')
        await expect(draft).toHaveCount(0)
        await expect(canvas).toBeFocused()
        await moveRight(page)
        await page.keyboard.press('Enter')
        await expect(draft).toHaveValue('')
        await page.keyboard.press('Escape')

        await expectCollapsedComposer(page, canvas, chat)

        await page.keyboard.press('KeyI')
        const inventory = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
        await expect(inventory).toBeVisible()
        const modalAt = await position(page)
        await page.keyboard.press('KeyD')
        await settled(page)
        expect(await position(page)).toEqual(modalAt)
        await page.keyboard.press('Escape')
        await expect(inventory).toHaveCount(0)
    })
}

async function expectChatMessageCopy(
    page: Page,
    canvas: Locator,
    message: Locator,
    text: string,
    browserName: string
): Promise<void> {
    if (browserName === 'chromium') {
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
        await page.evaluate(() => navigator.clipboard.writeText(''))
    }
    await selectChatMessage(page, message, text)
    await expect(canvas).toBeFocused()
    await page.keyboard.press('ControlOrMeta+c')
    if (browserName === 'chromium') {
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text)
    }
}

async function expectHistoryScrolling(page: Page, history: Locator): Promise<void> {
    await page.evaluate(() =>
        window.__ratataTest!.send({
            type: 'chat',
            text: Array.from({ length: 20 }, (_, index) => `Строка ${index}`).join('\n'),
        })
    )
    await expect
        .poll(() => history.evaluate((element) => element.scrollHeight > element.clientHeight))
        .toBe(true)
    await history.hover()
    const scrollTop = () => history.evaluate((element) => element.scrollTop)
    const scrollBefore = await scrollTop()
    const readingAt = await position(page)
    await page.mouse.wheel(0, -120)
    await expect.poll(scrollTop).toBeLessThan(scrollBefore)
    await page.mouse.wheel(0, 120)
    await expect.poll(scrollTop).toBe(scrollBefore)
    await settled(page)
    expect(await position(page)).toEqual(readingAt)
}

async function selectChatMessage(page: Page, message: Locator, text: string): Promise<void> {
    await message.scrollIntoViewIfNeeded()
    const box = (await message.boundingBox())!
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 1, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 1, y, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(text)
}

async function expectTabKeepsDraft(page: Page, draft: Locator, text: string): Promise<void> {
    for (const key of ['Tab', 'Shift+Tab']) {
        await draft.focus()
        await expect(draft).toBeFocused()
        await page.keyboard.press(key)
        await expect(draft).toBeFocused()
        await expect(draft).toHaveValue(text)
    }
}

async function joinOnPlaza(page: Page, name: string): Promise<void> {
    await page.goto('/?test=1')
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    const cityMap = page.waitForResponse((response) => {
        const path = new URL(response.url()).pathname
        return path.startsWith('/world/maps/') && path.endsWith(`/${CENTER_LOCATION_ID}.json`)
    })
    await page.evaluate((playerName) => window.__ratataTest!.join(playerName), name)
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().connected))
        .toBe(true)
    await stageOnPlaza(page, (await (await cityMap).json()) as CityMap)
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })
}

async function expectCollapsedComposer(page: Page, canvas: Locator, chat: Locator): Promise<void> {
    const toolbar = chat.getByRole('navigation', { name: 'Каналы чата' })
    const nearby = toolbar.getByRole('button', { name: 'Рядом', exact: true })
    const history = chat.getByRole('list', { name: 'Услышанные реплики' })
    const collapse = chat.getByRole('button', { name: 'Свернуть историю чата' })
    const expand = chat.getByRole('button', { name: 'Развернуть историю чата' })
    const preview = chat.locator('.chat-history__preview')
    const draft = chat.getByRole('textbox', { name: 'Сообщение в чат' })
    await nearby.click()
    await collapse.click()
    await expect(preview).toBeVisible()
    await expect(toolbar).toHaveCount(0)
    await expect(history).toBeHidden()
    const compactHeight = (await chat.boundingBox())!.height
    await expect(expand).toHaveAttribute('tabindex', '-1')
    await expand.focus()
    await expect(expand).toBeFocused()
    await page.keyboard.press('Space')
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expand.focus()
    await expect(expand).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(draft).toBeFocused()
    await expect(preview).toBeHidden()
    await expect(expand).toHaveAttribute('aria-expanded', 'false')
    await expect(chat.locator('.ui-field-frame [data-fantasy-border]')).toHaveCount(0)
    expect((await chat.boundingBox())!.height).toBe(compactHeight)
    const [draftBox, expandBox] = await Promise.all([draft.boundingBox(), expand.boundingBox()])
    expect(draftBox!.x + draftBox!.width).toBeLessThanOrEqual(expandBox!.x)
    expect(draftBox!.y).toBeLessThan(expandBox!.y + expandBox!.height)
    expect(expandBox!.y).toBeLessThan(draftBox!.y + draftBox!.height)
    const draftText = 'Черновик после переключения'
    await draft.fill(draftText)
    for (const toggle of [expand, collapse]) {
        await draft.press('Home')
        await expect(draft).toHaveJSProperty('selectionStart', 0)
        await toggle.click()
        await expect(draft).toBeFocused()
        await expect(draft).toHaveValue(draftText)
        await expect(draft).toHaveJSProperty('selectionStart', draftText.length)
        await expect(draft).toHaveJSProperty('selectionEnd', draftText.length)
    }
    await page.keyboard.press('Escape')
    await expect(draft).toHaveCount(0)
    await expect(preview).toBeVisible()
    await expect(canvas).toBeFocused()
    await expand.click()
    await expect(nearby).toHaveAttribute('aria-pressed', 'true')
    await expect(history).toContainText('Привет first draftwq1')
    await canvas.focus()
}

async function expectDraftClearOfHotbar(page: Page, draft: Locator): Promise<void> {
    await expect(draft).toBeInViewport({ ratio: 1 })
    await draft.click({ trial: true })
    const hotbar = page.getByRole('group', { name: 'Быстрые действия' })
    await expect(hotbar).toBeVisible()
    await expect
        .poll(async () => {
            const [field, bar] = await Promise.all([draft.boundingBox(), hotbar.boundingBox()])
            if (!field || !bar) return false
            return (
                field.x + field.width <= bar.x ||
                bar.x + bar.width <= field.x ||
                field.y + field.height <= bar.y ||
                bar.y + bar.height <= field.y
            )
        })
        .toBe(true)
}

async function stageOnPlaza(page: Page, map: CityMap): Promise<void> {
    const plaza = map.layers
        .find((layer) => layer.name === 'City anchors')
        ?.objects?.find(
            (object) =>
                object.type === 'city_area' &&
                object.properties?.some(
                    (property) => property.name === 'anchorId' && property.value === 'plaza'
                )
        )
    if (plaza === undefined) throw new Error('Generated city has no authored plaza')
    // Repeated rightward probes need open ground, independent of the grave spawn index.
    const arrived = await page.evaluate(
        (point) => window.__ratataTest!.navigate(point, { timeoutMs: 20_000, tolerance: 1 }),
        { x: plaza.x + map.tilewidth * 2, y: plaza.y + plaza.height * 0.6 }
    )
    expect(arrived.status, arrived.reason).toBe('arrived')
}

async function position(page: Page) {
    return page.evaluate(() => window.__ratataTest!.getState().player!.position)
}

async function settled(page: Page): Promise<void> {
    const tick = await page.evaluate(() => window.__ratataTest!.getState().snapshot!.tick)
    await expect
        .poll(() =>
            page.evaluate((before) => {
                const state = window.__ratataTest!.getState()
                return (
                    (state.snapshot?.tick ?? 0) > before + 2 &&
                    state.player?.velocity.x === 0 &&
                    state.player.velocity.y === 0 &&
                    state.player.path.length === 0
                )
            }, tick)
        )
        .toBe(true)
}

async function moveRight(page: Page): Promise<void> {
    const before = await position(page)
    await page.keyboard.down('KeyD')
    try {
        await expect.poll(async () => (await position(page)).x).toBeGreaterThan(before.x)
    } finally {
        await page.keyboard.up('KeyD')
    }
    await settled(page)
}
