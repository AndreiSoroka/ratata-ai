import { ABILITY_DEFINITIONS } from '@my-game-ratata/contracts'
import { expect, test } from '@playwright/test'

import { recordEvents } from './debug-world-dungeon-fixtures'
import { actWhileSteering, joinMobile } from './mobile-gestures'
import { captureInitialSnapshot, walkTo } from './world-navigation'

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

test('resumes a held stick after an instant blink without another drag', async ({ page }) => {
    const initial = captureInitialSnapshot(page)
    const events = recordEvents(page)
    const sent = await joinMobile(page, 'Touch mage', 'arcanist')
    const hero = await page.evaluate(() => window.__ratataTest!.getState().player!)
    const stone = initial()!.adventure!.worldObjects!.find(
        (object) => object.masteryStone?.constellationId === 'magic'
    )!
    await walkTo(page, { x: stone.position.x, y: stone.position.y + 16 }, 2)
    await page.evaluate((objectId) => {
        const api = window.__ratataTest!
        const level = api.getState().player!.progression!.masteries.find((m) => m.id === 'magic')!
        for (let i = level.level; i < 4; i++) api.send({ type: 'world_interact', objectId })
    }, stone.id)
    await page.waitForFunction(() =>
        window.__ratataTest!.getState().player!.abilities!.known.includes('blink')
    )
    await walkTo(page, hero.position, 1)
    await page.keyboard.press('Shift+Digit1')
    await page
        .locator('.hotbar-picker button')
        .filter({ hasText: ABILITY_DEFINITIONS.blink.name })
        .tap()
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
