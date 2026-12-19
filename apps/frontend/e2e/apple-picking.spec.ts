import type {
    AdventureResourceNode,
    ClientMessage,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { currentMap, expectViewportFor, mapObjects, property } from './dungeon-navigation'
import { collapseTestControls } from './forest-work-helpers'
import { joinSocial } from './social-helpers'

test.use({ hasTouch: true })

test('picks shared crops by keyboard, mouse and touch without felling the trees', async ({
    page,
}) => {
    test.setTimeout(150_000)
    const commands = observeCommands(page)
    await joinSocial(page, 'Apple picker')
    await collapseTestControls(page)
    const journey = await page.evaluate(() =>
        window.__ratataTest!.travel('west', { timeoutMs: 35_000 })
    )
    expect(journey.status, journey.reason).toBe('arrived')
    await expectViewportFor(page, journey.locationId!)

    await test.step('keyboard', async () => {
        const tree = await pickCrop(page, commands, async ({ id }) => {
            await openTreeMenu(page, id)
            await expect(page.getByRole('menuitem', { name: /Собрать яблоки/ })).toBeFocused()
            await page.keyboard.press('KeyF')
        })
        await openTreeMenu(page, tree.id)
        await expect(
            page.getByRole('menuitem', { name: /Яблоки созреют через \d+:\d\d/ })
        ).toBeDisabled()
        await expect(page.getByRole('menuitem', { name: 'Рубить яблоню' })).toBeVisible()
        await page.keyboard.press('Escape')
    })

    await test.step('mouse', async () => {
        await pickCrop(page, commands, async (tree) => {
            const point = await treePoint(page, tree)
            await page.mouse.click(point.x, point.y)
        })
    })

    await test.step('touch', async () => {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate(() => window.__ratataGameDebug?.setCameraZoom?.(1))
        await pickCrop(page, commands, async (tree) => {
            const point = await treePoint(page, tree)
            await page.touchscreen.tap(point.x, point.y)
        })
    })
})

function observeCommands(page: Page) {
    const commands: ClientMessage[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framesent', ({ payload }) => {
            const command = JSON.parse(String(payload)) as ClientMessage
            if (command.type === 'auto_action' || command.type === 'move_to') commands.push(command)
        })
    })
    return commands
}

async function treePoint(page: Page, tree: AdventureResourceNode) {
    return page.evaluate(async ({ x, y, width, height }) => {
        const api = window.__ratataTest!
        const center = { x: x + width / 2, y: y + height / 2 }
        let last = api.worldToPage(center)
        let stable = 0
        const deadline = performance.now() + 5000
        // Camera interpolation may continue after the server has stopped the walk.
        while (performance.now() < deadline) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
            const point = api.worldToPage(center)
            const stopped = api.getState().player!.path.length === 0
            stable =
                stopped && point && last && Math.hypot(point.x - last.x, point.y - last.y) < 0.25
                    ? stable + 1
                    : 0
            last = point
            if (
                stable >= 4 &&
                point &&
                document
                    .elementFromPoint(point.x, point.y)
                    ?.matches('canvas[data-game-canvas=true]')
            )
                return point
        }
        throw new Error(`Tree outside stable canvas area: ${JSON.stringify({ center, last })}`)
    }, tree.bounds!)
}

async function pickCrop(
    page: Page,
    commands: ClientMessage[],
    perform: (tree: AdventureResourceNode) => Promise<void>
) {
    const tree = await approachAppleTree(page)
    const before = await appleStacks(page)
    const total = before.reduce((sum, quantity) => sum + quantity, 0) + tree.appleHarvest!.quantity
    const first = commands.length
    await perform(tree)
    await expect
        .poll(() => commands.slice(first))
        .toContainEqual({
            type: 'auto_action',
            action: { kind: 'gather', nodeId: tree.id, operation: 'pick_apples' },
        })
    await expect.poll(() => appleStacks(page)).toEqual(total <= 5 ? [total] : [5, total - 5])
    const after = await page.evaluate((id) => {
        const state = window.__ratataTest!.getState()
        const node = state.snapshot!.adventure!.resourceNodes.find((n) => n.id === id)!
        return {
            fruit: node.appleHarvest!.quantity,
            ms: node.appleHarvest!.readyAt - state.snapshot!.serverTime,
            timber: node.remaining,
            mode: state.player!.control?.mode,
        }
    }, tree.id)
    expect(after).toMatchObject({ fruit: 0, timber: tree.remaining, mode: 'none' })
    expect(after.ms).toBeGreaterThan(590_000)
    expect(after.ms).toBeLessThanOrEqual(600_000)
    return tree
}

function appleStacks(page: Page) {
    return page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .player!.inventory.filter((item) => item.itemId === 'food')
            .map((item) => item.quantity ?? 1)
    )
}

async function openTreeMenu(page: Page, id: string) {
    await page.locator('canvas[data-game-canvas=true]').focus()
    const hotbar = page.locator('.hotbar')
    const limit = await page.evaluate(() => window.__ratataTest!.observe().targets.length + 1)
    for (let i = 0; i < limit; i++) {
        if ((await hotbar.getAttribute('data-selected-target-key')) === `resource:${id}`) break
        await page.keyboard.press('Tab')
    }
    await expect(hotbar).toHaveAttribute('data-selected-target-key', `resource:${id}`)
    await page.keyboard.press('KeyF')
}

async function approachAppleTree(page: Page) {
    // When crossing a map edge the first snapshot can still have the previous viewport.
    // Use the walkable tiles by each trunk as waypoints and check live fruit after arrival.
    const map = await currentMap(page)
    const collision = map.layers.find((layer) => layer.name === 'Collision')!.data!
    const candidates = mapObjects(map, 'Harvest sources')
        .filter(
            (tree) =>
                property(tree, 'treeProfile') === 'apple' && property(tree, 'treeSize') === 'adult'
        )
        .map((tree) => {
            const { x, y, width, height } = tree as typeof tree & WorldObjectBounds
            const points = [
                { x: x + width / 2, y: y + height + 24 },
                { x: x + width / 2, y: y - 24 },
                { x: x + width + 24, y: y + height / 2 + 8 },
                { x: x - 24, y: y + height / 2 + 8 },
            ].filter(
                (p) =>
                    !collision[
                        Math.floor(p.y / map.tileheight) * map.width +
                            Math.floor(p.x / map.tilewidth)
                    ]
            )
            return { id: String(property(tree, 'sourceId')), points }
        })
        .filter(({ points }) => points.length > 0)

    return page.evaluate(async (trees) => {
        const api = window.__ratataTest!
        const { player } = api.getState()
        const distance = ({ x, y }: { x: number; y: number }) =>
            Math.hypot(player!.position.x - x, player!.position.y - y)
        for (const tree of trees) tree.points.sort((a, b) => distance(a) - distance(b))
        trees.sort((a, b) => distance(a.points[0]!) - distance(b.points[0]!))
        const attempts = []
        for (const { id, points } of trees.slice(0, 8)) {
            const live = () =>
                api.getState().snapshot?.adventure?.resourceNodes.find((n) => n.id === id)
            if (live()?.appleHarvest?.quantity === 0) continue
            const arrived = await api.navigate(points[0]!, { tolerance: 6, timeoutMs: 8_000 })
            await api.waitFor({ type: 'tick', after: api.getState().snapshot!.tick + 1 })
            const tree = live()
            const target = api.observe().targets.find((t) => t.key === `resource:${id}`)
            const point =
                tree?.bounds &&
                api.worldToPage({ x: tree.position.x, y: tree.bounds.y + tree.bounds.height / 2 })
            if (
                tree &&
                target?.actions.some((a) => a.id === `pick-apples:${id}`) &&
                point &&
                document
                    .elementFromPoint(point.x, point.y)
                    ?.matches('canvas[data-game-canvas=true]')
            ) {
                return tree
            }
            attempts.push({
                id,
                status: arrived.status,
                reason: arrived.reason,
                actions: target?.actions,
                point,
            })
        }
        throw new Error(
            `No reachable ripe tree: ${JSON.stringify({ position: player?.position, attempts })}`
        )
    }, candidates)
}
