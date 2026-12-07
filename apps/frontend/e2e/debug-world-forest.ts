import {
    type AdventureResourceNode,
    CENTER_LOCATION_ID,
    DEBUG_MERCHANT_ID,
    ITEM_DEFINITIONS,
    resourceFillPercent,
} from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

import { joinSocial, socialMenu } from './social-helpers'
import { walkTo } from './world-navigation'

async function equipGroveAxe(page: Page): Promise<void> {
    await walkTo(page, { x: 184, y: 120 }, 12)
    await socialMenu(page, DEBUG_MERCHANT_ID, /^Купить:/u)
    const shop = page.getByRole('dialog', { name: /^Товары · /u })
    await shop
        .locator('.market-row')
        .filter({ has: page.getByText('Топор', { exact: true }) })
        .getByRole('button', { name: 'Купить · 0 ◈' })
        .click()
    await expect
        .poll(() =>
            page.evaluate(() =>
                window
                    .__ratataTest!.getState()
                    .player?.inventory.some(({ itemId }) => itemId === 'axe')
            )
        )
        .toBe(true)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(shop).toBeHidden()
    await page.evaluate(() => {
        const api = window.__ratataTest!
        const axe = api.getState().player!.inventory.find(({ itemId }) => itemId === 'axe')!
        api.send({ type: 'inventory_action', action: 'equip', itemInstanceId: axe.instanceId })
    })
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player?.equipment.weapon?.itemId)
        )
        .toBe('axe')
}

export async function exerciseDebugGrove(page: Page): Promise<AdventureResourceNode | undefined> {
    await joinSocial(page, 'debug-lumberjack')
    await equipGroveAxe(page)
    const nodeId = `${CENTER_LOCATION_ID}:harvest:${CENTER_LOCATION_ID}:prop:27:37`
    await walkTo(page, { x: 456, y: 672 }, 3)
    const tree = () =>
        page.evaluate(
            (id) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.adventure?.resourceNodes.find((node) => node.id === id),
            nodeId
        )
    await expect.poll(tree).toMatchObject({ remaining: 8, phase: 'ready' })
    const fallen = await page.evaluate(
        (id) =>
            window.__ratataTest!.act(
                { type: 'auto_action', action: { kind: 'gather', nodeId: id } },
                { until: { type: 'inventory', itemId: 'wood', atLeast: 2 }, timeoutMs: 40_000 }
            ),
        nodeId
    )
    expect(fallen.status, fallen.reason).toBe('condition_met')
    await expect.poll(tree).toMatchObject({
        phase: 'ready',
        remaining: 6,
        treeLog: { length: 'long', mossy: false },
        collisionBounds: { width: 16, height: 16 },
    })

    for (const [atLeast, expected] of [
        [4, { phase: 'ready', remaining: 4, treeLog: { length: 'short' } }],
        [8, { phase: 'stump', remaining: 0 }],
    ] as const) {
        const reached = await page.evaluate(
            (count) =>
                window.__ratataTest!.waitFor(
                    { type: 'inventory', itemId: 'wood', atLeast: count },
                    { timeoutMs: 60_000 }
                ),
            atLeast
        )
        expect(reached.status, reached.reason).toBe('condition_met')
        await expect.poll(tree).toMatchObject(expected)
    }
    expect((await tree())?.treeLog).toBeUndefined()
    const lastChopSeenAt = await page.evaluate(
        () => window.__ratataTest!.getState().snapshot!.serverTime
    )
    // The visible attack animation ends before the axe's work cooldown.
    const nextWorkAt = lastChopSeenAt + ITEM_DEFINITIONS.axe.gathering.tree.durationMs
    await expect
        .poll(
            async () => {
                const { snapshot, player } = await page.evaluate(() =>
                    window.__ratataTest!.getState()
                )
                return (
                    snapshot!.serverTime >= nextWorkAt &&
                    resourceFillPercent(player!.resources.energy) >= 10
                )
            },
            { timeout: 15_000 }
        )
        .toBe(true)
    const cleared = await page.evaluate(
        (id) =>
            window.__ratataTest!.act(
                { type: 'gather', nodeId: id, operation: 'clear_stump' },
                { until: { type: 'inventory', itemId: 'wood', atLeast: 9 }, timeoutMs: 20_000 }
            ),
        nodeId
    )
    const notice = await page.evaluate(
        () => window.__ratataTest!.getState().snapshot?.adventure?.notice
    )
    expect(cleared.status, notice || cleared.observation.notice || cleared.reason).toBe(
        'condition_met'
    )
    return tree()
}
