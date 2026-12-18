import {
    DEBUG_MERCHANT_ID,
    type EquipmentSlotId,
    type GameEventPayload,
    type ItemId,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
    type ServerMessage,
    WATER_SATIETY,
} from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

import { debugDungeonSpike } from '../../../scripts/generate-debug-dungeons.mjs'
import { type DungeonMap, mapObjects, property } from './dungeon-navigation'
import { walkTo } from './world-navigation'

export async function prepareSpringVisit(page: Page): Promise<void> {
    await prepareSpringSlimeFight(page, true)
    // Wait on safe ground instead of standing next to the hostile spring slime.
    const timeout = (SATIETY_DURATION_MS * WATER_SATIETY) / MAX_SATIETY + 5000
    await expect
        .poll(
            () => page.evaluate(() => window.__ratataTest!.getState().player!.resources.satiety),
            { timeout }
        )
        .toBeLessThanOrEqual(MAX_SATIETY - WATER_SATIETY)
}

export async function exerciseDungeonWallFixtures(page: Page, map: DungeonMap): Promise<number> {
    const objects = mapObjects(map, 'World interactions')
    const torch = objects.find((object) => object.type === 'wall_torch')!
    const spring = objects.find((object) => property(object, 'waterSource') === 'spring')!
    expect(torch).toBeDefined()
    expect(spring).toBeDefined()
    await walkTo(page, { x: torch.x + 8, y: torch.y + 46 }, 1)
    await walkTo(page, { x: torch.x + 8, y: torch.y + 29 }, 1)
    await expect(page.getByRole('button', { name: /Настенный факел · Снять факел/u })).toBeVisible()
    await page.locator('canvas[data-game-canvas=true]').focus()
    const torchId = property(torch, 'interactionId')
    await page.keyboard.press('Tab')
    await expect(page.locator('.hotbar')).toHaveAttribute(
        'data-focused-target-key',
        `world:${String(torchId)}`
    )
    await page.keyboard.press('KeyF')
    await expect(page.getByRole('progressbar', { name: /Надевание.*Факел/u })).toBeVisible()
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().player?.lightSource))
        .toBe('torch')
    await expect
        .poll(() =>
            page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.adventure?.worldObjects?.find((object) => object.id === id)
                        ?.depleted,
                torchId
            )
        )
        .toBe(true)

    await walkTo(page, { x: spring.x + 8, y: spring.y + 29 }, 1)
    const before = await page.evaluate(
        () => window.__ratataTest!.getState().player!.resources.satiety!
    )
    await page.evaluate(
        (id) => window.__ratataTest!.send({ type: 'world_interact', objectId: id }),
        String(property(spring, 'interactionId'))
    )
    return before
}

export async function exerciseDungeonSpikeWarning(
    page: Page,
    { tilewidth, tileheight }: DungeonMap,
    events: readonly GameEventPayload[]
) {
    const { tileX, tileY } = debugDungeonSpike
    const sign = { x: (tileX - 0.5) * tilewidth, y: (tileY + 0.5) * tileheight }
    const strike = () => events.find(({ kind }) => kind === 'dungeon_spikes')
    await walkTo(page, { x: sign.x, y: sign.y - 2 * tileheight }, 1)
    await walkTo(page, sign, 1)
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('f')
    const dialog = page.getByRole('dialog', { name: 'Табличка: Осторожно, шипы' })
    await expect(dialog).toContainText('Наступи на клетку сразу к востоку от таблички')
    expect(strike()).toBeUndefined()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await page.evaluate(() => window.__ratataTest!.moveFor({ x: 1, y: 0 }, 400))
    await expect.poll(strike).toMatchObject({
        position: { x: sign.x + tilewidth, y: sign.y },
    })
    return strike()
}

export function recordEvents(page: Page): GameEventPayload[] {
    const events: GameEventPayload[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(String(payload)) as ServerMessage
            if (message.type === 'event') events.push(message.event)
        })
    })
    return events
}

export async function attackFromHotbar(page: Page, keyboard: boolean): Promise<void> {
    if (keyboard) {
        await page.locator('canvas[data-game-canvas=true]').focus()
        await page.keyboard.press('Digit1')
        return
    }
    await page.getByRole('button', { name: /^1: Удар ножом/ }).click()
}

export async function captureDungeonAudio(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const tracks: Array<{ duration: number; playing: boolean }> = []
        Object.defineProperty(window, 'dungeonAudioTracks', { value: tracks })
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (...args) {
            const duration = this.buffer?.duration ?? 0
            if ((duration > 4.18 && duration < 4.23) || (duration > 9.95 && duration < 10.05)) {
                const track = { duration, playing: true }
                tracks.push(track)
                this.addEventListener('ended', () => (track.playing = false), { once: true })
            }
            return start.apply(this, args)
        }
    })
}

export function playingDungeonAudio(page: Page, duration: number): Promise<number> {
    return page.evaluate((expected) => {
        const { dungeonAudioTracks } = window as Window & {
            dungeonAudioTracks: Array<{ duration: number; playing: boolean }>
        }
        return dungeonAudioTracks.filter(
            (track) => Math.abs(track.duration - expected) < 0.05 && track.playing
        ).length
    }, duration)
}

export async function prepareSpringSlimeFight(page: Page, hasSpringSlime: boolean): Promise<void> {
    if (hasSpringSlime) await equipDebugMerchantGear(page, 'simple_sword', 'weapon')
}

export async function equipDebugMerchantGear(
    page: Page,
    itemId: ItemId,
    slot: EquipmentSlotId
): Promise<void> {
    await walkTo(page, { x: 184, y: 120 }, 12)
    await page.evaluate(
        ({ npcId, itemId }) =>
            window.__ratataTest!.send({
                type: 'market_trade',
                npcId,
                requestId: `debug-gear-${itemId}`,
                expectedTotal: 0,
                side: 'buy',
                quantity: 1,
                itemId,
            }),
        { npcId: DEBUG_MERCHANT_ID, itemId }
    )
    const gear = await page.waitForFunction(
        (id) =>
            window.__ratataTest!.getState().player?.inventory.find((item) => item.itemId === id)
                ?.instanceId,
        itemId
    )
    await page.evaluate(
        (itemInstanceId) =>
            window.__ratataTest!.send({
                type: 'inventory_action',
                action: 'equip',
                itemInstanceId: itemInstanceId!,
            }),
        await gear.jsonValue()
    )
    await expect
        .poll(() =>
            page.evaluate(
                (slot) => window.__ratataTest!.getState().player?.equipment[slot]?.itemId,
                slot
            )
        )
        .toBe(itemId)
}

export async function stageMarkedSecret(
    page: Page,
    events: GameEventPayload[],
    hasSpringSlime: boolean
): Promise<void> {
    if (hasSpringSlime) {
        // The torch scenario can have killed this slime in the same world.
        await clearSpringApproach(page, events, true)
    } else {
        await walkTo(page, { x: 280, y: 248 }, 1)
    }
    await walkTo(page, { x: 280, y: 231 }, 1)
}

export async function clearSpringApproach(
    page: Page,
    events: GameEventPayload[],
    mayBeOnCooldown = false
): Promise<void> {
    const south = { x: 280, y: 248 }
    await walkTo(page, south, 1)
    const targetId = await page.evaluate(
        () =>
            window
                .__ratataTest!.getState()
                .snapshot?.characters.find(
                    (actor) =>
                        actor.archetype === 'slime' &&
                        actor.alive &&
                        actor.relationship === 'hostile'
                )?.id
    )
    if (targetId === undefined && mayBeOnCooldown) return
    if (targetId === undefined) throw new Error('Expected the spring slime to be visible')
    await expect
        .poll(
            async () => {
                if (events.some((event) => event.kind === 'death' && event.targetId === targetId))
                    return true
                return page.evaluate((id) => {
                    const api = window.__ratataTest!
                    const { player, snapshot } = api.getState()
                    const slime = snapshot?.characters.find((actor) => actor.id === id)
                    if (slime?.alive === false) return true
                    if (!player?.alive) throw new Error('The spring slime defeated the player')
                    if (
                        slime &&
                        player.cooldowns.stunMsLeft === 0 &&
                        player.control?.mode === 'none'
                    )
                        api.send({ type: 'auto_action', action: { kind: 'attack', targetId: id } })
                    return false
                }, targetId)
            },
            { timeout: 35_000, intervals: [150] }
        )
        .toBe(true)
    await walkTo(page, south, 1)
}
