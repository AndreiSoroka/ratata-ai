import { type Browser, expect, type Locator, type Page, test } from '@playwright/test'

import { recordEvents } from './debug-world-dungeon-fixtures'
import { actWhileSteering, axes, expectStopped, joinMobile, stickGesture } from './mobile-gestures'
import { joinSocial } from './social-helpers'
import { equipStarterBow, returnStarterBow } from './starter-market'
import { waitForAttackIdle } from './training-ground-fixture'
import { captureInitialSnapshot, walkTo } from './world-navigation'
import { selectedWorldTarget } from './world-target-ui'

const portrait = { width: 390, height: 844 }
test.use({ hasTouch: true, viewport: portrait })
test.setTimeout(60_000)

test('activates the first slot and sneak once per tap, and selects a nearby player after rotation', async ({
    page,
    browser,
}) => {
    const sent = await joinMobile(page, 'Touch actions')
    const sneak = page.locator('.touch-sneak')
    await sneak.tap()
    await page.waitForFunction(
        () => window.__ratataTest!.getState().player!.movement?.mode === 'sneaking'
    )
    await page.setViewportSize({ width: 844, height: 390 })
    for (const selector of ['.touch-stick', '.touch-dash', '.touch-primary', '.hotbar-menu'])
        await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
    await sneak.tap()
    await page.waitForFunction(
        () => window.__ratataTest!.getState().player!.movement?.mode === 'walking'
    )
    await page.locator('.touch-primary').tap()
    await page.waitForFunction(
        () => window.__ratataTest!.getState().player!.cooldowns.attackMsLeft > 0
    )
    expect(
        sent.filter(({ type }) => ['attack', 'auto_action', 'movement_mode'].includes(type))
    ).toEqual([
        { type: 'movement_mode', mode: 'sneaking' },
        { type: 'movement_mode', mode: 'walking' },
        { type: 'attack' },
    ])
    await page.locator('.hotbar-menu').tap()
    await page.getByRole('button', { name: 'Вернуться в игру', exact: true }).tap()
    await page.locator('.game-chat-open').tap()
    const editor = page.locator('input[data-public-chat-input]')
    await expect(editor).toBeFocused()
    await expect(page.locator('.touch-controls')).toHaveCount(0)
    await editor.fill('Hello')
    await editor.press('Enter')
    await expect(page.locator('.touch-controls')).toBeVisible()
    expect(sent.filter(({ type }) => type === 'chat')).toHaveLength(1)

    const peer = await browser.newPage({ hasTouch: false, viewport: portrait })
    try {
        const peerId = await joinSocial(peer, 'Narrow desktop')
        await expect(peer.locator('.hotbar-menu')).toBeVisible()
        await expect(peer.locator('.touch-controls')).toHaveCount(0)
        const meeting = await peer.evaluate(() => window.__ratataTest!.getState().player!.position)
        await page.bringToFront()
        const result = await page.evaluate(
            (point) => window.__ratataTest!.navigate(point, { tolerance: 0 }),
            meeting
        )
        expect(result.status, result.reason).toBe('arrived')
        await page.locator('.touch-friendly').tap()
        await expect(selectedWorldTarget(page)).toHaveAttribute(
            'data-selected-target-key',
            `character:${peerId}`
        )
        await checkPartyLayout(page, peer, peerId)
        await page.setViewportSize({ width: 568, height: 294 })
        await page.locator('.touch-interact').tap()
        await expect(page.locator('.nearby-action-panel [role="menu"]')).toBeVisible()
        await expect(page.locator('.touch-controls')).toHaveCount(0)
    } finally {
        await peer.close()
    }
})

async function expectTouchableCenter(target: Locator) {
    const receivesTouch = () =>
        target.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect()
            return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        })
    await expect.poll(receivesTouch, { message: `Touch at the center of ${target}` }).toBe(true)
}

async function checkPartyLayout(page: Page, peer: Page, peerId: string) {
    await page.setViewportSize({ width: 512, height: 360 })
    await expect(page.locator('.touch-interact')).toBeVisible()
    await expectTouchableCenter(page.locator('.touch-stick'))
    await page.setViewportSize({ width: 375, height: 667 })
    await page.evaluate(
        (targetId) => window.__ratataTest!.send({ type: 'party_invite', targetId }),
        peerId
    )
    await peer.waitForFunction(
        () => window.__ratataTest!.getState().snapshot?.party?.invitations.length
    )
    await peer.evaluate(() => {
        const invitationId = window.__ratataTest!.getState().snapshot!.party!.invitations[0]!.id
        window.__ratataTest!.send({ type: 'party_answer', invitationId, accept: true })
    })
    const party = page.locator('.gameplay-party-panel')
    await expect(party).toBeVisible()
    await expect(page.locator('.touch-interact')).toBeVisible()
    const panel = await party.boundingBox()
    const prompt = await page.locator('.touch-context').boundingBox()
    const sneak = await page.locator('.touch-sneak').boundingBox()
    if (!panel || !prompt || !sneak) throw new Error('Missing party or touch controls')
    expect(prompt.y + prompt.height).toBeLessThanOrEqual(panel.y)
    expect(panel.y + panel.height).toBeLessThanOrEqual(sneak.y)

    for (const viewport of [
        { width: 480, height: 300 },
        { width: 512, height: 360 },
        { width: 568, height: 460 },
        { width: 844, height: 390 },
    ]) {
        await page.setViewportSize(viewport)
        await expectTouchableCenter(party)
        for (const selector of ['.touch-stick', '.touch-sneak', '.touch-interact'])
            await expectTouchableCenter(page.locator(selector))
        const overlaps = await party.evaluate((element) => {
            const panel = element.getBoundingClientRect()
            return [...document.querySelectorAll('.touch-controls button, .touch-stick')]
                .filter((control) => {
                    const box = control.getBoundingClientRect()
                    return (
                        box.left < panel.right &&
                        box.right > panel.left &&
                        box.top < panel.bottom &&
                        box.bottom > panel.top
                    )
                })
                .map((control) => control.className)
        })
        expect(overlaps).toEqual([])
    }
}

test('a center tap casts the assigned spell on short screens', async ({ page }) => {
    const events = recordEvents(page)
    await joinMobile(page, 'Touch slots', 'arcanist')
    const actorId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
    const slots = page.locator('.hotbar-slot:not(.hotbar-slot--empty)')
    const spark = page.locator('.hotbar-slot[aria-label^="2:"]')
    await expect(spark).toBeVisible()
    for (const viewport of [
        { width: 480, height: 300 },
        { width: 530, height: 440 },
        { width: 539, height: 320 },
        { width: 533, height: 320 },
    ]) {
        await page.setViewportSize(viewport)
        for (const slot of await slots.all()) await expectTouchableCenter(slot)
    }
    const box = (await spark.boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect
        .poll(() => events)
        .toContainEqual(
            expect.objectContaining({ actorId, abilityId: 'spark', phase: 'completed' })
        )
    await expect(spark).not.toHaveClass(/hotbar-slot--empty/)
})

test.describe('native multi-touch', () => {
    // eslint-disable-next-line playwright/no-skipped-test -- Only Chromium exposes CDP.
    test.skip(
        ({ browserName }) => browserName !== 'chromium',
        'Touch sequences require Chromium CDP'
    )

    registerOverlappingTouchTests()

    test('steers in eight directions, dashes with a second finger and stops on release', async ({
        page,
    }) => {
        const sent = await joinMobile(page, 'Touch dash')
        const touch = await stickGesture(page)
        const start = await page.evaluate(() => window.__ratataTest!.getState().player!.position.x)
        await touch.start()
        await touch.drag(1, 0)
        await page.waitForFunction(
            (x) => window.__ratataTest!.getState().player!.position.x > x,
            start
        )
        const directions = [
            [1, -1],
            [0, -1],
            [-1, -1],
            [-1, 0],
            [-1, 1],
            [0, 1],
            [1, 1],
        ] as const
        for (const [x, y] of directions) await touch.drag(x, y)
        await touch.press('.touch-dash')
        await touch.end()
        await page.waitForFunction(
            () => (window.__ratataTest!.getState().player!.movement?.dashCooldownMsLeft ?? 0) > 0
        )
        await expectStopped(page)
        expect(axes(sent)).toEqual([[1, 0], ...directions, [0, 0]])
        expect(sent.filter(({ type }) => type === 'dash' || type === 'move_to')).toEqual([
            { type: 'dash' },
        ])
    })

    test('resumes the held direction after a selected-target strike without another drag', async ({
        page,
        browser,
    }) => {
        const events = recordEvents(page)
        const sent = await joinMobile(page, 'Touch strike')
        const actorId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
        const peer = await browser.newPage()
        try {
            const targetId = await joinSocial(peer, 'Touch opponent')
            const x = await approachOpponent(page, peer, targetId)
            const inputs = await actWhileSteering(page, sent, x, (touch) =>
                touch.press('.touch-primary')
            )
            // A cancelled windup also spends the cooldown. Require a resolved contact.
            expect(
                events.find(
                    (event) =>
                        event.actorId === actorId &&
                        event.targetId === targetId &&
                        ['damage', 'parry', 'miss'].includes(event.kind)
                )
            ).toBeDefined()
            expect(inputs).toMatchObject([
                { type: 'move_input', axis: { x: 0, y: 0 } },
                { type: 'auto_action', action: { kind: 'attack', targetId, once: true } },
                { type: 'move_input', axis: { x, y: 0 } },
                { type: 'move_input', axis: { x: 0, y: 0 } },
            ])
        } finally {
            await peer.close()
        }
    })

    test('resumes a held stick after a queued spark from the hotbar', checkQueuedSpark)
    test('a turn cancels a rapid spark repeat and leaves the slot usable', checkTurnDuringRepeat)
    test(
        'resumes a held stick after a ready sniper shot without cancelling the draw',
        checkSniperShot
    )

    test('cancellation, focus loss and opening a menu discard the old gesture', async ({
        page,
    }) => {
        const sent = await joinMobile(page, 'Touch stop')
        const touch = await stickGesture(page)
        await touch.start()
        await touch.drag(1, 0)
        await page.waitForFunction(() => window.__ratataTest!.getState().player!.velocity.x > 0)
        await touch.cancel()
        await expectStopped(page)
        expect(axes(sent)).toEqual([
            [1, 0],
            [0, 0],
        ])

        const blur = () => page.evaluate(() => window.dispatchEvent(new Event('blur')))
        const menu = async () => {
            await page.keyboard.press('Escape')
            await expect(page.getByRole('dialog', { name: 'Игровое меню' })).toBeVisible()
            await page.keyboard.press('Escape')
            await expect(page.locator('.touch-stick')).toBeVisible()
        }
        for (const [direction, interrupt] of [
            [-1, blur],
            [1, menu],
        ] as const) {
            const previous = axes(sent).length
            await touch.start()
            await touch.drag(direction, 0)
            await expect.poll(() => axes(sent).slice(previous)).toEqual([[direction, 0]])
            await interrupt()
            await expectStopped(page)
            const before = sent.length
            await touch.drag(0, -1)
            await touch.end()
            await expectStopped(page)
            expect(axes(sent.slice(before))).toEqual([])
        }
    })
})

function registerOverlappingTouchTests() {
    test('takes back movement from a focused speech bubble on the first drag', async ({ page }) => {
        const sent = await joinMobile(page, 'Touch speech')
        await page.evaluate(() => window.__ratataTest!.send({ type: 'chat', text: 'Привет!' }))
        const speech = page.locator('.speech-text').filter({ hasText: 'Привет!' }).first()
        await speech.tap()
        await expect(speech).toBeFocused()
        const touch = await stickGesture(page)
        await touch.start()
        await touch.drag(1, 0)
        await touch.tap('.touch-sneak')
        await touch.end()
        await expectStopped(page)
        expect(axes(sent)).toEqual([
            [1, 0],
            [0, 0],
        ])
        expect(sent.filter(({ type }) => type === 'movement_mode')).toHaveLength(1)
    })

    for (const [name, selector, action] of [
        ['attack', '.touch-primary', { type: 'attack' }],
        ['dash', '.touch-dash', { type: 'dash' }],
        ['spell', '.hotbar-slot[aria-label^="2:"]', { type: 'use_ability', abilityId: 'spark' }],
    ] as const) {
        test(`activates ${name} once when the button is touched before the stick`, async ({
            page,
        }) => {
            const sent = await joinMobile(page, `Button first ${name}`, 'arcanist')
            const touch = await stickGesture(page)
            await touch.startWithButton(selector)
            await touch.drag(1, 0)
            await page.waitForFunction(() => window.__ratataTest!.getState().player!.velocity.x > 0)
            await touch.end()
            await expectStopped(page)
            expect(axes(sent)).toEqual([
                [1, 0],
                [0, 0],
            ])
            expect(
                sent.filter(({ type }) =>
                    ['attack', 'dash', 'use_ability', 'auto_action'].includes(type)
                )
            ).toMatchObject([action])
        })
    }

    for (const [name, button, surface] of [
        ['menu', '.hotbar-menu', '[role="dialog"][aria-label="Игровое меню"]'],
        ['chat', '.game-chat-open', 'input[data-public-chat-input]'],
    ] as const) {
        test(`opens ${name} with a second finger and releases the stick`, async ({ page }) => {
            const sent = await joinMobile(page, `Touch ${name}`)
            const touch = await stickGesture(page)
            await touch.start()
            await touch.drag(1, 0)
            await page.waitForFunction(() => window.__ratataTest!.getState().player!.velocity.x > 0)
            await touch.tap(button)
            await expect(page.locator(surface)).toBeVisible()
            await expect(page.locator('.touch-stick')).toHaveCount(0)
            await expectStopped(page)
            await page.keyboard.press('Escape')
            await expect(page.locator('.touch-stick')).toBeVisible()
            const before = sent.length
            await touch.drag(0, -1)
            await touch.end()
            await expectStopped(page)
            expect(axes(sent.slice(before))).toEqual([])
        })
    }
}

async function checkTurnDuringRepeat({ page }: { page: Page }) {
    const sent = await joinMobile(page, 'Touch turn', 'arcanist')
    const slot = '.hotbar-slot[aria-label^="2:"]'
    const touch = await stickGesture(page)
    await touch.start()
    await touch.drag(1, 0)
    await touch.tap(slot)
    await touch.tap(slot)
    await touch.drag(0, -1)
    await touch.end()
    await expectStopped(page)
    const actions = () =>
        sent.filter(({ type }) => type === 'use_ability' || type === 'auto_action')
    const spark = { type: 'use_ability', abilityId: 'spark' }
    const repeat = { type: 'auto_action', action: { kind: 'ability', abilityId: 'spark' } }
    expect(actions()).toMatchObject([spark, repeat])
    await page.waitForFunction(() => {
        const { player } = window.__ratataTest!.getState()
        return (
            player?.control?.mode === 'none' &&
            !player.combat?.action &&
            !player.abilities?.cooldowns.spark &&
            player.resourceChecks?.abilities.spark === 'ready'
        )
    })
    await expect(page.locator(slot)).toHaveAttribute('aria-pressed', 'false')
    await page.locator(slot).tap()
    await expect.poll(actions).toMatchObject([spark, repeat, spark])
}

async function checkQueuedSpark({ page, browser }: { page: Page; browser: Browser }) {
    const events = recordEvents(page)
    const sent = await joinMobile(page, 'Touch caster', 'arcanist')
    const actorId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
    const peer = await browser.newPage()
    try {
        const targetId = await joinSocial(peer, 'Spark opponent')
        const x = await approachOpponent(page, peer, targetId)
        const inputs = await actWhileSteering(page, sent, x, async (touch) => {
            // Start a real cast so the next, targeted spark must queue behind it.
            await page.evaluate(() =>
                window.__ratataTest!.send({ type: 'use_ability', abilityId: 'spark' })
            )
            await touch.press('.hotbar-slot[aria-label^="2:"]')
            await page.waitForFunction(
                () => {
                    const queued = window.__ratataTest!.getState().player!.control?.action
                    return queued?.kind === 'ability' && queued.abilityId === 'spark'
                },
                undefined,
                { timeout: 5000 }
            )
        })
        expect(
            events.filter(
                (event) =>
                    event.actorId === actorId &&
                    event.abilityId === 'spark' &&
                    event.phase === 'completed'
            )
        ).toHaveLength(2)
        expect(inputs).toMatchObject([
            { type: 'use_ability', abilityId: 'spark' },
            {
                type: 'auto_action',
                action: { kind: 'ability', abilityId: 'spark', targetId, once: true },
            },
            { type: 'move_input', axis: { x, y: 0 } },
            { type: 'move_input', axis: { x: 0, y: 0 } },
        ])
    } finally {
        await peer.close()
    }
}

async function checkSniperShot({ page }: { page: Page }) {
    test.setTimeout(180_000)
    const initial = captureInitialSnapshot(page)
    const events = recordEvents(page)
    const sent = await joinMobile(page, 'Touch archer', 'ranger')
    const hero = await page.evaluate(() => window.__ratataTest!.getState().player!)
    // Keep the merchant in the narrow viewport when approaching the shop entrance.
    expect(await page.evaluate(() => window.__ratataGameDebug?.setCameraZoom?.(1))).toBe(true)
    await equipStarterBow(page, initial()!)
    try {
        await walkTo(page, hero.position, 1)
        const inputs = await actWhileSteering(page, sent, 1, async (touch) => {
            await touch.press('.hotbar-slot[aria-label^="3:"]')
            const phases = () =>
                events
                    .filter(
                        (event) =>
                            event.kind === 'attack' &&
                            event.actorId === hero.id &&
                            event.abilityId === 'sniper_shot'
                    )
                    .map((event) => event.phase)
            await expect.poll(phases, { intervals: [20] }).toEqual(['started', 'completed'])
        })
        expect(inputs).toMatchObject([
            { type: 'use_ability', abilityId: 'sniper_shot' },
            { type: 'move_input', axis: { x: 1, y: 0 } },
            { type: 'move_input', axis: { x: 0, y: 0 } },
        ])
    } finally {
        await waitForAttackIdle(page)
        await returnStarterBow(page)
    }
}

async function approachOpponent(page: Page, peer: Page, targetId: string) {
    const meeting = await peer.evaluate(() => window.__ratataTest!.getState().player!.position)
    await page.bringToFront()
    const origin = await page.evaluate(() => window.__ratataTest!.getState().player!.position)
    const result = await page.evaluate(
        (point) => window.__ratataTest!.navigate(point, { tolerance: 0 }),
        meeting
    )
    expect(result.status, result.reason).toBe('arrived')
    await page.evaluate(
        (id) =>
            window.__ratataTest!.send({
                type: 'set_personal_hostility',
                targetId: id,
                hostile: true,
            }),
        targetId
    )
    await page.waitForFunction(
        (id) =>
            window.__ratataTest!.getState().snapshot?.characters.find((actor) => actor.id === id)
                ?.personalHostile,
        targetId
    )
    await page.locator('.touch-hostile').tap()
    await expect(selectedWorldTarget(page)).toHaveAttribute(
        'data-selected-target-key',
        `character:${targetId}`
    )
    // Walk back towards the previous spawn, away from the cemetery fence.
    return origin.x < meeting.x ? -1 : 1
}
