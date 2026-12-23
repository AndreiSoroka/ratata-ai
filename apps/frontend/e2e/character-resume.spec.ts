import { setTimeout as delay } from 'node:timers/promises'

import type { ClientMessage, ServerMessage } from '@my-game-ratata/contracts'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { joinSocial } from './social-helpers'
import { connectThroughRelay } from './stalled-connection'
import { expectWebGLFrame } from './webgl-frame'

const resumeStoragePrefix = 'ratata:character-resume:'

// A trace of routed WebSocket traffic could contain private join credentials.
test.use({ trace: 'off' })

for (const width of [390, 1280]) {
    test.describe(`game connection at ${width}px`, () => {
        const mobile = width === 390
        const activate = (button: Locator) => (mobile ? button.tap() : button.press('Enter'))
        test.use({ hasTouch: mobile, viewport: { width, height: 844 } })

        test('recovers once in place, then requires a manual retry on another drop', async ({
            page,
        }) => {
            test.setTimeout(60_000)
            const wire = await interceptGame(page)
            const { dialog, retry, cancel } = recoveryControls(page)
            const menu = page.getByRole('dialog', { name: 'Игровое меню' })
            const canvas = page.locator('canvas[data-game-canvas]')
            await page.goto('/?test=1')
            await page.addStyleTag({ content: '.test-panel { display: none !important }' })
            await enterByName(page, `reconnect-${width}`)
            await waitForWorld(page)
            const original = await playerState(page)
            expect(original.epoch).toBeTruthy()
            const start = await page.evaluate(() => performance.timeOrigin)
            await page.getByRole('button', { name: 'Игровое меню', exact: true }).click()
            await expect(menu).toBeVisible()

            wire.delayNextWorld()
            await wire.drop()
            await expect(dialog.getByRole('status')).toHaveText('Восстанавливаем соединение…')
            await expect(cancel).toBeFocused()
            await expect(retry).toBeDisabled()
            await expect(menu).toHaveCount(0)
            await expect(canvas).toHaveCount(0)
            await page.keyboard.press('Escape')
            await page.keyboard.press('KeyD')
            await expect(dialog).toBeVisible()
            await expect.poll(wire.worldPending).toBe(true)
            expect(wire.joins).toHaveLength(2)
            wire.release()
            await waitForWorld(page)
            await expect(dialog).toHaveCount(0)
            await expect(menu).toHaveCount(0)
            await expect(canvas).toBeFocused()
            expect(await playerState(page)).toEqual(original)
            await expectWebGLFrame(canvas)
            await expectMovement(page)

            await wire.drop()
            await expect(dialog).toHaveAttribute('data-state', 'failed')
            await expect(retry).toBeFocused()
            expect(wire.joins).toHaveLength(2)
            await activate(retry)
            await waitForWorld(page)
            await expect(dialog).toHaveCount(0)
            expect(await playerState(page)).toEqual(original)
            expect(wire.joins).toHaveLength(3)
            expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
            await expectWebGLFrame(canvas)
        })

        test('cancels a delayed automatic return and keeps manual entry after reload', async ({
            page,
        }) => {
            test.setTimeout(60_000)
            const wire = await interceptGame(page)
            const { cancel } = recoveryControls(page)
            const name = `cancel-${width}`
            await joinSocial(page, name)
            const original = await playerState(page)
            wire.delayNextWorld()
            await wire.drop()
            await expect.poll(wire.worldPending).toBe(true)
            await expect(cancel).toBeFocused()
            await activate(cancel)
            const input = page.getByRole('textbox', { name: 'Имя героя', exact: true })
            await expect(input).toBeFocused()
            wire.release()
            await expect(input).toBeVisible()
            await page.reload()
            await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled()
            expect(wire.joins).toHaveLength(2)
            await enterByName(page, name)
            await waitForWorld(page)
            expect(await playerState(page)).toEqual(original)
        })
    })
}

for (const direction of ['outgoing', 'incoming', 'both'] as const) {
    test(`recovers without a close event when traffic stalls (${direction})`, async ({ page }) => {
        test.setTimeout(60_000)
        const wire = await interceptStall(page)
        await joinSocial(page, `stall-${direction}`)
        await waitForWorld(page)
        const hero = await playerState(page)
        const start = await page.evaluate(() => performance.timeOrigin)
        wire.block(direction)
        await expect.poll(() => wire.joins, { timeout: 8_000 }).toEqual([1, 1])
        await waitForWorld(page)
        await expect(recoveryControls(page).dialog).toHaveCount(0)
        expect(await playerState(page)).toEqual(hero)
        expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
        await expectMovement(page)
        expect(wire.joins).toEqual([1, 1])
        expect(wire.withProof()).toBe(true)
    })
}

test('native Pongs keep an idle hero connected until TCP traffic stalls', async () => {
    const relay = await connectThroughRelay('stalled-relay')
    try {
        // The real server must keep an idle socket through at least one full timeout.
        await delay(5_500)
        expect(await relay.resume()).toBe('resume_busy')
        relay.block()
        expect(await relay.resume()).toBe('resume_busy')
        await expect.poll(relay.resume, { timeout: 8_000 }).toBe('same_hero')
    } finally {
        relay.close()
    }
})

test('missing motion samples alone keep the original connection', async ({ page }) => {
    const wire = await interceptStall(page)
    await joinSocial(page, 'miss-motion')
    wire.block('motion')
    await expect.poll(wire.missingSamples, { timeout: 10_000 }).toBeGreaterThanOrEqual(5)
    await expectMovement(page)
    expect(wire.joins).toEqual([1])
})

test('keeps nearby chat across a return but clears it for another hero', async ({ page }) => {
    test.setTimeout(60_000)
    const wire = await interceptGame(page)
    const chat = page.locator('.game-chat')
    const expand = chat.getByRole('button', { name: 'Развернуть историю чата' })
    const history = chat.getByRole('list', { name: 'Услышанные реплики' })
    const text = 'Возвращаюсь к отряду'
    const message = history.getByText(text, { exact: true })
    await joinSocial(page, 'chat-recovery')
    await expand.click()
    await page.evaluate((text) => window.__ratataTest!.send({ type: 'chat', text }), text)
    await expect(message).toBeVisible()
    wire.delayNextWorld()
    await wire.drop()
    await expect.poll(wire.worldPending).toBe(true)
    wire.release()
    await waitForWorld(page)
    await expand.click()
    await expect(message).toHaveCount(1)
    await leaveWorld(page)
    await enterByName(page, 'another-chat-hero')
    await waitForWorld(page)
    await expand.click()
    await expect(history).toBeVisible()
    await expect(message).toHaveCount(0)
})

async function interceptStall(page: Page) {
    let blocked: 'incoming' | 'outgoing' | 'both' | 'motion' | undefined
    let missingSamples = 0
    let withProof = false
    const joins: number[] = []
    await page.routeWebSocket(/\/ws$/, (client) => {
        const server = client.connectToServer()
        const index = joins.push(0) - 1
        // A broken link also loses the browser's close handshake. Keep the old
        // server socket occupied so that a plain resume key cannot win the race.
        if (index === 0) {
            client.onClose((code, reason) => {
                if (!blocked || blocked === 'motion') void server.close({ code, reason })
            })
        }
        client.onMessage((raw) => {
            if (index === 0 && (blocked === 'both' || blocked === 'outgoing')) return
            const message = JSON.parse(raw.toString()) as ClientMessage
            if (message.type === 'join') {
                joins[index]!++
                if (index === 1) withProof = Boolean(message.resumeToken && message.connectionToken)
            }
            server.send(raw)
        })
        server.onMessage((raw) => {
            if (index === 0 && (blocked === 'both' || blocked === 'incoming')) return
            if (
                blocked === 'motion' &&
                (JSON.parse(raw.toString()) as ServerMessage).type === 'motion_pong'
            ) {
                missingSamples++
                return
            }
            client.send(raw)
        })
    })
    return {
        joins,
        withProof: () => withProof,
        missingSamples: () => missingSamples,
        block(direction: NonNullable<typeof blocked>) {
            blocked = direction
        },
    }
}

test('keeps the hotbar and retries a failed map on the restored connection', async ({ page }) => {
    test.setTimeout(60_000)
    const wire = await interceptGame(page)
    await page.goto('/?test=1')
    await page.getByRole('radio', { name: 'Следопыт', exact: true }).check()
    await enterByName(page, 'reconnect-map')
    await waitForWorld(page)
    const original = await playerState(page)
    const hotbar = page.getByLabel('Быстрые действия')
    const slot = hotbar.getByRole('button', { name: /^2:/u })
    await hotbar.getByRole('button', { name: 'Очистить слот 2', exact: true }).click()
    await expect(slot).toHaveAccessibleName(/^2: Пусто/u)
    await page.route(
        '**/world/maps/**',
        (route) =>
            route.fulfill({
                status: 503,
                headers: { 'Access-Control-Allow-Origin': '*' },
                body: 'Temporary map outage',
            }),
        { times: 1 }
    )
    await wire.drop()
    const retry = page.getByRole('button', { name: 'Повторить загрузку карты' })
    await expect(retry).toBeFocused({ timeout: 15_000 })
    await expect(recoveryControls(page).dialog).toHaveCount(0)
    await page.keyboard.press('Enter')
    await waitForWorld(page)
    expect(await playerState(page)).toEqual(original)
    await expect(slot).toHaveAccessibleName(/^2: Пусто/u)
    expect(wire.joins).toHaveLength(2)
})

test('a busy return retries on one socket and leaves the other tab in control', async ({
    page,
    context,
}) => {
    test.setTimeout(60_000)
    const wire = await interceptGame(page)
    const { dialog, retry } = recoveryControls(page)
    const name = 'busy-return'
    await joinSocial(page, name)
    const original = await playerState(page)
    wire.delayNextWorld()
    await wire.drop()
    await expect.poll(wire.worldPending).toBe(true)
    await wire.drop()
    await expect(dialog).toHaveAttribute('data-state', 'failed')
    wire.release()
    const other = await context.newPage()
    try {
        await other.goto('/?test=1')
        await enterByName(other, name)
        await waitForWorld(other)
        expect(await playerState(other)).toEqual(original)
        await page.bringToFront()
        await retry.click()
        await expect(dialog).toHaveAttribute('data-state', 'busy', { timeout: 12_000 })
        expect(wire.joins).toHaveLength(3)
        expect(wire.joins.at(-1)).toBeGreaterThan(1)
        expect(wire.joins.at(-1)).toBeLessThanOrEqual(8)
        await other.bringToFront()
        await other.locator('canvas[data-game-canvas]').focus()
        await expectMovement(other)
    } finally {
        await other.close()
    }
    await page.bringToFront()
    await retry.click()
    await waitForWorld(page)
    expect(await playerState(page)).toEqual(original)
    expect(wire.joins).toHaveLength(4)
})

function recoveryControls(page: Page) {
    const dialog = page.getByRole('dialog', { name: 'Связь потеряна' })
    return {
        dialog,
        retry: dialog.getByRole('button', { name: 'Переподключиться' }),
        cancel: dialog.getByRole('button', { name: 'К экрану входа' }),
    }
}

async function expectMovement(page: Page): Promise<void> {
    const x = () => page.evaluate(() => window.__ratataTest!.getState().player!.position.x)
    const before = await x()
    await page.keyboard.down('KeyD')
    try {
        await expect.poll(x).toBeGreaterThan(before)
    } finally {
        await page.keyboard.up('KeyD')
    }
}

/** Leave Vite and ordinary HTTP untouched. Delay a real world_init and its following frames in order. */
async function interceptGame(page: Page) {
    const joins: number[] = []
    let drop: () => Promise<void>
    let delayNext = false
    const pending: (() => void)[] = []
    await page.routeWebSocket(/\/ws$/, (client) => {
        const server = client.connectToServer()
        const index = joins.push(0) - 1
        let delay = delayNext
        delayNext = false
        drop = async () => {
            await Promise.all([client.close({ code: 4000 }), server.close({ code: 4000 })])
        }
        client.onMessage((raw) => {
            const message = JSON.parse(raw.toString()) as ClientMessage
            if (message.type === 'join') joins[index]!++
            server.send(raw)
        })
        server.onMessage((raw) => {
            if (
                delay &&
                (pending.length ||
                    (JSON.parse(raw.toString()) as ServerMessage).type === 'world_init')
            ) {
                pending.push(() => {
                    delay = false
                    client.send(raw)
                })
            } else client.send(raw)
        })
    })
    return {
        joins,
        drop: () => drop(),
        delayNextWorld: () => {
            delayNext = true
        },
        worldPending: () => pending.length > 0,
        release: () => {
            for (const send of pending.splice(0)) send()
        },
    }
}

test('reloads into the same character and keeps explicit leave as a manual exit', async ({
    page,
}) => {
    test.setTimeout(60_000)
    const name = 'reload-hero'
    await page.goto('/?test=1')
    await page.getByRole('radio', { name: 'Следопыт', exact: true }).check()
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled()
    await expect(page.locator('#character-archetype')).toHaveCount(0)
    await enterByName(page, name)
    await waitForWorld(page)
    const original = await playerState(page)
    const hotbar = page.getByLabel('Быстрые действия')
    const slot = hotbar.getByRole('button', { name: /^2:/u })
    await hotbar.getByRole('button', { name: 'Очистить слот 2', exact: true }).click()
    await expect(slot).toHaveAccessibleName(/^2: Пусто/u)
    await page.reload()
    await waitForWorld(page)
    expect(await playerState(page)).toEqual(original)
    await expect(slot).toHaveAccessibleName(/^2: Пусто/u)

    await leaveWorld(page)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled()
    await expect(page.locator('canvas[data-game-canvas]')).toHaveCount(0)
    await enterByName(page, name)
    await waitForWorld(page)
    expect(await playerState(page)).toEqual(original)
    await expect(slot).toHaveAccessibleName(/^2: Пусто/u)
})

test('an overlapping tab keeps the active character connected and retries only with ownership', async ({
    page,
    context,
}) => {
    test.setTimeout(60_000)
    const name = 'reload-overlap'
    await joinSocial(page, name)
    const original = await playerState(page)
    const duplicate = context.waitForEvent('page')
    await page.evaluate(() => {
        window.open(window.location.href)
    })
    const other = await duplicate
    try {
        await other.bringToFront()
        await expect(other.getByRole('alert')).toHaveText(
            'Персонаж ещё подключён в другой вкладке.',
            {
                timeout: 15_000,
            }
        )
        expect(await page.evaluate(() => window.__ratataTest!.getState().connected)).toBe(true)
        expect(await playerState(page)).toEqual(original)
        await page.close()

        await enterByName(other, name)
        await waitForWorld(other)
        expect(await playerState(other)).toEqual(original)
    } finally {
        await other.close()
    }
})

test('rejects a stale credential without creating or taking over another character', async ({
    page,
    browser,
    baseURL,
}) => {
    test.setTimeout(60_000)
    const name = 'reload-stale'
    await joinSocial(page, name)
    await page.evaluate(
        ({ prefix, name }) => {
            const key = Object.keys(localStorage).find(
                (entry) => entry.startsWith(prefix) && entry.endsWith(`:token:${name}`)
            )
            if (!key) throw new Error('No saved character credential')
            localStorage.setItem(key, 'A'.repeat(43))
        },
        { prefix: resumeStoragePrefix, name }
    )
    await page.reload()
    await expect(page.getByRole('alert')).toHaveText(
        'Сохранённый вход в эту жизнь больше недоступен.',
        {
            timeout: 15_000,
        }
    )
    await expect(page.locator('canvas[data-game-canvas]')).toHaveCount(0)

    const stranger = await browser.newContext({ baseURL })
    try {
        const otherPage = await stranger.newPage()
        await otherPage.goto('/?test=1')
        await enterByName(otherPage, name)
        await expect(otherPage.getByRole('alert')).toHaveText(/Это имя уже занято/u)
        await expect(otherPage.locator('canvas[data-game-canvas]')).toHaveCount(0)
    } finally {
        await stranger.close()
    }

    await page.reload()
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
})

async function waitForWorld(page: Page): Promise<void> {
    await page.waitForFunction(() => window.__ratataTest?.getState().mapReady)
    await expect(page.locator('canvas[data-game-canvas]')).toBeVisible()
}

async function enterByName(page: Page, name: string): Promise<void> {
    await page.getByRole('textbox', { name: 'Имя героя', exact: true }).fill(name)
    await page.getByRole('button', { name: 'Войти', exact: true }).click()
}

async function leaveWorld(page: Page): Promise<void> {
    await page.locator('canvas[data-game-canvas]').focus()
    await page.keyboard.press('Escape')
    await page
        .getByRole('dialog', { name: 'Игровое меню', exact: true })
        .getByRole('button', { name: 'Выйти из игры', exact: true })
        .click()
    await expect(page.getByRole('textbox', { name: 'Имя героя', exact: true })).toBeVisible()
}

async function playerState(page: Page) {
    return page.evaluate(() => {
        const { player, location, snapshot } = window.__ratataTest!.getState()
        if (!player) throw new Error('No local character')
        return {
            id: player.id,
            epoch: snapshot?.serverEpoch,
            heroClass: player.heroClass,
            inventory: player.inventory,
            equipment: player.equipment,
            location: location?.id,
            sky: player.progression?.constellations?.layout,
        }
    })
}
