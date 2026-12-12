import assert from 'node:assert/strict'

import { expect, type Page } from '@playwright/test'

import { type DungeonMap, mapObjects, type Passage, property } from './dungeon-navigation'
import { walkTo } from './world-navigation'

export async function exerciseDebugPonds(
    page: Page,
    map: DungeonMap,
    drinkCount: () => number
): Promise<void> {
    const ponds = mapObjects(map, 'World interactions')
        .filter(({ type }) => type === 'water')
        .sort((a, b) => a.x - b.x)
    expect(ponds).toHaveLength(2)
    expect(ponds.map((pond) => property(pond, 'pondLife'))).toEqual([undefined, true])
    const [plainPond, livingPond] = ponds
    assert(plainPond && livingPond)

    const fullness = page.locator('[data-player-effect="water-fullness"]')
    const notice = page.locator('.game-notice')
    await drinkAtPond(page, plainPond, 27)
    await expect.poll(drinkCount).toBe(1)
    const firstDrinkAt = await currentTime(page)
    await drinkAtPond(page, livingPond, 37, firstDrinkAt + 5_000)
    await expect.poll(drinkCount).toBe(2)
    await expect(fullness).toHaveCount(0)

    const secondDrinkAt = await currentTime(page)
    await drinkAtPond(page, livingPond, 37, secondDrinkAt + 5_000)
    await expect.poll(drinkCount).toBe(3)
    await expect(fullness).toHaveAccessibleName(/^Переполнение · \d+ с$/)
    await expect(notice).toContainText('Ты выпил слишком много воды. Движение замедлено.')

    const thirdDrinkAt = await currentTime(page)
    await drinkAtPond(page, livingPond, 37, thirdDrinkAt + 5_000)
    await expect(notice).toContainText('Подожди, пока пройдёт переполнение.')
}

async function drinkAtPond(page: Page, pond: Passage, shoreColumn: number, readyAt = 0) {
    await walkTo(page, { x: 16 * shoreColumn + 8, y: 120 }, 1)
    await expect.poll(() => currentTime(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(readyAt)
    const objectId = property(pond, 'interactionId')
    assert(typeof objectId === 'string')
    const result = await page.evaluate((id) => {
        const api = window.__ratataTest!
        const after = api.getState().snapshot?.adventure?.noticeId ?? 0
        return api.act(
            { type: 'world_interact', objectId: id },
            { until: { type: 'notice', after } }
        )
    }, objectId)
    expect(result.status, result.reason).toBe('condition_met')
}

function currentTime(page: Page) {
    return page.evaluate(() => window.__ratataTest!.getState().snapshot!.serverTime)
}
