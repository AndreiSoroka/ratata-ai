import { ABILITY_DEFINITIONS, type ServerMessage } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { travelParty, travelToMap } from './grave-targeting'
import { joinSocial } from './social-helpers'
import { equipStarterBow, returnStarterBow } from './starter-market'
import { captureInitialSnapshot } from './world-navigation'
import { selectWorldTarget } from './world-target-ui'

function collectEvents(page: Page) {
    const events: Extract<ServerMessage, { type: 'event' }>[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framereceived', ({ payload }) => {
            if (typeof payload !== 'string') return
            const message = JSON.parse(payload) as ServerMessage
            if (message.type === 'event') events.push(message)
        })
    })
    return events
}

test('a southern wolf pack attacks together while hares remain neutral', async ({ page }) => {
    test.setTimeout(170_000)
    const events = collectEvents(page)
    await joinMage(page)
    const map = await travelToMap([page], 'south', 60_000)
    expect(map.layers.find(({ name }) => name === 'Grave sources')?.objects).toEqual([])
    // The southern pack's clearing is at tile (55, 35) in fortifications-browser-2026.
    const clearing = { x: 55.5 * map.tilewidth, y: 35.5 * map.tileheight }
    const playerId = await page.evaluate((target) => {
        const api = window.__ratataTest!
        api.send({ type: 'move_to', target })
        return api.getState().player!.id
    }, clearing)
    const wolves = new Set<string>()
    const hares = new Set<string>()
    await expect
        .poll(
            async () => {
                const animals = await page.evaluate(
                    () =>
                        window
                            .__ratataTest!.getState()
                            .snapshot?.characters.filter(
                                (actor) =>
                                    actor.alive &&
                                    (actor.archetype === 'wolf' || actor.archetype === 'hare')
                            )
                            .map(({ id, archetype, relationship }) => ({
                                id,
                                archetype,
                                relationship,
                            })) ?? []
                )
                for (const actor of animals) {
                    if (actor.archetype === 'wolf' && actor.relationship === 'hostile')
                        wolves.add(actor.id)
                    if (actor.archetype === 'hare' && actor.relationship !== 'hostile')
                        hares.add(actor.id)
                }
                return wolves.size >= 2 && hares.size > 0
            },
            { timeout: 45_000, intervals: [150] }
        )
        .toBe(true)
    await expect
        .poll(
            () =>
                new Set(
                    events.flatMap(({ event }) =>
                        event.kind === 'damage' &&
                        event.targetId === playerId &&
                        event.actorId &&
                        wolves.has(event.actorId)
                            ? [event.actorId]
                            : []
                    )
                ).size,
            { timeout: 15_000 }
        )
        .toBeGreaterThanOrEqual(2)
})

test('a ranger can select a neutral hare with Tab and hit it with a sniper shot', async ({
    page,
}) => {
    test.setTimeout(240_000)
    const initial = captureInitialSnapshot(page)
    const events = collectEvents(page)
    const actorId = await joinSocial(page, 'Охотник на зайцев', 'ranger')
    await equipStarterBow(page, initial()!)
    const map = await travelToMap([page], 'east', 60_000)
    // Approach the eastern grazing ground from the west, leaving the southern pack alone.
    const hare = await page.evaluate(
        async ({ target, range }) => {
            const api = window.__ratataTest!
            api.send({ type: 'move_to', target })
            const until = api.getState().snapshot!.serverTime + 45_000
            while (api.getState().player?.alive && api.getState().snapshot!.serverTime < until) {
                const seen = api
                    .observe()
                    .targets.find(
                        (entry) =>
                            entry.kind === 'character' &&
                            entry.details.archetype === 'hare' &&
                            entry.details.alive === true &&
                            entry.distance <= range
                    )
                if (seen) {
                    api.stop()
                    return seen
                }
                await api.waitFor({ type: 'tick', after: api.getState().snapshot!.tick })
            }
            throw new Error('No live hare in sight within bow range')
        },
        {
            target: { x: 48.5 * map.tilewidth, y: 38.5 * map.tileheight },
            // Leave room for the hare to wander during the draw.
            range: ABILITY_DEFINITIONS.sniper_shot.range - 2 * map.tilewidth,
        }
    )
    expect(hare.details.relationship).toBe('friendly')
    await selectWorldTarget(page, hare.key)
    await page.keyboard.press('Digit3')
    const shot = () =>
        events.find(
            ({ event }) =>
                event.kind === 'attack' &&
                event.phase === 'started' &&
                event.actorId === actorId &&
                event.targetId === hare.id &&
                event.abilityId === 'sniper_shot'
        )?.event
    await expect.poll(() => shot()?.actionId).toBeDefined()
    const actionId = shot()!.actionId
    await expect
        .poll(() =>
            events.some(
                ({ event }) =>
                    event.kind === 'damage' &&
                    event.actionId === actionId &&
                    event.actorId === actorId &&
                    event.targetId === hare.id
            )
        )
        .toBe(true)

    // Other scenarios reuse this finite kit in the city.
    const returned = await page.evaluate(() =>
        window.__ratataTest!.travel('west', { timeoutMs: 60_000 })
    )
    expect(returned.status, returned.reason).toBe('arrived')
    await returnStarterBow(page)
})

test('a starter Spark gives a skeleton time to close and hit the mage', async ({ page }) => {
    test.setTimeout(200_000)
    const events = collectEvents(page)
    await joinMage(page)
    // The default region has a guarded descent north of the city.
    const marker = await travelParty([page], 'north', 60_000)
    const encounter = await page.evaluate(
        async ({ marker, range }) => {
            const api = window.__ratataTest!
            // Scout from the map edge and watch for patrols on the northeast approach.
            const approach = { x: marker.x + 128, y: marker.y - 112 }
            const nearGrave = { x: marker.x + 32, y: marker.y - 32 }
            let approachingGrave = false
            api.send({ type: 'movement_mode', mode: 'sneaking' })
            api.send({ type: 'move_to', target: approach })
            const start = api.getState().snapshot!.serverTime
            let state = api.getState()
            while (state.player?.alive && state.snapshot!.serverTime < start + 60_000) {
                const { player, snapshot } = state
                if (
                    !approachingGrave &&
                    Math.hypot(player.position.x - approach.x, player.position.y - approach.y) <= 8
                ) {
                    approachingGrave = true
                    api.send({ type: 'move_to', target: nearGrave })
                }
                const rangedSkeletons = snapshot!.characters
                    .filter(
                        (actor) =>
                            actor.archetype === 'skeleton' &&
                            actor.alive &&
                            actor.relationship === 'hostile'
                    )
                    .map(({ id, position }) => ({
                        id,
                        position,
                        distance: Math.hypot(
                            player.position.x - position.x,
                            player.position.y - position.y
                        ),
                    }))
                    .filter(({ distance }) => distance > 30)
                const skeleton = rangedSkeletons.find(({ distance }) => distance < range - 5)
                if (skeleton) {
                    api.send({ type: 'movement_mode', mode: 'walking' })
                    // Forward casts are valid even when a moving skeleton is off the aim line.
                    await api.act({ type: 'use_ability', abilityId: 'spark' })
                    const cast = api.getState().player?.combat?.action
                    if (cast?.abilityId === 'spark') {
                        const position = api.getState().player!.position
                        const away = {
                            x: Math.sign(position.x - skeleton.position.x),
                            y: Math.sign(position.y - skeleton.position.y),
                        }
                        await api.moveFor(away, 480)
                        return {
                            actorId: player.id,
                            rangedSkeletonIds: rangedSkeletons.map(({ id }) => id),
                            cast,
                            position,
                            positionAfterEscapeInput: api.getState().player?.position,
                        }
                    }
                }
                await api.waitFor({ type: 'tick', after: snapshot!.tick }, { timeoutMs: 2000 })
                state = api.getState()
            }
            throw new Error('No Spark started within range of a live skeleton')
        },
        { marker, range: ABILITY_DEFINITIONS.spark.range }
    )
    expect(encounter.cast.hitAt - encounter.cast.startedAt).toBeGreaterThanOrEqual(1000)
    expect(encounter.positionAfterEscapeInput).toEqual(encounter.position)
    const phases = () =>
        events.map(({ event }) => event).filter(({ actionId }) => actionId === encounter.cast.id)
    expect(phases()).toContainEqual(
        expect.objectContaining({
            kind: 'attack',
            phase: 'started',
            actorId: encounter.actorId,
        })
    )
    await expect
        .poll(() => phases().some(({ phase }) => phase === 'completed' || phase === 'interrupted'))
        .toBe(true)
    await expect
        .poll(
            () =>
                events.some(
                    ({ serverTime, event }) =>
                        serverTime >= encounter.cast.startedAt &&
                        event.kind === 'damage' &&
                        event.actorId !== undefined &&
                        encounter.rangedSkeletonIds.includes(event.actorId) &&
                        event.targetId === encounter.actorId
                ),
            { timeout: 10_000 }
        )
        .toBe(true)
})

test('a starter mage runs out of mana on repeat Spark and recovers after stopping', async ({
    page,
}) => {
    test.setTimeout(75_000)
    const events = collectEvents(page)
    await joinMage(page)
    const id = await page.evaluate(() => {
        const api = window.__ratataTest!
        api.send({ type: 'auto_action', action: { kind: 'ability', abilityId: 'spark' } })
        return api.getState().player!.id
    })
    await page.waitForFunction(
        () => {
            const player = window.__ratataTest!.getState().player
            return (
                player?.control?.waiting === 'resources' &&
                player.resourceChecks?.abilities.spark === 'mana'
            )
        },
        undefined,
        { timeout: 35_000 }
    )
    await page.evaluate(() => window.__ratataTest!.send({ type: 'auto_action', action: null }))
    await page.waitForFunction(() => {
        const player = window.__ratataTest!.getState().player
        return (
            player?.control?.mode === 'none' && player.resourceChecks?.abilities.spark === 'ready'
        )
    })
    const shots = events.filter(
        ({ event }) =>
            event.actorId === id && event.abilityId === 'spark' && event.phase === 'completed'
    )
    expect(shots).toHaveLength(11)
})

async function joinMage(page: Page): Promise<void> {
    await page.goto('/?test=1')
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    await page.evaluate(async () => {
        try {
            await window.__ratataTest!.join(`starter-spark-${Date.now().toString(36)}`, 'arcanist')
        } catch (error) {
            if (
                !(error instanceof Error) ||
                error.message !== 'Timed out waiting for the game connection'
            )
                throw error
        }
    })
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const { connected, mapReady, player, error } = window.__ratataTest!.getState()
                    return { connected, mapReady, alive: player?.alive, error }
                }),
            { timeout: 30_000, message: 'The mage joined and the city map finished loading' }
        )
        .toEqual({ connected: true, mapReady: true, alive: true, error: '' })
    await expect(page.locator('canvas[data-game-canvas=true]')).toBeVisible()
}
