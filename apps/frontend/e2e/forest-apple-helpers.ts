import type { Vector2, WorldSnapshot } from '@my-game-ratata/contracts'
import { errors, expect, type Page } from '@playwright/test'

import { borrowStarterApple, buyTestAxe, collapseTestControls } from './forest-work-helpers'
import { joinSocial } from './social-helpers'
import { captureInitialSnapshot } from './world-navigation'

const facingAxes = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
}

export async function prepareForestAppleDrop(page: Page, other: Page) {
    const initial = captureInitialSnapshot(page)
    await page.bringToFront()
    await joinSocial(page, 'Apple grove woodcutter')
    await collapseTestControls(page)
    await buyTestAxe(page, initial())
    const helperInitial = captureInitialSnapshot(other)
    await other.bringToFront()
    const helperId = await joinSocial(other, 'Apple grove helper')
    const { instanceId: apple, position: chestPosition } = await borrowStarterApple(
        other,
        helperInitial()
    )
    const sample = await dropTestApple(other, apple)
    await takeLooseApple(other, sample.id)

    const offset = nextDropOffset(sample.id)
    const rejected: Array<{ key: string; staged: boolean; live: unknown }> = []
    for (let attempt = 0; attempt < 3; attempt += 1) {
        await page.bringToFront()
        const { key, position, facing } = await faceTestTree(
            page,
            offset,
            initial(),
            rejected.map(({ key }) => key)
        )
        const axis = facingAxes[facing]
        const target = appleDropDestination(position, axis, offset)
        const staged = await stageAppleCarrier(other, target, axis)
        const live = await readTreeStance(page, key)
        if (
            staged &&
            live.phase === 'ready' &&
            live.remaining >= 2 &&
            live.facing === facing &&
            live.focus === key
        ) {
            return { apple, chestPosition, key, helperId, previousDrop: sample.id }
        }
        rejected.push({ key, staged, live })
    }
    throw new Error(`No live tree facing the cutter after staging: ${JSON.stringify(rejected)}`)
}

function appleDropDestination(position: Vector2, axis: Vector2, offset: Vector2): Vector2 {
    return {
        x: position.x + axis.x * 8 - offset.x,
        y: position.y + axis.y * 8 - offset.y,
    }
}

function nextDropOffset(previousDrop: string): Vector2 {
    // Loose items scatter in eight directions based on the observed drop sequence.
    const angle = (((Number(previousDrop.split('_').at(-1)) + 1) % 8) * Math.PI) / 4
    return { x: Math.cos(angle) * 18, y: Math.sin(angle) * 18 }
}

async function readTreeStance(page: Page, key: string) {
    return page.evaluate((key) => {
        const state = window.__ratataTest!.getState()
        const node = state.snapshot?.adventure?.resourceNodes.find(
            ({ id }) => `resource:${id}` === key
        )
        const { position, facing } = state.player!
        return {
            position,
            facing,
            phase: node?.phase,
            remaining: node?.remaining ?? 0,
            focus: document.querySelector('.hotbar')?.getAttribute('data-focused-target-key'),
        }
    }, key)
}

async function stageAppleCarrier(
    page: Page,
    destination: Vector2,
    axis: Vector2
): Promise<boolean> {
    const map = await page.evaluate(() => window.__ratataTest!.getState().location!.map)
    for (const sideways of [32, -32, 0]) {
        const target = {
            x: Math.max(
                16,
                Math.min(map.worldWidth - 16, destination.x - axis.x * 56 + axis.y * sideways)
            ),
            y: Math.max(
                16,
                Math.min(map.worldHeight - 16, destination.y - axis.y * 56 - axis.x * sideways)
            ),
        }
        await page.evaluate(
            (target) => window.__ratataTest!.send({ type: 'move_to', target }),
            target
        )
        try {
            await page.waitForFunction(
                (target) => {
                    const { position } = window.__ratataTest!.getState().player!
                    return Math.hypot(position.x - target.x, position.y - target.y) <= 8
                },
                target,
                { polling: 100, timeout: 18_000 }
            )
            return true
        } catch (error) {
            if (!(error instanceof errors.TimeoutError)) throw error
        }
    }
    return false
}

export async function dropForestApple(
    page: Page,
    other: Page,
    fixture: Awaited<ReturnType<typeof prepareForestAppleDrop>>
) {
    const { apple, key, helperId } = fixture
    let previousDrop = fixture.previousDrop
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const { position, facing } = await readTreeStance(page, key)
        const destination = appleDropDestination(
            position,
            facingAxes[facing],
            nextDropOffset(previousDrop)
        )
        await moveAppleCarrier(page, other, helperId, destination)
        const dropped = await dropTestApple(other, apple)
        const geometry = await appleContestGeometry(page, key, dropped.id)
        if (attempt < 2 && (!geometry.closer || !geometry.facing || !geometry.reachable)) {
            // The lumberjack can scatter other items while we stage. Aim again
            // from the most recent apple drop, leaving the cutter untouched.
            await takeLooseApple(other, dropped.id)
            previousDrop = dropped.id
            continue
        }
        expect(geometry).toEqual({ closer: true, facing: true, reachable: true })
        return dropped.id
    }
    throw new Error('Could not stage a competing apple drop')
}

async function moveAppleCarrier(page: Page, other: Page, helperId: string, destination: Vector2) {
    await other.evaluate(
        (target) => window.__ratataTest!.send({ type: 'move_to', target }),
        destination
    )
    await expect
        .poll(() =>
            page.evaluate(
                ({ helperId, destination }) => {
                    const helper = window
                        .__ratataTest!.getState()
                        .snapshot?.characters.find(({ id }) => id === helperId)
                    return helper
                        ? Math.hypot(
                              helper.position.x - destination.x,
                              helper.position.y - destination.y
                          )
                        : Infinity
                },
                { helperId, destination }
            )
        )
        .toBeLessThanOrEqual(1.5)
}

async function dropTestApple(page: Page, itemInstanceId: string) {
    const prior = await page.evaluate(async (itemInstanceId) => {
        const api = window.__ratataTest!
        const ids = api.getState().snapshot!.items.map(({ id }) => id)
        await api.act({ type: 'inventory_action', action: 'drop', itemInstanceId })
        return ids
    }, itemInstanceId)
    const item = await page.waitForFunction(
        (prior) =>
            window
                .__ratataTest!.getState()
                .snapshot!.items.find(({ id, itemId }) => itemId === 'food' && !prior.includes(id)),
        prior,
        { polling: 100, timeout: 10_000 }
    )
    return item.jsonValue()
}

async function takeLooseApple(page: Page, worldItemId: string): Promise<void> {
    const result = await page.evaluate(
        (worldItemId) =>
            window.__ratataTest!.act(
                { type: 'pickup_item', worldItemId },
                { until: { type: 'inventory', itemId: 'food', atLeast: 1 } }
            ),
        worldItemId
    )
    expect(result.status, result.reason).toBe('condition_met')
}

async function faceTestTree(
    page: Page,
    offset: Vector2,
    initial: WorldSnapshot | undefined,
    rejected: string[]
) {
    const resources = initial?.adventure?.resourceNodes ?? []
    return page.evaluate(
        async ({ offset, resources, rejected }) => {
            const api = window.__ratataTest!
            const state = api.getState()
            const start = state.player!.position
            const axis =
                Math.abs(offset.x) >= Math.abs(offset.y)
                    ? { x: Math.sign(offset.x), y: 0 }
                    : { x: 0, y: Math.sign(offset.y) }
            const live = state.snapshot?.adventure?.resourceNodes ?? []
            const nodes = new Map([...resources, ...live].map((node) => [node.id, node]))
            const trees = [...nodes.values()]
                .filter(
                    (node) =>
                        node.source === 'tree' &&
                        node.appleHarvest === undefined &&
                        node.phase === 'ready' &&
                        node.remaining >= 2 &&
                        node.bounds !== undefined &&
                        !rejected.includes(`resource:${node.id}`)
                )
                .sort(
                    (a, b) =>
                        Number(b.treeSize === 'adult') - Number(a.treeSize === 'adult') ||
                        Math.hypot(a.position.x - start.x, a.position.y - start.y) -
                            Math.hypot(b.position.x - start.x, b.position.y - start.y)
                )
            const attempts: unknown[] = []
            for (const tree of trees.slice(0, 5)) {
                const bounds = tree.bounds!
                const point = {
                    x: bounds.x + bounds.width / 2 - axis.x * (bounds.width / 2 + 18),
                    y: bounds.y + bounds.height / 2 - axis.y * (bounds.height / 2 + 18),
                }
                // Approach from the same axis while keeping space for the apple outside the trunk.
                const outside = { x: point.x - axis.x * 32, y: point.y - axis.y * 32 }
                const staged = await api.navigate(outside, { timeoutMs: 22_000, tolerance: 6 })
                if (staged.status !== 'arrived') {
                    attempts.push({ tree: tree.id, outside, staged })
                    continue
                }
                const reached = await api.navigate(point, { timeoutMs: 5_000, tolerance: 5 })
                if (reached.status !== 'arrived') {
                    attempts.push({ tree: tree.id, point, reached })
                    continue
                }
                await api.waitFor({ type: 'tick', after: api.getState().snapshot!.tick + 1 })
                const key = `resource:${tree.id}`
                const { facing, position } = api.getState().player!
                const focus = document
                    .querySelector('.hotbar')
                    ?.getAttribute('data-focused-target-key')
                if (focus === key) return { key, facing, position }
                attempts.push({ tree: tree.id, point, position, facing, focus })
            }
            throw new Error(`No tree suitable for a facing drop: ${JSON.stringify(attempts)}`)
        },
        { offset, resources, rejected }
    )
}

async function appleContestGeometry(page: Page, key: string, id: string) {
    const fixture = await page.waitForFunction(
        ({ key, id }) => {
            const observation = window.__ratataTest!.observe()
            const apple = observation.targets.find((target) => target.key === `item:${id}`)
            const tree = observation.targets.find((target) => target.key === key)
            const player = observation.player
            if (!apple || !tree || !player) return
            const dx = apple.position.x - player.position.x
            const dy = apple.position.y - player.position.y
            const forward = { up: -dy, down: dy, left: -dx, right: dx }[player.facing]
            const sideways = Math.abs(player.facing === 'up' || player.facing === 'down' ? dx : dy)
            return {
                closer: apple.distance < tree.distance,
                facing: apple.distance <= 4 || (forward > 0 && sideways <= forward + 1),
                reachable: apple.actions.length > 0,
            }
        },
        { key, id }
    )
    return fixture.jsonValue()
}
