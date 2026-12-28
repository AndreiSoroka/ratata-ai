import { ABILITY_DEFINITIONS } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { recordEvents } from './debug-world-dungeon-fixtures'
import { actWhileSteering, joinMobile } from './mobile-gestures'
import { captureInitialSnapshot, walkTo } from './world-navigation'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

async function prepareMage(page: Page, ability: 'blink' | 'chains') {
    const initial = captureInitialSnapshot(page)
    const events = recordEvents(page)
    const sent = await joinMobile(page, `Touch ${ability}`, 'arcanist')
    const hero = await page.evaluate(() => window.__ratataTest!.getState().player!)
    const stone = initial()!.adventure!.worldObjects!.find(
        (object) => object.masteryStone?.constellationId === 'magic'
    )!
    await walkTo(page, { x: stone.position.x, y: stone.position.y + 16 }, 2)
    await page.evaluate(
        ({ objectId, target }) => {
            const api = window.__ratataTest!
            const level = api
                .getState()
                .player!.progression!.masteries.find((m) => m.id === 'magic')!
            for (let i = level.level; i < target; i++)
                api.send({ type: 'world_interact', objectId })
        },
        { objectId: stone.id, target: ability === 'chains' ? 2 : 4 }
    )
    await page.waitForFunction(
        (id) => window.__ratataTest!.getState().player!.abilities!.known.includes(id),
        ability
    )
    await walkTo(page, hero.position, 1)
    await page.keyboard.press('Shift+Digit1')
    await page
        .locator('.hotbar-picker button')
        .filter({ hasText: ABILITY_DEFINITIONS[ability].name })
        .tap()
    return { sent, events, hero }
}

test('resumes a held stick after an instant blink without another drag', async ({ page }) => {
    const { sent, events, hero } = await prepareMage(page, 'blink')
    const inputs = await actWhileSteering(page, sent, 1, (touch) => touch.press('.touch-primary'))
    expect(events).toContainEqual(
        expect.objectContaining({
            kind: 'cast',
            actorId: hero.id,
            abilityId: 'blink',
            phase: 'completed',
        })
    )
    expect(inputs).toMatchObject([
        { type: 'use_ability', abilityId: 'blink' },
        { type: 'move_input', axis: { x: 1, y: 0 } },
        { type: 'move_input', axis: { x: 0, y: 0 } },
    ])
})

test('interrupts chains with a second finger and resumes the held stick', async ({ page }) => {
    const { sent, events, hero } = await prepareMage(page, 'chains')
    const inputs = await actWhileSteering(page, sent, 1, async (touch) => {
        await touch.tap('.touch-primary')
        await expect(page.locator('.control-status--magic')).toBeVisible()
        await touch.tap('.control-status--magic button')
        await expect.poll(() => sent.filter(({ type }) => type === 'cancel_magic')).toHaveLength(1)
    })
    expect(
        events
            .filter(
                (event) =>
                    event.kind === 'cast' &&
                    event.actorId === hero.id &&
                    event.abilityId === 'chains'
            )
            .map((event) => event.phase)
    ).toEqual(['started', 'interrupted'])
    expect(inputs).toMatchObject([
        { type: 'use_ability', abilityId: 'chains' },
        { type: 'cancel_magic' },
        { type: 'move_input', axis: { x: 1, y: 0 } },
        { type: 'move_input', axis: { x: 0, y: 0 } },
    ])
})
