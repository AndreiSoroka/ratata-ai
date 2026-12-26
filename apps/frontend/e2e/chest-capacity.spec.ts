import {
    CHEST_CAPACITY,
    type ClientMessage,
    FARM_SUPPLY_CHESTS,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { selectedWorldTarget } from './world-target-ui'

async function openStockedChest(page: Page, name: string) {
    await join(page, name)
    expect(await page.evaluate(() => window.__ratataGameDebug?.setCameraZoom?.(1))).toBe(true)
    const observed = await page.waitForFunction(() =>
        window
            .__ratataTest!.getState()
            .snapshot!.chests.find(
                ({ kind, itemCount }) => (kind === undefined || kind === 'chest') && itemCount > 0
            )
    )
    const chest = (await observed.jsonValue())!
    expect(chest).not.toHaveProperty('capacity')
    return openChest(page, chest)
}

test('a short F selects one item and holding F takes all once on opening or inside the chest', async ({
    page,
}) => {
    test.setTimeout(60_000)
    const takes: ClientMessage[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framesent', ({ payload }) => {
            if (typeof payload !== 'string') return
            const command = JSON.parse(payload) as ClientMessage
            if (command.type === 'take_all_chest_items' || command.type === 'take_chest_item')
                takes.push(command)
        })
    })
    const chest = await openStockedChest(page, 'chest-slots')
    const { opened, panel, heading } = chest
    const { chestId } = opened
    const all = panel.getByRole('button', { name: 'Забрать всё' })
    await expect(all).toContainText('Удерживайте')
    const item = opened.items[0]!
    const first = panel.locator(`[data-dialog-action="chest:${item.instanceId}"]`)
    await expect(first).toBeFocused()
    await closeAndSelectChest(page, chestId)
    await page.keyboard.press('f')
    await expect(first).toBeFocused()
    await expect(heading).toHaveText(`Сундук ${opened.items.length} / ${CHEST_CAPACITY}`)
    expect(takes).toEqual([])

    await page.keyboard.press('f')
    await expect(heading).toHaveText(`Сундук ${opened.items.length - 1} / ${CHEST_CAPACITY}`)
    await panel.locator(`[data-dialog-action="bag:${item.instanceId}"]`).click()
    await expect(heading).toHaveText(`Сундук ${opened.items.length} / ${CHEST_CAPACITY}`)

    await page.keyboard.press('d')
    await page.keyboard.press('Home')
    await expect(panel.locator('[data-dialog-action^="chest:"]:enabled').first()).toBeFocused()
    await holdToTakeAllAndRestore(page, chest)
    await closeAndSelectChest(page, chestId)
    await holdToTakeAllAndRestore(page, chest)
    expect(takes).toEqual([
        { type: 'take_chest_item', chestId, itemInstanceId: item.instanceId },
        { type: 'take_all_chest_items', chestId },
        { type: 'take_all_chest_items', chestId },
    ])
})

async function holdToTakeAllAndRestore(
    page: Page,
    { opened, panel, heading }: Awaited<ReturnType<typeof openStockedChest>>
) {
    await page.keyboard.down('f')
    try {
        await expect(heading).toHaveText(`Сундук 0 / ${CHEST_CAPACITY}`)
        await page.keyboard.down('f') // Auto-repeat after the transfer.
    } finally {
        await page.keyboard.up('f')
    }
    for (const entry of opened.items)
        await panel.locator(`[data-dialog-action="bag:${entry.instanceId}"]`).click()
    await expect(heading).toHaveText(`Сундук ${opened.items.length} / ${CHEST_CAPACITY}`)
}

async function closeAndSelectChest(page: Page, id: string) {
    await page.keyboard.press('Escape')
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot?.chest))
        .toBeNull()
    await page.locator('canvas[data-game-canvas=true]').focus()
    const selected = selectedWorldTarget(page)
    const limit = await page.evaluate(() => window.__ratataTest!.observe().targets.length + 1)
    for (let index = 0; index < limit; index++) {
        if (
            (await selected
                .getAttribute('data-selected-target-key', { timeout: 250 })
                .catch(() => null)) === `chest:${id}`
        )
            break
        await page.keyboard.press('Tab')
    }
    await expect(selected).toHaveAttribute('data-selected-target-key', `chest:${id}`)
}

test.describe('mobile chest', () => {
    test.use({ hasTouch: true })

    test('takes all with a single tap and restores the shared stock', async ({ page }) => {
        test.setTimeout(60_000)
        const { opened, panel, heading } = await openStockedChest(page, 'chest-tap')
        await page.setViewportSize({ width: 390, height: 844 })
        const all = panel.getByRole('button', { name: 'Забрать всё' })
        await expect(panel.locator('[data-dialog-action^="chest:"]:enabled').first()).toBeFocused()
        await expect(all).toBeInViewport()
        await all.tap()
        await expect(heading).toHaveText(`Сундук 0 / ${CHEST_CAPACITY}`)
        for (const item of opened.items)
            await panel.locator(`[data-dialog-action="bag:${item.instanceId}"]`).tap()
        await expect(heading).toHaveText(`Сундук ${opened.items.length} / ${CHEST_CAPACITY}`)
    })
})

test('farm supply chest shows the same slot limit on mobile', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await join(page, 'farm-chest-slots')
    const journey = await page.evaluate(() =>
        window.__ratataTest!.travel('north', { timeoutMs: 30_000 })
    )
    expect(journey.status, journey.reason).toBe('arrived')
    const chest = FARM_SUPPLY_CHESTS.find(({ locationId }) => locationId === journey.locationId)
    expect(chest).toBeDefined()
    const { opened } = await openChest(page, chest!)
    expect(opened.items.every(({ itemId }) => itemId === 'wheat_seed')).toBe(true)
})

async function join(page: Page, name: string): Promise<void> {
    await page.goto('/?test=1')
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    await page.evaluate((name) => window.__ratataTest!.join(name, 'vanguard'), name)
    await page.waitForFunction(() => {
        const state = window.__ratataTest!.getState()
        return state.mapReady && state.player && state.snapshot
    })
}

async function openChest(page: Page, chest: { id: string; position: Vector2 }) {
    const navigation = await page.evaluate(
        (position) => window.__ratataTest!.navigate(position, { timeoutMs: 20_000, tolerance: 20 }),
        chest.position
    )
    expect(navigation.status, navigation.reason).toBe('arrived')
    const result = await page.evaluate(
        (chestId) =>
            window.__ratataTest!.act(
                { type: 'open_chest', chestId },
                { until: { type: 'chest', chestId } }
            ),
        chest.id
    )
    expect(result.status, result.reason).toBe('condition_met')
    const opened = await page.evaluate(() => window.__ratataTest!.getState().snapshot!.chest!)
    const panel = page.getByRole('dialog', { name: 'Рюкзак и сундук' })
    const heading = panel.getByRole('heading', { name: /^Сундук / })
    expect(opened.capacity).toBe(CHEST_CAPACITY)
    await expect(heading).toHaveText(`Сундук ${opened.items.length} / ${CHEST_CAPACITY}`)
    return { opened, panel, heading }
}
