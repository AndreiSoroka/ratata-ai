import {
    type AdventureResourceNode,
    type PlantTreePreview,
    quoteMarketTrade,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { expect, type Page, test, type TestInfo } from '@playwright/test'

import { dropForestApple, prepareForestAppleDrop } from './forest-apple-helpers'
import {
    approachForestMarket,
    collapseTestControls,
    findForestBranch,
    forestNavigationTimeoutMs,
    returnStarterApple,
} from './forest-work-helpers'
import { captureInitialSnapshot } from './world-navigation'

// Two resource approaches, the shop/merchant/return legs and the planting checks.
const forestScenarioTimeoutMs = 240_000

test('keeps a closer apple from interrupting an active chop or taking the F prompt', async ({
    page,
    browser,
}) => {
    test.setTimeout(forestScenarioTimeoutMs)
    const commands: string[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framesent', ({ payload }) => {
            if (typeof payload === 'string')
                commands.push((JSON.parse(payload) as { type: string }).type)
        })
    })
    const other = await browser.newPage()
    try {
        const prepared = await prepareForestAppleDrop(page, other)
        const { key, apple, chestPosition } = prepared
        await page.locator('canvas[data-game-canvas=true]').focus()
        const hotbar = page.locator('.hotbar')
        await expect(hotbar).toHaveAttribute('data-focused-target-key', key)
        await startChoppingFocusedTree(page)
        await expect
            .poll(() =>
                page.evaluate(() => window.__ratataTest!.getState().player?.control?.action)
            )
            .toMatchObject({
                kind: 'gather',
                nodeId: key.slice('resource:'.length),
            })
        const actionCommands = commands.length
        const droppedId = await dropForestApple(page, other, prepared)
        await expect(hotbar).toHaveAttribute('data-focused-target-key', key)
        const priorLogs = await page.evaluate(
            () => window.__ratataTest!.getState().snapshot!.adventure!.materials.wood
        )
        await page.keyboard.press('KeyF')
        const log = await page.evaluate(
            (priorLogs) =>
                window.__ratataTest!.waitFor(
                    { type: 'inventory', itemId: 'wood', atLeast: priorLogs + 1 },
                    { timeoutMs: 10_000 }
                ),
            priorLogs
        )
        expect(log.status, log.reason).toBe('condition_met')
        await expect(hotbar).toHaveAttribute('data-focused-target-key', key)
        expect(
            commands
                .slice(actionCommands)
                .filter((type) =>
                    [
                        'cancel_control',
                        'auto_action',
                        'movement_mode',
                        'move_input',
                        'pickup_item',
                    ].includes(type)
                )
        ).toEqual([])

        await page.keyboard.press('KeyQ')
        await expect
            .poll(() => page.evaluate(() => window.__ratataTest!.getState().player?.control?.mode))
            .toBe('none')
        await page.keyboard.press('KeyQ')
        await expect(hotbar).toHaveAttribute('data-focused-target-key', `item:${droppedId}`)
        await page.keyboard.press('KeyF')
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .player?.inventory.some(({ instanceId }) => instanceId === id),
                    apple
                )
            )
            .toBe(true)
        await returnStarterApple(page, apple, chestPosition)
    } finally {
        await other.close()
    }
})

for (const mobile of [false, true]) {
    test(`selects planting from any slot with zero saplings and collects a pinned forest source (${mobile ? 'mobile' : 'desktop'})`, async ({
        page,
    }, info) => {
        test.setTimeout(forestScenarioTimeoutMs)
        const initial = captureInitialSnapshot(page)
        const previews: PlantTreePreview[] = []
        page.on('websocket', (socket) =>
            socket.on('framereceived', (frame) => {
                if (typeof frame.payload !== 'string') return
                const message = JSON.parse(frame.payload) as { type?: string }
                if (message.type === 'plant_tree_preview')
                    previews.push(message as PlantTreePreview)
            })
        )
        await page.setViewportSize(
            mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
        )
        await page.goto('/?test=1')
        await page.waitForFunction(() => Boolean(window.__ratataTest))
        await page.evaluate(
            async (name) => window.__ratataTest!.join(name, 'vanguard'),
            `forest-${info.project.name}-${mobile}`
        )
        const canvas = page.locator('canvas[data-game-canvas=true]')
        await expect(canvas).toBeVisible()
        await collapseTestControls(page)
        await verifySaplingBindings(page)
        const source = await findForestBranch(page, initial(), { mobile })
        const navigation = await approachForestSource(page, source)
        expect(navigation.status, JSON.stringify(navigation)).toBe('arrived')
        const result = await page.evaluate(async (nodeId) => {
            const api = window.__ratataTest!
            const before = {
                position: api.getState().player!.position,
                source: api
                    .getState()
                    .snapshot!.adventure!.resourceNodes.find((node) => node.id === nodeId),
                actions: api.observe().targets.find((target) => target.key === `resource:${nodeId}`)
                    ?.actions,
            }
            const action = await api.act(
                { type: 'auto_action', action: { kind: 'gather', nodeId, operation: 'harvest' } },
                { until: { type: 'inventory', itemId: 'brushwood', atLeast: 1 }, timeoutMs: 5_000 }
            )
            const state = api.getState()
            return {
                status: action.status,
                reason: action.reason,
                elapsedMs: action.elapsedMs,
                before,
                after: {
                    position: state.player!.position,
                    control: state.player!.control,
                    inventory: state.player!.inventory,
                    source: state.snapshot!.adventure!.resourceNodes.find(
                        (node) => node.id === nodeId
                    ),
                    noticeId: state.snapshot!.adventure!.noticeId,
                    notice: state.notice,
                },
            }
        }, source.id)
        expect(result.status, JSON.stringify(result)).toBe('condition_met')
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot!.adventure!.resourceNodes.find((node) => node.id === id)
                            ?.phase,
                    source.id
                )
            )
            .toBe('removed')
        await expect
            .poll(() => page.evaluate(() => window.__ratataTest!.getState().player?.control?.mode))
            .toBe('none')
        await verifyPlantingForChromium(page, info, source, initial(), previews)
        await page.screenshot({
            path: info.outputPath(`forest-${mobile ? 'mobile' : 'desktop'}.png`),
        })
    })
}

async function verifyPlantingForChromium(
    page: Page,
    info: TestInfo,
    source: AdventureResourceNode,
    initial: WorldSnapshot | undefined,
    previews: PlantTreePreview[]
): Promise<void> {
    if (info.project.name !== 'chromium') return
    const secondBranch = await findForestBranch(page, initial, { harvestedId: source.id })
    await acquireSecondBrushwood(page, secondBranch)
    await acquireSapling(page)
    const back = await page.evaluate(
        ({ position, timeoutMs }) => window.__ratataTest!.navigate(position, { timeoutMs }),
        { position: source.position, timeoutMs: forestNavigationTimeoutMs }
    )
    expect(back.status, JSON.stringify(back)).toBe('arrived')
    await plantAndCancel(page, 4, previews)
}

async function acquireSapling(page: Page): Promise<void> {
    await approachForestMarket(page)
    const brushwood = await page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .snapshot!.adventure!.market!.rows.find((row) => row.itemId === 'brushwood')!
    )
    const price = quoteMarketTrade(brushwood, 'sell', 2)
    expect(price).not.toBeNull()
    const result = await page.evaluate(async (price) => {
        const api = window.__ratataTest!
        const before = api.getState().snapshot!.adventure!.gold
        const receipt = api.getState().snapshot!.adventure!.noticeId ?? -1
        await api.act(
            {
                type: 'market_trade',
                npcId: 'npc_merchant_1',
                side: 'sell',
                itemId: 'brushwood',
                quantity: 2,
                expectedTotal: price!,
                requestId: 'forest-sell-brushwood',
            },
            { until: { type: 'notice', after: receipt } }
        )
        return {
            before,
            after: api.getState().snapshot!.adventure!.gold,
            notice: api.getState().notice,
        }
    }, price)
    expect(result.after - result.before, result.notice ?? 'No sale receipt').toBe(price)
    const bought = await page.evaluate(async () => {
        const api = window.__ratataTest!
        const price = api
            .getState()
            .snapshot!.adventure!.market!.rows.find((row) => row.itemId === 'sapling')!.buyPrice!
        return (
            await api.act(
                {
                    type: 'market_trade',
                    npcId: 'npc_merchant_1',
                    side: 'buy',
                    itemId: 'sapling',
                    quantity: 1,
                    expectedTotal: price,
                    requestId: 'forest-buy-sapling',
                },
                { until: { type: 'inventory', itemId: 'sapling', atLeast: 1 } }
            )
        ).status
    })
    expect(bought).toBe('condition_met')
}

async function plantAndCancel(
    page: Page,
    slot: number,
    previews: PlantTreePreview[]
): Promise<void> {
    const canvas = page.locator('canvas[data-game-canvas=true]')
    await canvas.focus()
    const initialPreviewCount = previews.length
    await page.keyboard.press(`Digit${slot}`)
    await expect.poll(() => previews.length).toBeGreaterThan(initialPreviewCount)
    const hint = page.getByRole('region', { name: 'Посадка дерева' })
    await expect(hint).toBeVisible()
    const chosen = await findPlot(page, previews)
    await hint.getByRole('button', { name: 'Посадить · F / Enter' }).click()
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player?.control?.action?.kind)
        )
        .toBe('plant_tree')
    await page.keyboard.press('Escape')
    await expect(hint).toHaveCount(0)
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().player?.control?.mode))
        .toBe('none')
    const cancelled = await page.evaluate(() => window.__ratataTest!.getState().player!)
    expect(cancelled.inventory.filter((item) => item.itemId === 'sapling')).toHaveLength(1)
    expect(cancelled.resources.energy.kind).toBe('percent')
    await canvas.focus()
    const repeatedPreviewCount = previews.length
    await page.keyboard.press(`Digit${slot}`)
    await expect.poll(() => previews.length).toBeGreaterThan(repeatedPreviewCount)
    await selectPlot(page, chosen, previews)
    await expect(hint).toHaveClass(/available/)
    await hint.getByRole('button', { name: 'Посадить · F / Enter' }).click()
    await expect
        .poll(
            () =>
                page.evaluate(() =>
                    window
                        .__ratataTest!.getState()
                        .player?.inventory.some((item) => item.itemId === 'sapling')
                ),
            { timeout: 15_000 }
        )
        .toBe(false)
    await expect(hint).toHaveCount(0)
    const planted = await page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .snapshot!.adventure!.resourceNodes.filter((node) => node.phase === 'growing')
    )
    expect(
        planted.some(
            (node) => Math.hypot(node.position.x - chosen!.x, node.position.y - chosen!.y) < 24
        )
    ).toBe(true)
    await expect(page.locator('.hotbar-slot').nth(slot - 1)).toContainText('0')
}

async function findPlot(
    page: Page,
    previews: PlantTreePreview[]
): Promise<{ x: number; y: number }> {
    const state = await page.evaluate(() => window.__ratataTest!.getState())
    const origin = state.player!.position
    const { tileWidth: width, tileHeight: height } = state.snapshot!.location!.map
    const offsets = [-144, -112, -80, 0, 80, 112, 144]
    // Earlier cases consume finite shared sources, so the next source can be beside dense buildings.
    // Keep the small fast search, then inspect a denser surrounding ring through normal previews.
    const searchOffsets = [offsets, Array.from({ length: 17 }, (_, index) => (index - 8) * 32)]
    const inspected = new Set<string>()
    for (const choices of searchOffsets)
        for (const dy of choices)
            for (const dx of choices) {
                if (Math.hypot(dx, dy) < 100) continue
                const candidate = {
                    x: Math.floor((origin.x + dx) / width) * width + width / 2,
                    y: Math.floor((origin.y + dy) / height) * height + height / 2,
                }
                const key = `${candidate.x},${candidate.y}`
                if (inspected.has(key)) continue
                inspected.add(key)
                await selectPlot(page, candidate, previews)
                if (previews.at(-1)!.available) {
                    if (choices !== offsets)
                        await test.info().attach('expanded-planting-search', {
                            body: JSON.stringify({ origin, candidate, inspected: inspected.size }),
                            contentType: 'application/json',
                        })
                    return candidate
                }
            }
    throw new Error(
        `No valid distant planting plot found: ${JSON.stringify({ origin, inspected: inspected.size, last: previews.at(-1) })}`
    )
}
async function selectPlot(
    page: Page,
    position: { x: number; y: number },
    previews: PlantTreePreview[]
): Promise<void> {
    const current = previews.at(-1)!.position
    const dimensions = await page.evaluate(
        () => window.__ratataTest!.getState().snapshot!.location!.map
    )
    const dx = Math.round((position.x - current.x) / dimensions.tileWidth)
    const dy = Math.round((position.y - current.y) / dimensions.tileHeight)
    for (let step = 0; step < Math.abs(dx); step += 1)
        await page.keyboard.press(dx < 0 ? 'ArrowLeft' : 'ArrowRight')
    for (let step = 0; step < Math.abs(dy); step += 1)
        await page.keyboard.press(dy < 0 ? 'ArrowUp' : 'ArrowDown')
    await expect.poll(() => previews.at(-1)?.position).toEqual(position)
}

async function verifySaplingBindings(page: Page): Promise<void> {
    const canvas = page.locator('canvas[data-game-canvas=true]')
    for (const slot of [1, 4]) {
        await canvas.focus()
        await page.keyboard.press(`Shift+Digit${slot}`)
        const picker = page.getByRole('dialog', { name: `Назначить слот ${slot}` })
        await picker.getByRole('button', { name: 'Саженец · 0', exact: true }).click()
        await page.keyboard.press(`Digit${slot}`)
        const hint = page.getByRole('region', { name: 'Посадка дерева' })
        await expect(hint).toBeVisible()
        await expect(hint).toHaveCSS('position', 'absolute')
        await expect(hint.getByRole('status')).not.toHaveText('Проверяем участок…')
        await hint.getByRole('button', { name: 'Посадить · F / Enter' }).click()
        await expect(hint).toBeVisible()
        expect(
            await page.evaluate(() => window.__ratataTest!.getState().player?.control?.action?.kind)
        ).not.toBe('plant_tree')
        await page.keyboard.press('Escape')
        await expect(hint).toHaveCount(0)
        await expect(page.locator('.game-menu')).toHaveCount(0)
        await expect(page.locator('.hotbar-slot').nth(slot - 1)).toContainText('0')
    }
}

async function acquireSecondBrushwood(page: Page, source: AdventureResourceNode): Promise<void> {
    const approach = await approachForestSource(page, source)
    expect(approach.status, JSON.stringify(approach)).toBe('arrived')
    const gathered = await page.evaluate(async (sourceId) => {
        const api = window.__ratataTest!
        const before = {
            position: api.getState().player!.position,
            source: api
                .getState()
                .snapshot!.adventure!.resourceNodes.find((node) => node.id === sourceId),
            actions: api.observe().targets.find((target) => target.key === `resource:${sourceId}`)
                ?.actions,
        }
        const action = await api.act(
            { type: 'auto_action', action: { kind: 'gather', nodeId: sourceId } },
            { until: { type: 'inventory', itemId: 'brushwood', atLeast: 2 } }
        )
        const state = api.getState()
        return {
            status: action.status,
            reason: action.reason,
            elapsedMs: action.elapsedMs,
            before,
            after: {
                position: state.player!.position,
                control: state.player!.control,
                inventory: state.player!.inventory,
                source: state.snapshot!.adventure!.resourceNodes.find(
                    (node) => node.id === sourceId
                ),
                noticeId: state.snapshot!.adventure!.noticeId,
                notice: state.notice,
            },
        }
    }, source.id)
    expect(gathered.status, JSON.stringify(gathered)).toBe('condition_met')
}

async function approachForestSource(page: Page, source: AdventureResourceNode) {
    return page.evaluate(
        async ({ source, timeoutMs }) => {
            const api = window.__ratataTest!
            const start = api.getState().player!.position
            const samples: unknown[] = []
            const timer = setInterval(() => {
                const player = api.getState().player
                samples.push({
                    position: player?.position,
                    nextPoint: player?.path[0],
                    destination: player?.path.at(-1),
                    remainingPoints: player?.path.length,
                    control: player?.control,
                })
            }, 4_000)
            try {
                return {
                    // A detour around a building can briefly put the branch outside the viewport.
                    ...(await api.navigate(source.position, { timeoutMs, tolerance: 12 })),
                    start,
                    samples,
                    source: api
                        .getState()
                        .snapshot?.adventure?.resourceNodes.find((node) => node.id === source.id),
                }
            } finally {
                clearInterval(timer)
            }
        },
        { source, timeoutMs: forestNavigationTimeoutMs }
    )
}

async function startChoppingFocusedTree(page: Page): Promise<void> {
    await page.keyboard.press('KeyF')
    const action = page.getByRole('menuitem', { name: /Рубить яблоню|древесину/iu })
    if (await action.isVisible()) await action.click()
}
