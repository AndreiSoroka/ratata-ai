import {
    type AdventureResourceNode,
    type MarketItemId,
    quoteMarketTrade,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

const merchantId = 'npc_merchant_1'
// A shared branch can leave the player on the far side of the city buildings.
export const forestNavigationTimeoutMs = 40_000

export async function approachForestMarket(page: Page): Promise<void> {
    const shop = await page.evaluate(() =>
        window
            .__ratataTest!.observe()
            .targets.find((target) => target.kind === 'building' && target.name.includes('Лавка'))!
    )
    expect(shop).toBeDefined()
    const approach = await page.evaluate(
        ({ targetKey, timeoutMs }) => window.__ratataTest!.navigate({ targetKey }, { timeoutMs }),
        { targetKey: shop.key, timeoutMs: forestNavigationTimeoutMs }
    )
    expect(approach.status, JSON.stringify(approach)).toBe('arrived')
    const merchant = await page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .snapshot!.characters.find((actor) => actor.id === 'npc_merchant_1')!
    )
    expect(merchant).toBeDefined()
    expect(
        (
            await page.evaluate(
                (position) =>
                    window.__ratataTest!.navigate(position, { timeoutMs: 10_000, tolerance: 20 }),
                merchant.position
            )
        ).status
    ).toBe('arrived')
}

export async function buyStarterTool(
    page: Page,
    world: WorldSnapshot,
    tool: 'stone_axe' | 'pickaxe',
    alsoBuyAxe = false
): Promise<void> {
    const resources = world.adventure!.resourceNodes
    const financing =
        tool === 'pickaxe'
            ? ([
                  ['fiber', 8],
                  ['brushwood', alsoBuyAxe ? 18 : 9],
              ] as const)
            : ([['fiber', 8]] as const)
    for (const [itemId, quantity] of financing)
        await gatherStarterMaterial(page, resources, itemId, quantity)
    await approachForestMarket(page)
    for (const [itemId] of financing) await tradeStarterItem(page, itemId, 'sell')
    if (alsoBuyAxe) await tradeStarterItem(page, 'stone_axe', 'buy')
    await tradeStarterItem(page, tool, 'buy')
    await equipStarterItem(page, tool)
}

/** Share one purchased kit in the finite city, including when a scenario runs alone. */
export async function equipStarterBow(page: Page, world: WorldSnapshot): Promise<void> {
    const bow = world.items.find((item) => item.itemId === 'old_bow')
    const arrows = world.items.find(
        (item) => item.itemId === 'wooden_arrow' && (item.quantity ?? 1) >= 3
    )
    if (bow && arrows) {
        for (const item of [bow, arrows]) {
            const result = await page.evaluate(async (item) => {
                const api = window.__ratataTest!
                const route = await api.navigate(item.position, {
                    tolerance: 16,
                    timeoutMs: 30_000,
                })
                if (route.status !== 'arrived') return route
                return api.act(
                    { type: 'pickup_item', worldItemId: item.id },
                    { until: { type: 'inventory', itemId: item.itemId, atLeast: 1 } }
                )
            }, item)
            expect(result.status, result.reason).toBe('condition_met')
        }
    } else {
        await buyStarterBow(page, world)
    }
    await equipStarterItem(page, 'old_bow')
}

export async function returnStarterBow(page: Page): Promise<void> {
    await page.evaluate(() =>
        window.__ratataTest!.send({ type: 'equipment_action', action: 'unequip', slot: 'weapon' })
    )
    await expect.poll(() => materialCount(page, 'old_bow')).toBe(1)
    for (const id of ['old_bow', 'wooden_arrow'] as const) {
        await page.evaluate((id) => {
            const api = window.__ratataTest!
            const item = api.getState().player!.inventory.find((entry) => entry.itemId === id)!
            api.send({ type: 'inventory_action', action: 'drop', itemInstanceId: item.instanceId })
        }, id)
        await expect.poll(() => materialCount(page, id)).toBe(0)
    }
}

async function buyStarterBow(page: Page, world: WorldSnapshot): Promise<void> {
    const resources = world.adventure!.resourceNodes
    // At the minimum bid, eleven resources pay for one old bow and ten arrows after tax.
    const brushwood = world.adventure!.market!.rows.find(({ itemId }) => itemId === 'brushwood')!
    const sticks = Math.min(11, brushwood.capacity - brushwood.stock)
    if (sticks) await gatherStarterMaterial(page, resources, 'brushwood', sticks)
    if (sticks < 11) await gatherStarterMaterial(page, resources, 'fiber', 11 - sticks)
    await approachForestMarket(page)
    if (sticks) await tradeStarterItem(page, 'brushwood', 'sell')
    if (sticks < 11) await tradeStarterItem(page, 'fiber', 'sell')
    await tradeStarterItem(page, 'old_bow', 'buy')
    await tradeStarterItem(page, 'wooden_arrow', 'buy')
}

async function equipStarterItem(page: Page, tool: MarketItemId) {
    await page.evaluate((itemId) => {
        const api = window.__ratataTest!
        const item = api.getState().player!.inventory.find((entry) => entry.itemId === itemId)!
        api.send({ type: 'inventory_action', action: 'equip', itemInstanceId: item.instanceId })
    }, tool)
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player?.equipment.weapon?.itemId)
        )
        .toBe(tool)
}

export async function gatherStarterMaterial(
    page: Page,
    resources: readonly AdventureResourceNode[],
    material: 'fiber' | 'brushwood',
    count: number
): Promise<void> {
    const candidates = resources.filter(({ kind, remaining }) => kind === material && remaining > 0)
    let carried = await materialCount(page, material)
    while (carried < count && candidates.length > 0) {
        const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
        const distance = ({ x, y }: AdventureResourceNode['position']) =>
            Math.hypot(position.x - x, position.y - y)
        candidates.sort((a, b) => distance(a.position) - distance(b.position))
        const source = candidates.shift()!
        await page.evaluate(
            async ({ source, carried, count, timeoutMs }) => {
                const api = window.__ratataTest!
                const reached = await api.navigate(source.position, {
                    tolerance: 22,
                    timeoutMs,
                })
                if (reached.status !== 'arrived') return
                const node = api
                    .getState()
                    .snapshot?.adventure?.resourceNodes.find(({ id }) => id === source.id)
                if (!node?.remaining) return
                await api.act(
                    { type: 'auto_action', action: { kind: 'gather', nodeId: node.id } },
                    {
                        until: {
                            type: 'inventory',
                            itemId: node.kind,
                            atLeast: Math.min(count, carried + node.remaining),
                        },
                        timeoutMs: 12_000,
                    }
                )
                api.stop()
            },
            { source, carried, count, timeoutMs: forestNavigationTimeoutMs }
        )
        carried = await materialCount(page, material)
    }
    expect(carried, `Ordinary resource collection provides ${material}`).toBeGreaterThanOrEqual(
        count
    )
}

export async function materialCount(page: Page, itemId: MarketItemId): Promise<number> {
    return page.evaluate(
        (id) =>
            window
                .__ratataTest!.getState()
                .player!.inventory.filter(({ itemId }) => itemId === id)
                .reduce((sum, { quantity }) => sum + (quantity ?? 1), 0),
        itemId
    )
}

export async function tradeStarterItem(
    page: Page,
    itemId: MarketItemId,
    side: 'sell' | 'buy',
    amount = Infinity
): Promise<void> {
    const before = await page.evaluate((itemId) => {
        const state = window.__ratataTest!.getState()
        const adventure = state.snapshot!.adventure!
        const row = adventure.market!.rows.find((entry) => entry.itemId === itemId)!
        const carried = state
            .player!.inventory.filter((item) => item.itemId === itemId)
            .reduce((total, item) => total + (item.quantity ?? 1), 0)
        return { row, carried, gold: adventure.gold, noticeId: adventure.noticeId ?? -1 }
    }, itemId)
    const quantity =
        side === 'buy'
            ? (before.row.lotSize ?? 1)
            : Math.min(amount, before.carried, before.row.capacity - before.row.stock)
    if (quantity <= 0) return
    const expectedTotal = quoteMarketTrade(before.row, side, quantity)
    expect(expectedTotal, `${side} quote for ${itemId}`).not.toBeNull()
    if (side === 'buy')
        expect(before.gold, 'Real sale proceeds cover the first tool').toBeGreaterThanOrEqual(
            expectedTotal!
        )
    const traded = await page.evaluate(
        ({ command, after }) =>
            window.__ratataTest!.act(command, { until: { type: 'notice', after } }),
        {
            command: {
                type: 'market_trade',
                npcId: merchantId,
                side,
                itemId,
                quantity,
                expectedTotal: expectedTotal!,
                requestId: `starter-${side}-${itemId}-${before.noticeId}`,
            },
            after: before.noticeId,
        }
    )
    expect(traded.status, traded.reason).toBe('condition_met')
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot?.adventure?.gold))
        .toBe(before.gold + (side === 'sell' ? expectedTotal! : -expectedTotal!))
}
