import {
    CENTER_LOCATION_ID,
    DEBUG_MERCHANT_ID,
    healthPercent,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { debugDungeonSpike } from '../../../scripts/generate-debug-dungeons.mjs'
import { exerciseDungeonSpikeWarning, recordEvents } from './debug-world-dungeon-fixtures'
import {
    closeDungeonContainer,
    cross,
    currentMap,
    currentPassage,
    expectViewportFor,
    openDungeonContainer,
} from './dungeon-navigation'
import { joinSocial } from './social-helpers'
import { materialCount } from './starter-market'
import { walkTo } from './world-navigation'

const ovenId = `${CENTER_LOCATION_ID}:oven:bakery`
const suppliesId = 'debug:storage:cooking'
const frontOfOven = { x: 400, y: 120 }

test('bakes two portions, collects the successful loaf, and eats it after an injury', async ({
    page,
}) => {
    test.setTimeout(150_000)
    const events = recordEvents(page)
    const actorId = await joinSocial(page, 'debug-baker-player')
    await walkTo(page, { x: 168, y: 472 }, 3)
    const crate = await openDungeonContainer(page, suppliesId)
    const grain = crate.items.find(({ itemId }) => itemId === 'grain')!
    const logs = crate.items.filter(({ itemId }) => itemId === 'wood').slice(0, 2)
    expect(logs).toHaveLength(2)
    for (const { instanceId } of [grain, ...logs]) {
        await page.evaluate(
            ({ chestId, itemInstanceId }) =>
                window.__ratataTest!.send({ type: 'take_chest_item', chestId, itemInstanceId }),
            { chestId: suppliesId, itemInstanceId: instanceId }
        )
    }
    await expect.poll(() => materialCount(page, 'grain')).toBe(9)
    await expect.poll(() => materialCount(page, 'wood')).toBe(2)
    await closeDungeonContainer(page, suppliesId)

    await walkTo(page, frontOfOven, 3)
    const panel = page.getByRole('dialog', { name: 'Пекарская печь' })
    await openOvenWithKeyboard(page)
    await expect(panel).toBeVisible()
    await expect(panel).toContainText(/50\s*%/u)
    await panel.getByLabel('Порций за закладку').selectOption('2')
    await expect(panel).toContainText('Зерно × 6 · Топливо: Древесина × 2')
    await panel.getByRole('button', { name: 'Поставить в печь · Хлеб' }).click()
    await expect
        .poll(() => oven(page))
        .toMatchObject({ status: 'working', recipeId: 'bread', quantity: 2 })
    await expect.poll(() => materialCount(page, 'grain')).toBe(3)
    await expect.poll(() => materialCount(page, 'wood')).toBe(0)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await equipDebugChainmail(page)
    await walkTo(page, { x: 400, y: 184 }, 3)

    await expect
        .poll(() => oven(page), { timeout: 60_000 })
        .toMatchObject({ status: 'ready', itemId: 'bread', quantity: 1 })
    await walkTo(page, frontOfOven, 3)
    await openOvenWithKeyboard(page)
    await panel.getByRole('button', { name: 'Забрать', exact: true }).click()
    await expect.poll(() => materialCount(page, 'bread')).toBe(1)
    await expect.poll(() => oven(page)).toMatchObject({ status: 'idle' })
    await page.keyboard.press('Escape')
    const freshness = await page.evaluate(() => {
        const { player, snapshot } = window.__ratataTest!.getState()
        return {
            bread: player!.inventory.find(({ itemId }) => itemId === 'bread')!,
            serverNow: snapshot!.realTime!,
        }
    })
    expect(freshness.bread.expiresAt).toBeGreaterThan(freshness.serverNow)
    expect(freshness.bread.expiresAt! - freshness.serverNow).toBeLessThanOrEqual(
        ITEM_DEFINITIONS.bread.shelfLifeMs!
    )

    await cross(page, await currentPassage(page, debugDungeonSpike.locationId, '3000'))
    await expectViewportFor(page, debugDungeonSpike.locationId)
    await exerciseDungeonSpikeWarning(page, await currentMap(page, '3000'), events)
    const hp = async () =>
        healthPercent(await page.evaluate(() => window.__ratataTest!.getState().player!.health))
    await expect.poll(hp).toBeLessThan(95)
    const injured = await hp()
    await page.evaluate(
        (itemInstanceId) =>
            window.__ratataTest!.send({ type: 'inventory_action', action: 'eat', itemInstanceId }),
        freshness.bread.instanceId
    )
    await expect.poll(() => materialCount(page, 'bread')).toBe(0)
    await expect
        .poll(() =>
            events.some(
                ({ actorId: eater, itemId, kind }) =>
                    eater === actorId && itemId === 'bread' && kind === 'item_eat'
            )
        )
        .toBe(true)
    await expect.poll(hp).toBeGreaterThan(injured + 10)
})

function oven(page: Page) {
    return page.evaluate(
        (id) =>
            window
                .__ratataTest!.getState()
                .snapshot?.adventure?.worldObjects?.find((object) => object.id === id)?.oven,
        ovenId
    )
}

async function equipDebugChainmail(page: Page): Promise<void> {
    await walkTo(page, { x: 184, y: 120 }, 6)
    await page.evaluate(
        (npcId) =>
            window.__ratataTest!.send({
                type: 'market_trade',
                npcId,
                side: 'buy',
                itemId: 'chainmail',
                quantity: 1,
                expectedTotal: 0,
                requestId: 'armor-for-the-spike',
            }),
        DEBUG_MERCHANT_ID
    )
    await expect.poll(() => materialCount(page, 'chainmail')).toBe(1)
    await page.evaluate(() => {
        const api = window.__ratataTest!
        const armor = api.getState().player!.inventory.find(({ itemId }) => itemId === 'chainmail')!
        api.send({ type: 'inventory_action', action: 'equip', itemInstanceId: armor.instanceId })
    })
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().player!.equipment.body?.itemId)
        )
        .toBe('chainmail')
}

async function openOvenWithKeyboard(page: Page): Promise<void> {
    await page.locator('canvas[data-game-canvas=true]').focus()
    const bar = page.locator('.hotbar')
    const key = `world:${ovenId}`
    for (
        let count = 0;
        count < 10 && (await bar.getAttribute('data-focused-target-key')) !== key;
        count++
    ) {
        await page.keyboard.press('Tab')
    }
    await expect(bar).toHaveAttribute('data-focused-target-key', key)
    await page.keyboard.press('KeyF')
}
