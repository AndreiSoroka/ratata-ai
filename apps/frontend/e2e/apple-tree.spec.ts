import type { GameEventPayload, ServerMessage } from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

import { joinSocial } from './social-helpers'
import { captureInitialSnapshot, walkTo } from './world-navigation'
import { selectWorldTarget } from './world-target-ui'

test('shakes one ripe city apple from the selected tree and picks up the same fruit', async ({
    page,
}) => {
    test.setTimeout(110_000)
    const receipts: GameEventPayload[] = []
    page.on('websocket', (socket) =>
        socket.on('framereceived', ({ payload }) => {
            const msg = JSON.parse(String(payload)) as ServerMessage
            if (msg.type === 'event' && msg.event.kind === 'apple_shake') receipts.push(msg.event)
        })
    )
    const world = captureInitialSnapshot(page)
    const localId = await joinSocial(page, 'Сборщик яблок')
    const initial = world()!
    const start = initial.characters.find((actor) => actor.id === localId)!.position
    const tree = initial
        .adventure!.resourceNodes.filter(
            (node) =>
                node.bounds &&
                node.treeProfile === 'apple' &&
                (node.appleHarvest?.quantity ?? 0) > 0 &&
                !node.treeLog
        )
        .sort(
            (a, b) =>
                Math.hypot(a.position.x - start.x, a.position.y - start.y) -
                Math.hypot(b.position.x - start.x, b.position.y - start.y)
        )[0]!
    expect(tree).toBeDefined()
    const { x, y, width, height } = tree.bounds!
    await walkTo(page, { x: x + width / 2, y: y + height + 14 }, 8)
    const before = await page.evaluate(
        (id) =>
            window
                .__ratataTest!.getState()
                .snapshot?.adventure?.resourceNodes.find((n) => n.id === id),
        tree.id
    )
    expect(before?.appleHarvest?.quantity).toBeGreaterThan(0)
    await selectWorldTarget(page, `resource:${tree.id}`)
    await page.keyboard.press('KeyF')
    await page.getByRole('menuitem', { name: 'Потрясти яблоню' }).click()
    await expect
        .poll(() =>
            page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.adventure?.resourceNodes.find((n) => n.id === id),
                tree.id
            )
        )
        .toMatchObject({
            appleHarvest: { quantity: before!.appleHarvest!.quantity - 1 },
            remaining: before!.remaining,
            phase: 'ready',
        })
    await expect
        .poll(() => receipts.find((r) => r.actorId === localId && r.nodeId === tree.id))
        .toBeDefined()
    const { worldItemId, itemInstanceId } = receipts.find(
        (r) => r.actorId === localId && r.nodeId === tree.id
    )!
    await expect
        .poll(() =>
            page.evaluate(
                ({ worldItemId, itemInstanceId }) => {
                    const api = window.__ratataTest!
                    if (
                        api
                            .getState()
                            .player!.inventory.some((i) => i.instanceId === itemInstanceId)
                    )
                        return true
                    api.send({ type: 'pickup_item', worldItemId })
                    return false
                },
                { worldItemId: worldItemId!, itemInstanceId: itemInstanceId! }
            )
        )
        .toBe(true)
})
