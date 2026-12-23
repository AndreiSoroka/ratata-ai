import {
    containerBounds,
    interactionApproachPoints,
    type PlotBlueprint,
    type Vector2,
    type WorldChestSnapshot,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { joinSocial } from './social-helpers'
import { captureInitialSnapshot } from './world-navigation'
import { selectedWorldTarget } from './world-target-ui'

const yard: PlotBlueprint = {
    version: 1,
    name: 'Северный двор',
    width: 3,
    height: 3,
    pieces: [{ id: 'notice', kind: 'sign', x: 1, y: 2, text: 'Заходите в гости!' }],
}

test('builds a working sign in the wilderness with one real log via Tab and F', async ({
    page,
}) => {
    test.setTimeout(140_000)
    await page.setViewportSize({ width: 1280, height: 840 })
    const initial = captureInitialSnapshot(page)
    await joinSocial(page, 'Плотник')

    await test.step('Take a log from a public supply barrel', () => takeWood(page, initial()!))

    const reached = await page.evaluate(() =>
        window.__ratataTest!.travel('north', { timeoutMs: 45_000 })
    )
    expect(reached.status, JSON.stringify(reached)).toBe('arrived')

    await test.step('Walk to the clearing beside the south road and import a yard', () =>
        placeYard(page))

    const plot = await page.evaluate(() =>
        window
            .__ratataTest!.getState()
            .snapshot!.plots!.find((p) => p.blueprint.name === 'Северный двор')!
    )
    expect(plot).toMatchObject({ canEdit: true, remaining: { wood: 1 }, built: [] })
    await selectMarker(page, plot.id)
    await page.keyboard.press('KeyF')
    const dialog = page.getByRole('dialog', { name: yard.name })
    await dialog.getByRole('button', { name: 'Строить', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('Древесина × 1')
    await expect(page.locator('.game-notice')).toContainText('Древесина × 1')
    await dialog.getByRole('button', { name: 'Внести материалы' }).click()
    await expect(dialog.getByRole('button', { name: 'Строить', exact: true })).toBeEnabled()
    await page.keyboard.press('Escape')
    await selectMarker(page, plot.id)
    await page.keyboard.press('KeyF')
    await expect
        .poll(
            () =>
                page.evaluate((id) => {
                    const { snapshot, player } = window.__ratataTest!.getState()
                    const site = snapshot?.plots?.find((p) => p.id === id)
                    return {
                        plot: site?.complete,
                        pieces: site?.built.map((p) => p.kind),
                        sign: snapshot?.adventure?.worldObjects?.some(
                            (obj) => obj.id === id + ':notice'
                        ),
                        supplies: site?.stock,
                        log: player?.inventory.some((i) => i.itemId === 'wood'),
                        deed: player?.inventory.some(
                            (i) => i.itemId === 'plot_deed' && i.plotId === id
                        ),
                        working: snapshot?.construction?.working,
                        feedback: snapshot?.construction?.feedback,
                    }
                }, plot.id),
            { timeout: 14_000 }
        )
        .toMatchObject({
            plot: true,
            pieces: ['sign'],
            sign: true,
            supplies: {},
            log: false,
            deed: true,
            working: undefined,
        })
})

async function takeWood(page: Page, initial: WorldSnapshot) {
    const pos = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    const distance = (c: WorldChestSnapshot) =>
        Math.hypot(c.position.x - pos.x, c.position.y - pos.y)
    const barrels = initial.chests
        .filter((c) => c.kind === 'barrel' && c.itemCount === 2)
        .sort((a, b) => distance(a) - distance(b))
    for (const barrel of barrels.slice(0, 3)) {
        const points = interactionApproachPoints(
            pos,
            [barrel.bounds ?? containerBounds(barrel.position)],
            initial.location!.map.tileWidth / 2
        )
        const taken = await page.evaluate(
            async ({ chestId, points }) => {
                const api = window.__ratataTest!
                for (const point of points) {
                    const walk = await api.navigate(point, { tolerance: 4, timeoutMs: 18_000 })
                    if (walk.status !== 'arrived') continue
                    const opened = await api.act(
                        { type: 'open_chest', chestId },
                        { until: { type: 'chest', chestId }, timeoutMs: 1500 }
                    )
                    if (opened.status !== 'condition_met') continue
                    const log = api
                        .getState()
                        .snapshot!.chest?.items.find((i) => i.itemId === 'wood')
                    if (log)
                        await api.act(
                            { type: 'take_chest_item', chestId, itemInstanceId: log.instanceId },
                            { until: { type: 'inventory', itemId: 'wood', atLeast: 1 } }
                        )
                    await api.act(
                        { type: 'close_chest', chestId },
                        { until: { type: 'chest', chestId: null } }
                    )
                    return api.getState().player!.inventory.some((i) => i.itemId === 'wood')
                }
                return false
            },
            { chestId: barrel.id, points }
        )
        if (taken) return
    }
    throw new Error('No accessible supply barrel with wood')
}

async function placeYard(page: Page) {
    const destination = await page.evaluate(() => {
        const map = window.__ratataTest!.getState().location!.map
        return {
            x: (Math.floor(map.width / 2) + 5.5) * map.tileWidth,
            y: (map.height - 4.5) * map.tileHeight,
        }
    })
    const walk = await page.evaluate(
        (point: Vector2) =>
            window.__ratataTest!.navigate(point, { tolerance: 3, timeoutMs: 15_000 }),
        destination
    )
    expect(walk.status, JSON.stringify(walk)).toBe('arrived')
    await page.locator('canvas[data-game-canvas]').focus()
    await page.keyboard.press('KeyP')
    await page.getByRole('tab', { name: 'Ремесло' }).click()
    await page.getByRole('button', { name: 'Чертежи', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Чертежи' })
    await editor.locator('input[type=file]').setInputFiles({
        name: 'yard.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(yard)),
    })
    await expect(editor.getByRole('textbox', { name: 'Название проекта' })).toHaveValue(yard.name)
    await editor.getByRole('button', { name: 'Выбрать место' }).click()
    const placement = page.getByRole('dialog', { name: 'Выбрать место' })
    await expect(placement.getByRole('status')).toContainText('Место подходит')
    for (let tile = 0; tile < 4; tile++) await page.keyboard.press('ArrowLeft')
    await expect(placement.getByRole('status')).toContainText(/дорог/iu)
    await placement.getByRole('button', { name: 'К чертежу' }).click()
    await editor.getByRole('button', { name: 'Выбрать место' }).click()
    await expect(placement.getByRole('status')).toContainText('Место подходит')
    await page.keyboard.press('KeyF')
    await expect(placement).toHaveCount(0)
}

async function selectMarker(page: Page, id: string) {
    await page.locator('canvas[data-game-canvas]').focus()
    const selected = selectedWorldTarget(page)
    const key = 'plot:' + id
    for (let i = 0; i < 24; i++) {
        if (
            (await selected.count()) &&
            (await selected.getAttribute('data-selected-target-key')) === key
        )
            break
        await page.keyboard.press('Tab')
    }
    await expect(selected).toHaveAttribute('data-selected-target-key', key)
}
