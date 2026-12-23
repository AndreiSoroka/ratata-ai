import { ABILITY_DEFINITIONS } from '@my-game-ratata/contracts'
import type { Page } from '@playwright/test'

/** A fallen skeleton can return while the cleric is channeling unless its bone was taken. */
export async function collectRitualBone(rangers: Page[], characterId: string): Promise<void> {
    const observers = await Promise.all(
        rangers.map(async (page) => {
            const body = await page.evaluate((id) => {
                const { player, snapshot } = window.__ratataTest!.getState()
                const chest = snapshot?.chests.find(({ corpse }) => corpse?.characterId === id)
                if (!player?.alive || !chest) return undefined
                return {
                    chestId: chest.id,
                    distance: Math.hypot(
                        chest.position.x - player.position.x,
                        chest.position.y - player.position.y
                    ),
                }
            }, characterId)
            return body ? [{ page, ...body }] : []
        })
    )
    const attempts: string[] = []
    for (const { page, chestId } of observers.flat().sort((a, b) => a.distance - b.distance)) {
        const failure = await page.evaluate(async (chestId) => {
            const api = window.__ratataTest!
            async function waitForLootCooldown(): Promise<boolean> {
                const deadline = performance.now() + 5_000
                while (performance.now() < deadline) {
                    const { player, snapshot } = api.getState()
                    if (!player?.alive || !snapshot) return false
                    if (player.cooldowns.attackMsLeft <= 0 && player.cooldowns.stunMsLeft <= 0)
                        return true
                    await api.waitFor({ type: 'tick', after: snapshot.tick }, { timeoutMs: 1000 })
                }
                return false
            }
            const reached = await api.navigate(
                { targetKey: `chest:${chestId}` },
                { timeoutMs: 8_000 }
            )
            if (reached.status !== 'arrived') return reached.reason
            if (!(await waitForLootCooldown())) return 'The looter stayed locked by combat'
            const opened = await api.act(
                { type: 'open_chest', chestId },
                { until: { type: 'chest', chestId }, timeoutMs: 3_000 }
            )
            if (opened.status !== 'condition_met') return opened.reason
            const { player, snapshot } = api.getState()
            const bone = snapshot?.chest?.items.find(({ itemId }) => itemId === 'bone')
            if (!bone || !player) return 'The open body contains no bone'
            const count = player.inventory.filter(({ itemId }) => itemId === 'bone').length
            const taken = await api.act(
                { type: 'take_chest_item', chestId, itemInstanceId: bone.instanceId },
                {
                    until: { type: 'inventory', itemId: 'bone', atLeast: count + 1 },
                    timeoutMs: 3_000,
                }
            )
            api.send({ type: 'close_chest', chestId })
            return taken.status === 'condition_met' ? undefined : taken.reason
        }, chestId)
        if (failure === undefined) return
        attempts.push(failure)
    }
    throw new Error(`Could not collect the bone from ${characterId}: ${attempts.join(', ')}`)
}

/** Ordinary ranger controllers stay active while the cleric channels the long ritual. */
export async function defendRitual(
    rangers: Page[],
    position: { x: number; y: number }
): Promise<void> {
    const threat = await nearestRitualThreat(rangers, position, 320)
    if (threat)
        await Promise.all(rangers.map((page, index) => maintainShot(page, threat.id, index)))
}

export async function nearestRitualThreat(
    rangers: Page[],
    position: { x: number; y: number },
    range: number
) {
    const observed = await Promise.all(
        rangers.map((page) =>
            page.evaluate(
                ({ position, range }) => {
                    const api = window.__ratataTest!
                    if (!api.getState().player?.alive) return []
                    return api
                        .observe()
                        .targets.filter(
                            (target) =>
                                target.kind === 'character' &&
                                target.details.alive === true &&
                                target.details.relationship === 'hostile' &&
                                Math.hypot(
                                    target.position.x - position.x,
                                    target.position.y - position.y
                                ) <= range
                        )
                },
                { position, range }
            )
        )
    )
    return observed
        .flat()
        .sort(
            (a, b) =>
                Math.hypot(a.position.x - position.x, a.position.y - position.y) -
                Math.hypot(b.position.x - position.x, b.position.y - position.y)
        )[0]
}

export async function withdrawRangers(
    rangers: Page[],
    position: { x: number; y: number }
): Promise<void> {
    const directions = [
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 0 },
        { x: 0, y: -1 },
    ]
    await Promise.all(
        rangers.map((page, index) =>
            page.evaluate(
                async ({ position, direction }) => {
                    const api = window.__ratataTest!
                    if (!api.getState().player?.alive) return
                    await api.navigate(
                        { x: position.x + direction.x * 128, y: position.y + direction.y * 128 },
                        { timeoutMs: 10000 }
                    )
                },
                { position, direction: directions[index]! }
            )
        )
    )
}

export async function maintainShot(page: Page, targetId: string, lane: number): Promise<void> {
    await page.evaluate(
        ({ id, lane, range }) => {
            const api = window.__ratataTest!,
                state = api.getState(),
                player = state.player!
            const target = state.snapshot?.characters.find((actor) => actor.id === id)
            if (!player.alive || !target?.alive || player.cooldowns.stunMsLeft > 0) return
            const dx = player.position.x - target.position.x,
                dy = player.position.y - target.position.y
            const distance = Math.hypot(dx, dy)
            const directions = [
                { x: -1, y: 0 },
                { x: 0, y: 1 },
                { x: 1, y: 0 },
                { x: 0, y: -1 },
            ]
            const direction = directions[lane % directions.length]!
            function activeShot(): boolean {
                const action = player.control?.action
                return (
                    action?.kind === 'ability' &&
                    action.abilityId === 'shot' &&
                    action.targetId === id
                )
            }
            if (distance >= 18 && distance <= range) {
                if (!activeShot())
                    api.send({
                        type: 'auto_action',
                        action: { kind: 'ability', abilityId: 'shot', targetId: id },
                    })
                return
            }
            // Approach from separate sides. If chased into melee, retreat radially
            // so the rangers can resume their ordinary slingshot attacks.
            const angle = Math.atan2(dy, dx),
                desired = Math.atan2(direction.y, direction.x)
            const turn = Math.atan2(Math.sin(desired - angle), Math.cos(desired - angle))
            const nextAngle =
                distance < 18
                    ? angle
                    : angle + Math.sign(turn) * Math.min(Math.abs(turn), Math.PI / 2)
            const radius = range - 8
            const map = state.location!.map
            const position = {
                x: Math.max(
                    16,
                    Math.min(map.worldWidth - 16, target.position.x + Math.cos(nextAngle) * radius)
                ),
                y: Math.max(
                    16,
                    Math.min(map.worldHeight - 16, target.position.y + Math.sin(nextAngle) * radius)
                ),
            }
            api.send({ type: 'move_to', target: position })
        },
        { id: targetId, lane, range: ABILITY_DEFINITIONS.shot.range - 16 }
    )
}
