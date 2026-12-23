import type { Vector2, WorldSnapshot } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { recordEvents } from './debug-world-dungeon-fixtures'
import { joinSocial } from './social-helpers'
import { gatherStarterMaterial } from './starter-market'
import { captureInitialSnapshot } from './world-navigation'

test.describe('inventory equipment keyboard focus', () => {
    test.setTimeout(90_000)

    for (const mobile of [false, true]) {
        test(`returns to the original slot after equipping (${mobile ? 'mobile' : 'desktop'})`, async ({
            page,
        }, info) => {
            const initialSnapshot = captureInitialSnapshot(page)
            await page.setViewportSize(
                mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
            )
            await joinSocial(page, `equip-${info.project.name}-${mobile}`)
            const spawn = await playerPosition(page)
            await page.addStyleTag({ content: '.test-panel { display: none !important }' })
            await acquireBoots(page, initialSnapshot())
            try {
                const frame = await checkKeyboardEquip(page, mobile ? 6 : 10)
                await expect(page.locator('canvas[data-game-canvas=true]')).toBeFocused()
                await info.attach('equipment-progress', { body: frame, contentType: 'image/png' })
            } finally {
                await returnBoots(page, spawn)
            }
        })
    }

    test('keeps progress after the bag closes and lets nearby players hear changing clothes', async ({
        page,
        browser,
        baseURL,
    }) => {
        const initialSnapshot = captureInitialSnapshot(page)
        const actorId = await joinSocial(page, 'equipment-wearer')
        const spawn = await playerPosition(page)
        await acquireBoots(page, initialSnapshot())
        const peer = await browser.newPage({ baseURL })
        try {
            const events = recordEvents(peer)
            await joinSocial(peer, 'equipment-listener')
            const position = await playerPosition(peer)
            await page.bringToFront()
            const approach = await page.evaluate(
                (target) =>
                    window.__ratataTest!.navigate(target, { tolerance: 32, timeoutMs: 25_000 }),
                position
            )
            expect(approach.status, approach.reason).toBe('arrived')
            await page.locator('canvas[data-game-canvas=true]').focus()
            await page.keyboard.press('KeyI')
            const inventory = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
            const instanceId = await page.evaluate(
                () =>
                    window
                        .__ratataTest!.getState()
                        .player!.inventory.find(({ itemId }) => itemId === 'boots')!.instanceId
            )
            await inventory
                .locator(`.inventory-slot[data-item-instance-id="${instanceId}"]`)
                .click()
            await inventory.getByRole('button', { name: 'Надеть', exact: true }).click()
            const progress = page.getByRole('progressbar', { name: /Надевание/u })
            await expect(inventory.getByRole('progressbar', { name: /Надевание/u })).toBeVisible()
            await page.keyboard.press('Escape')
            await expect(inventory).toHaveCount(0)
            await expect(progress).toBeVisible()
            await page.getByRole('button', { name: 'Отменить переодевание' }).click()
            await expect(progress).toHaveCount(0)
            const state = await page.evaluate(() => window.__ratataTest!.getState().player!)
            expect(state.equipment.boots).toBeUndefined()
            expect(state.inventory.some(({ itemId }) => itemId === 'boots')).toBe(true)
            await expect
                .poll(() =>
                    events.find(
                        ({ actorId: id, audioCue }) =>
                            id === actorId && audioCue?.effect === 'equip_cloth'
                    )
                )
                .toMatchObject({ kind: 'equipment_change', phase: 'started' })
            await expect(peer.getByRole('progressbar', { name: /Надевание/u })).toHaveCount(0)
            await returnBoots(page, spawn)
        } finally {
            await peer.close()
        }
    })
})

async function checkKeyboardEquip(page: Page, columns: number) {
    const before = await page.evaluate(() => window.__ratataTest!.getState().player!)
    const boots = before.inventory.find((item) => item.itemId === 'boots')!
    const index = before.inventory.indexOf(boots)
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyI')
    const inventory = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
    const slots = inventory.locator('.inventory-slot')
    await expect(slots.nth(index)).toBeFocused()
    const grid = inventory.locator('.inventory-grid')
    expect(
        await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    ).toBe(columns)
    await page.keyboard.press('Enter')
    await expect(inventory.getByRole('button', { name: 'Надеть', exact: true })).toBeFocused()
    await page.keyboard.down('Enter')
    await expect(inventory.getByRole('progressbar', { name: /Надевание/u })).toBeVisible()
    expect(
        await page.evaluate(() => window.__ratataTest!.getState().player?.equipment.boots)
    ).toBeUndefined()
    const frame = await page.screenshot()
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player?.equipment.boots?.instanceId)
        )
        .toBe(boots.instanceId)
    await expect(inventory.locator('.inventory-actions')).toHaveCount(0)
    await expect(slots.nth(index)).toBeFocused()
    await expect(slots.nth(index)).toHaveAccessibleName(`Пустая ячейка ${index + 1}`)

    // A held confirmation must not open/activate whatever now occupies the old slot.
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    await expect(slots.nth(index)).toBeFocused()
    await expect(inventory.locator('.inventory-actions')).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(slots.nth(index + 1)).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(slots.nth(index)).toBeFocused()
    const canvas = (await page.locator('canvas[data-game-canvas=true]').boundingBox())!
    await page.mouse.click(canvas.x + canvas.width - 6, canvas.y + canvas.height * 0.55)
    await expect(slots.nth(index)).toBeFocused()
    const stationaryPosition = await page.evaluate(
        () => window.__ratataTest!.getState().player?.position
    )
    await page.keyboard.down('KeyD')
    try {
        await expect(slots.nth(index + 1)).toBeFocused()
        const tick = await page.evaluate(() => window.__ratataTest!.getState().snapshot!.tick)
        await expect
            .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot!.tick))
            .toBeGreaterThan(tick + 2)
    } finally {
        await page.keyboard.up('KeyD')
    }
    expect(await page.evaluate(() => window.__ratataTest!.getState().player?.position)).toEqual(
        stationaryPosition
    )
    await page.keyboard.press('KeyA')
    await expect(slots.nth(index)).toBeFocused()
    await page.keyboard.press('KeyS')
    await expect(slots.nth(index + columns)).toBeFocused()
    await page.keyboard.press('KeyW')
    await expect(slots.nth(index)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(inventory).toHaveCount(0)
    return frame
}

async function acquireBoots(page: Page, initial: WorldSnapshot | undefined) {
    if (await pickUpBoots(page, initial)) return

    const sources =
        initial?.adventure?.resourceNodes ??
        (await page.evaluate(
            () => window.__ratataTest!.getState().snapshot?.adventure?.resourceNodes
        )) ??
        []
    await gatherStarterMaterial(page, sources, 'fiber', 3)
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyP')
    const character = page.getByRole('dialog', { name: 'Персонаж', exact: true })
    await character.getByRole('tab', { name: 'Ремесло', exact: true }).click()
    await character
        .getByRole('article')
        .filter({ hasText: 'Сплести сапоги' })
        .getByRole('button', { name: 'Создать', exact: true })
        .click()
    await page.keyboard.press('Escape')
    await expect(character).toHaveCount(0)
    await expect
        .poll(() =>
            page.evaluate(() =>
                window
                    .__ratataTest!.getState()
                    .player?.inventory.some((item) => item.itemId === 'boots')
            )
        )
        .toBe(true)
}

async function pickUpBoots(page: Page, initial: WorldSnapshot | undefined): Promise<boolean> {
    return page.evaluate(async (initialItems) => {
        const api = window.__ratataTest!
        const state = api.getState()
        const position = state.player!.position
        const distance = (item: { position: Vector2 }) =>
            Math.hypot(item.position.x - position.x, item.position.y - position.y)
        const ground = [...(state.snapshot?.items ?? []), ...initialItems]
            .filter(({ itemId }) => itemId === 'boots')
            .sort((a, b) => distance(a) - distance(b))[0]
        if (!ground) return false
        const route = await api.navigate(ground.position, { tolerance: 20, timeoutMs: 12_000 })
        if (route.status !== 'arrived') return false
        const result = await api.act(
            { type: 'pickup_item', worldItemId: ground.id },
            { until: { type: 'inventory', itemId: 'boots', atLeast: 1 }, timeoutMs: 3_000 }
        )
        return result.status === 'condition_met'
    }, initial?.items ?? [])
}

function playerPosition(page: Page): Promise<Vector2> {
    return page.evaluate(() => window.__ratataTest!.getState().player!.position)
}

async function returnBoots(page: Page, spawn: Vector2) {
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().player?.equipmentChange))
        .toBeUndefined()
    await page.evaluate(() => {
        const api = window.__ratataTest!
        if (api.getState().player!.equipment.boots)
            api.send({ type: 'equipment_action', action: 'unequip', slot: 'boots' })
    })
    await expect
        .poll(() =>
            page.evaluate(() =>
                window
                    .__ratataTest!.getState()
                    .player!.inventory.some((item) => item.itemId === 'boots')
            )
        )
        .toBe(true)

    // Drop from the clear spawn area so later cases can reuse the same pair.
    const route = await page.evaluate(
        (target) => window.__ratataTest!.navigate(target, { tolerance: 20, timeoutMs: 15_000 }),
        spawn
    )
    expect(route.status, route.reason).toBe('arrived')
    await dropBoots(page)
}

async function dropBoots(page: Page) {
    await page.evaluate(() => {
        const boots = window
            .__ratataTest!.getState()
            .player!.inventory.find((item) => item.itemId === 'boots')!
        window.__ratataTest!.send({
            type: 'inventory_action',
            action: 'drop',
            itemInstanceId: boots.instanceId,
        })
    })
    await expect
        .poll(() =>
            page.evaluate(() =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.items.some((item) => item.itemId === 'boots')
            )
        )
        .toBe(true)
}
