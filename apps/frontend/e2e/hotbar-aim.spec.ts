import {
    type ClientMessage,
    type GameEventPayload,
    type ServerMessage,
    SHOT_HALF_WIDTH,
    SPARK_HALF_WIDTH,
} from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

import {
    dummyId,
    dummyState,
    joinTrainingGround,
    navigate,
    pressSlot,
    selectTrainingTarget,
    waitForAttackIdle,
    waitForTrainingFrame,
} from './training-ground-fixture'
import { selectedWorldTarget } from './world-target-ui'

for (const [heroClass, abilityId] of [
    ['arcanist', 'spark'],
    ['ranger', 'shot'],
] as const) {
    test(`approaches with ${abilityId} after selecting an off-axis target behind the player`, async ({
        page,
    }, info) => {
        test.setTimeout(60_000)
        const commands: ClientMessage[] = []
        const events: GameEventPayload[] = []
        page.on('websocket', (socket) => {
            if (new URL(socket.url()).pathname !== '/ws') return
            socket.on('framesent', ({ payload }) => {
                if (typeof payload !== 'string') return
                const message = JSON.parse(payload) as ClientMessage
                if (message.type === 'auto_action' || message.type === 'use_ability')
                    commands.push(message)
            })
            socket.on('framereceived', ({ payload }) => {
                if (typeof payload !== 'string') return
                const message = JSON.parse(payload) as ServerMessage
                if (message.type === 'event' && message.event.abilityId === abilityId)
                    events.push(message.event)
            })
        })
        const yard = await joinTrainingGround(
            page,
            `aim-${abilityId}-${info.repeatEachIndex}`,
            heroClass
        )
        const canvas = page.locator('canvas[data-game-canvas=true]')
        const entry = { x: yard.inside.x, y: yard.inside.y + yard.lateralOffset }
        await navigate(page, entry)
        // End with a key release. A click to stop at the last snapshot position
        // can turn the character back toward the dummy.
        await canvas.focus()
        await page.keyboard.down('KeyA')
        try {
            await page.waitForFunction(() => window.__ratataTest!.getState().player!.velocity.x < 0)
        } finally {
            await page.keyboard.up('KeyA')
        }
        await page.waitForFunction(() => window.__ratataTest!.getState().player!.velocity.x === 0)
        const { player, localPlayerId } = await page.evaluate(() => window.__ratataTest!.getState())
        expect(player?.facing).toBe('left')
        const start = player!.position
        await waitForTrainingFrame(page, start)
        const dummy = await dummyState(page)
        const across = Math.abs(dummy.position.y - start.y)
        expect(across).toBeGreaterThan(Math.max(SHOT_HALF_WIDTH, SPARK_HALF_WIDTH))
        expect(dummy.position.x - start.x).toBeGreaterThan(across)
        await canvas.focus()
        await selectTrainingTarget(page)
        await expect(selectedWorldTarget(page)).toHaveAttribute(
            'data-selected-target-key',
            `character:${dummyId}`
        )

        await pressSlot(canvas, '2', 2)
        const action = { kind: 'ability', abilityId, targetId: dummyId } as const
        await expect
            .poll(() => commands)
            .toEqual([
                { type: 'auto_action', action: { ...action, once: true } },
                { type: 'auto_action', action },
            ])
        const local = () => events.filter((event) => event.actorId === localPlayerId)
        const hits = () =>
            local().filter((event) => event.kind === 'damage' && event.targetId === dummyId)
        await expect.poll(() => hits().length).toBeGreaterThanOrEqual(2)
        expect(new Set(hits().map((event) => event.actionId)).size).toBe(hits().length)
        expect(local().filter(({ kind }) => kind === 'miss')).toEqual([])
        expect(local().find(({ phase }) => phase === 'started')).toMatchObject({
            targetId: dummyId,
        })
        for (const hit of hits()) {
            const release = local().find(
                (event) => event.phase === 'completed' && event.actionId === hit.actionId
            )
            expect(release?.projectile?.endpoint).toEqual(dummy.position)
        }
        const position = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
        expect(Math.hypot(position.x - start.x, position.y - start.y)).toBeGreaterThan(8)
        await expect(selectedWorldTarget(page)).toHaveAttribute(
            'data-selected-target-key',
            `character:${dummyId}`
        )
        await page.keyboard.press('Escape')
        await waitForAttackIdle(page)
    })
}
