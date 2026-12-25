import {
    ABILITY_DEFINITIONS,
    type ArrowAbilityId,
    type ClientMessage,
    type GameEventPayload,
    isArrowAbility,
    type ServerMessage,
    SHOT_HALF_WIDTH,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { RuntimeSnapshotStream } from '../src/game/runtime/runtimeSnapshotStream'
import { equipStarterBow, returnStarterBow } from './starter-market'
import {
    areaId,
    dummyId,
    dummyState,
    joinTrainingGround,
    navigate,
    pressSlot,
    selectTrainingTarget,
    waitForAttackIdle,
    waitForTrainingFrame,
} from './training-ground-fixture'
import { captureInitialSnapshot } from './world-navigation'
import { selectedWorldTarget } from './world-target-ui'

test('shows the learned prayer radius in the authored training interior without a target', async ({
    page,
}, info) => {
    test.setTimeout(60_000)
    const yard = await joinTrainingGround(page, `prayer-yard-${info.project.name}`, 'cleric')
    const canvas = page.locator('canvas[data-game-canvas=true]')
    await expect(canvas).not.toHaveAttribute('data-training-prayer-radius')
    await navigate(page, yard.inside)
    const prayer = await page.evaluate(
        () => window.__ratataTest!.getState().player!.abilities!.prayer!
    )
    expect(prayer.harm).toBe(false)
    await expect(selectedWorldTarget(page)).toHaveCount(0)
    await expect(canvas).toHaveAttribute('data-training-prayer-radius', String(prayer.radius))
    await page.screenshot({ path: info.outputPath('training-prayer-radius.png') })
    await navigate(page, yard.outside)
    await expect(canvas).not.toHaveAttribute('data-training-prayer-radius')
})

for (const mobile of [false, true]) {
    test(`selects the dummy and approaches for single and repeated blade attacks (${mobile ? 'mobile' : 'desktop'})`, async ({
        page,
    }, info) => {
        test.setTimeout(90_000)
        const starts: GameEventPayload[] = []
        const attackCommands: ClientMessage[] = []
        page.on('websocket', (socket) => {
            if (new URL(socket.url()).pathname !== '/ws') return
            socket.on('framesent', ({ payload }) => {
                if (typeof payload !== 'string') return
                const message = JSON.parse(payload) as ClientMessage
                if (message.type === 'auto_action' && message.action?.kind === 'attack') {
                    attackCommands.push(message)
                }
            })
            socket.on('framereceived', ({ payload }) => {
                if (typeof payload !== 'string') return
                const message = JSON.parse(payload) as ServerMessage
                if (message.type === 'event' && message.event.kind === 'attack') {
                    starts.push(message.event)
                }
            })
        })
        await page.setViewportSize(
            mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
        )
        const yard = await joinTrainingGround(
            page,
            `blade-${info.project.name}-${mobile}-${info.repeatEachIndex}`,
            'vanguard'
        )
        const playerId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId)
        const localAttacks = () => starts.filter((event) => event.actorId === playerId)
        const selected = selectedWorldTarget(page)
        const attack = page.getByRole('button', { name: /^1: Удар ножом/ })
        const playerX = () =>
            page.evaluate(() => window.__ratataTest!.getState().player!.position.x)

        await navigate(page, yard.inside)
        await waitForTrainingFrame(page, yard.inside)
        await expect(selected).toHaveCount(0)
        await activateBlade(page, attack, mobile, 1)
        await expect(selected).toHaveAttribute('data-selected-target-key', `character:${dummyId}`)
        await expect.poll(playerX).toBeGreaterThan(yard.inside.x + 8)
        await expect.poll(() => localAttacks().length).toBe(1)
        await waitForAttackIdle(page)
        expect(localAttacks().map((event) => event.targetId)).toEqual([dummyId])

        await page.keyboard.press('Escape')
        await expect(selected).toHaveCount(0)
        await navigate(page, yard.inside)
        await waitForTrainingFrame(page, yard.inside)
        await activateBlade(page, attack, mobile, 3)
        await expect(selected).toHaveAttribute('data-selected-target-key', `character:${dummyId}`)
        await expect(attack).toHaveAttribute('aria-pressed', 'true')
        await expect(attack.getByLabel('Автоповтор')).toBeVisible()
        await expect
            .poll(() => attackCommands)
            .toEqual([
                { type: 'auto_action', action: { kind: 'attack', targetId: dummyId, once: true } },
                { type: 'auto_action', action: { kind: 'attack', targetId: dummyId, once: true } },
                { type: 'auto_action', action: { kind: 'attack', targetId: dummyId } },
            ])
        await expect.poll(playerX).toBeGreaterThan(yard.inside.x + 8)
        await expect.poll(() => localAttacks().length).toBeGreaterThanOrEqual(3)
        await expect(page.getByText('Повтор: действие выполняется', { exact: true })).toHaveCount(0)

        await activateBlade(page, attack, mobile, 1)
        await expect(attack).toHaveAttribute('aria-pressed', 'true')
        await page.keyboard.press('Escape')
        await expect(attack).toHaveAttribute('aria-pressed', 'false')
        await page.waitForFunction(
            () => window.__ratataTest!.getState().player?.control?.mode === 'none'
        )
        const countAfterCancel = localAttacks().length
        await waitForAttackIdle(page)
        expect(localAttacks().map((event) => event.targetId)).toEqual(
            Array.from({ length: countAfterCancel }, () => dummyId)
        )
        await navigate(page, yard.outside)
    })
}

for (const mobile of [false, true]) {
    test(`trains with ordinary attacks and clears guides outside the pen (${mobile ? 'mobile' : 'desktop'})`, async ({
        page,
    }, info) => {
        test.setTimeout(240_000)
        const initialSnapshot = captureInitialSnapshot(page)
        const { hits, arrowPhases, socketUrl } = recordTrainingShots(page)
        await page.setViewportSize(
            mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
        )
        const name = `yard-${info.project.name}-${Number(mobile)}-${info.repeatEachIndex}`
        const yard = await joinTrainingGround(page, name)
        const playerId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId)
        const canvas = page.locator('canvas[data-game-canvas=true]')
        await expect(page.getByRole('button', { name: /^2: Быстрый выстрел/ })).toBeVisible()
        await expect(page.getByRole('button', { name: /^3: Снайперский выстрел/ })).toBeVisible()
        await expect(canvas).not.toHaveAttribute('data-training-guides')
        await navigate(page, yard.closeDiagonal)
        await expect(canvas).toHaveAttribute('data-training-guides', areaId)
        await canvas.focus()
        await selectTrainingTarget(page)
        await expect(selectedWorldTarget(page)).toHaveAttribute(
            'data-selected-target-key',
            `character:${dummyId}`
        )
        const before = await dummyState(page)
        await expectCloseQuickShot(page, playerId, arrowPhases, hits, before.position)
        expect(await dummyState(page)).toEqual(before)
        await page.keyboard.press('Escape')
        await equipStarterBow(page, initialSnapshot()!)
        await navigate(page, yard.closeDiagonal)
        await canvas.focus()
        await selectTrainingTarget(page)
        await page.getByRole('button', { name: /^3: Снайперский выстрел/ }).click()
        await expectArrowHit(playerId, 'sniper_shot', arrowPhases, hits)
        await waitForAttackIdle(page)
        expect(await dummyState(page)).toEqual(before)
        await page.screenshot({ path: info.outputPath('training-inside.png') })
        await page.screenshot({ path: `/tmp/ratata-training-${mobile ? 'mobile' : 'desktop'}.png` })

        await expectForwardSniperHit(page, playerId, arrowPhases, hits, yard)
        expect(await dummyState(page)).toEqual(before)

        await navigate(page, yard.outside)
        await expect(canvas).not.toHaveAttribute('data-training-guides')
        // Keep the target inside the observer's camera interest area on narrow screens.
        expect(await page.evaluate(() => window.__ratataGameDebug?.setCameraZoom?.(1))).toBe(true)
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot!.characters.some((actor) => actor.id === id),
                    dummyId
                )
            )
            .toBe(true)
        // Navigation accepts a one-pixel tolerance. Check that the observer
        // stays at the actual arrival point while the guest shoots.
        const arrived = await playerPosition(page)
        expect(
            Math.hypot(arrived.x - yard.outside.x, arrived.y - yard.outside.y)
        ).toBeLessThanOrEqual(1)
        const outsideHit = hits.length
        // A second ranger connects and walks through the same validated socket
        // commands. Its shot is observed from outside without opening another
        // WebGL page or changing either character's authoritative state.
        const guest = await shootAsGuest(socketUrl(), `${name}-g`, yard.closeDiagonal)
        expect(guest.amount).toBeGreaterThan(0)
        await expect
            .poll(() => hits.slice(outsideHit).some((hit) => hit.actorId === guest.actorId))
            .toBe(true)
        const observedGuest = hits.slice(outsideHit).find((hit) => hit.actorId === guest.actorId)
        expect(observedGuest).not.toHaveProperty('amount')
        expect(await dummyState(page)).toEqual(before)
        expect(await playerPosition(page)).toEqual(arrived)
        await expect(canvas).not.toHaveAttribute('data-training-guides')
        await page.screenshot({ path: info.outputPath('training-outside.png') })

        // Starting outside is allowed: ordinary auto-shot approaches through
        // the opening until shared range/LOS rules permit a hit.
        const resumedHit = hits.length
        await page.evaluate(
            (targetId) =>
                window.__ratataTest!.send({
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'shot', targetId },
                }),
            dummyId
        )
        await expect.poll(() => hits.length).toBeGreaterThan(resumedHit)
        expect(hits[resumedHit]?.amount).toBeGreaterThan(0)
        await expect(canvas).toHaveAttribute('data-training-guides', areaId)
        await page.evaluate(() => window.__ratataTest!.send({ type: 'cancel_control' }))
        const identity = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId)
        await page.reload()
        await page.waitForFunction(() => window.__ratataTest?.getState().mapReady)
        expect(await page.evaluate(() => window.__ratataTest!.getState().localPlayerId)).toBe(
            identity
        )
        await expect(canvas).toHaveAttribute('data-training-guides', areaId)

        await waitForAttackIdle(page)
        await returnStarterBow(page)
        const departure = await page.evaluate(() =>
            window.__ratataTest!.travel('east', { timeoutMs: 30_000 })
        )
        expect(departure, JSON.stringify(departure)).toMatchObject({
            status: 'arrived',
            locationId: 'map-3-2',
        })
        await expect(canvas).not.toHaveAttribute('data-training-guides')
        expect(await page.evaluate(() => window.__ratataTest!.getState().player!.alive)).toBe(true)
    })
}

async function expectForwardSniperHit(
    page: Page,
    playerId: string | undefined,
    phases: GameEventPayload[],
    hits: GameEventPayload[],
    yard: { outside: Vector2; inside: Vector2 }
): Promise<void> {
    await page.keyboard.press('Escape')
    await navigate(page, yard.outside)
    await navigate(page, yard.inside)
    await waitForTrainingFrame(page, yard.inside)
    await expect(selectedWorldTarget(page)).toHaveCount(0)
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().player!.facing))
        .toBe('right')
    const previousPhases = phases.length
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('Digit3')
    await expectArrowHit(playerId, 'sniper_shot', phases, hits, { after: previousPhases })
    await waitForAttackIdle(page)
}

async function playerPosition(page: Page) {
    return page.evaluate(() => window.__ratataTest!.getState().player!.position)
}

function recordTrainingShots(page: Page) {
    const hits: GameEventPayload[] = []
    const arrowPhases: GameEventPayload[] = []
    let socketUrl = ''
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws' || socketUrl) return
        socketUrl = socket.url()
        socket.on('framereceived', (frame) => {
            if (typeof frame.payload !== 'string') return
            const message = JSON.parse(frame.payload) as {
                type: string
                event?: GameEventPayload
            }
            if (
                message.type === 'event' &&
                message.event?.kind === 'damage' &&
                message.event.targetId === dummyId
            )
                hits.push(message.event)
            if (
                message.type === 'event' &&
                message.event?.kind === 'attack' &&
                isArrowAbility(message.event.abilityId)
            )
                arrowPhases.push(message.event)
        })
    })
    return { hits, arrowPhases, socketUrl: () => socketUrl }
}

async function expectCloseQuickShot(
    page: Page,
    playerId: string | undefined,
    phases: GameEventPayload[],
    hits: GameEventPayload[],
    targetPosition: Vector2
): Promise<void> {
    const origin = await playerPosition(page)
    expect(Math.abs(targetPosition.x - origin.x)).toBeGreaterThan(SHOT_HALF_WIDTH)
    expect(Math.abs(targetPosition.y - origin.y)).toBeGreaterThan(SHOT_HALF_WIDTH)
    await page.keyboard.press('Digit2')
    const quickHit = await expectArrowHit(playerId, 'shot', phases, hits)
    expect(quickHit?.hitQuality).toMatch(/weak|normal|strong|critical/)
    expect(
        phases.find((event) => event.actionId === quickHit?.actionId && event.phase === 'completed')
    ).toMatchObject({ projectile: { origin, endpoint: targetPosition, ammunition: 'pebble' } })
    await waitForAttackIdle(page)
    expect(await playerPosition(page)).toEqual(origin)
}

async function expectArrowHit(
    playerId: string | undefined,
    abilityId: ArrowAbilityId,
    phases: GameEventPayload[],
    hits: GameEventPayload[],
    forward?: { after: number }
): Promise<GameEventPayload | undefined> {
    const localPhases = () =>
        phases
            .slice(forward?.after ?? 0)
            .filter((event) => event.actorId === playerId && event.abilityId === abilityId)
    await expect
        .poll(() => localPhases().map((event) => event.phase))
        .toEqual(['started', 'completed'])
    const [started, completed] = localPhases()
    expect(started).toMatchObject({
        actionId: expect.any(String),
        durationMs: ABILITY_DEFINITIONS[abilityId].windupMs,
    })
    if (forward) expect(started).not.toHaveProperty('targetId')
    else expect(started?.targetId).toBe(dummyId)
    expect(completed).toMatchObject({ actionId: started!.actionId })
    expect(completed?.projectile).toBeDefined()
    if (abilityId === 'sniper_shot') expect(completed?.projectile?.ammunition).toBe('wooden_arrow')
    const hit = () => hits.find((event) => event.actionId === started?.actionId)
    await expect.poll(() => hit()?.amount).toBeGreaterThan(0)
    return hit()
}

async function activateBlade(
    page: Page,
    attack: Locator,
    pointer: boolean,
    count: 1 | 3
): Promise<void> {
    if (pointer) {
        await attack.click({ clickCount: count })
        return
    }
    const canvas = page.locator('canvas[data-game-canvas=true]')
    if (count === 1) {
        await canvas.focus()
        await page.keyboard.press('Digit1')
        return
    }
    await pressSlot(canvas, '1', count)
}

async function shootAsGuest(url: string, name: string, inside: Vector2) {
    const snapshots = new RuntimeSnapshotStream()
    return new Promise<{
        amount: number | undefined
        actorId: string
    }>((resolve, reject) => {
        const socket = new WebSocket(url)
        let actorId: string | undefined
        let fired = false
        const timeout = setTimeout(() => {
            socket.close()
            reject(new Error('Guest ranger did not reach and hit the dummy'))
        }, 20_000)
        socket.addEventListener('open', () =>
            socket.send(
                JSON.stringify({
                    type: 'join',
                    nickname: name,
                    heroClass: 'ranger',
                })
            )
        )
        socket.addEventListener('message', ({ data }) => {
            const message = JSON.parse(String(data)) as ServerMessage
            if (message.type === 'world_init') {
                actorId = message.playerId
                socket.send(JSON.stringify({ type: 'move_to', target: inside }))
            }
            const receipt =
                message.type === 'world_init'
                    ? snapshots.initialize(message)
                    : message.type === 'snapshot' || message.type === 'snapshot_delta'
                      ? snapshots.receive(message)
                      : undefined
            if (receipt?.kind === 'applied') {
                const actor = receipt.snapshot.characters.find(
                    (candidate) => candidate.id === actorId
                )
                if (
                    !fired &&
                    actor &&
                    Math.hypot(actor.position.x - inside.x, actor.position.y - inside.y) < 1
                ) {
                    fired = true
                    socket.send(
                        JSON.stringify({
                            type: 'use_ability',
                            abilityId: 'shot',
                            targetId: dummyId,
                        })
                    )
                }
            }
            if (
                message.type === 'event' &&
                message.event.kind === 'damage' &&
                message.event.targetId === dummyId &&
                message.event.actorId === actorId &&
                actorId
            ) {
                clearTimeout(timeout)
                resolve({ amount: message.event.amount, actorId })
                socket.close()
            }
        })
    })
}
