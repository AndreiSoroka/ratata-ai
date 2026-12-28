import type { ClientMessage, HeroClass } from '@my-game-ratata/contracts'
import { type Browser, expect, type Page, test } from '@playwright/test'

import { recordEvents } from './debug-world-dungeon-fixtures'
import { joinSocial } from './social-helpers'
import { selectedWorldTarget } from './world-target-ui'

const portrait = { width: 390, height: 844 }
test.use({ hasTouch: true, viewport: portrait })
test.setTimeout(60_000)

async function joinMobile(page: Page, name: string, heroClass?: HeroClass) {
    const sent: ClientMessage[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framesent', ({ payload }) => {
            if (typeof payload !== 'string') return
            const command = JSON.parse(payload) as ClientMessage
            if (command.type !== 'join') sent.push(command)
        })
    })
    await joinSocial(page, name, heroClass)
    // The test-only panel occupies the same corner as the stick.
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })
    await expect(page.locator('.touch-stick')).toBeVisible()
    return sent
}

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

async function checkPartyLayout(page: Page, peer: Page, peerId: string) {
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
}

test.describe('native multi-touch', () => {
    // eslint-disable-next-line playwright/no-skipped-test -- Only Chromium exposes CDP.
    test.skip(
        ({ browserName }) => browserName !== 'chromium',
        'Touch sequences require Chromium CDP'
    )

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
            const inputs = await actWhileSteering(page, sent, x, 'attack')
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

async function checkQueuedSpark({ page, browser }: { page: Page; browser: Browser }) {
    const events = recordEvents(page)
    const sent = await joinMobile(page, 'Touch caster', 'arcanist')
    const actorId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
    const peer = await browser.newPage()
    try {
        const targetId = await joinSocial(peer, 'Spark opponent')
        const x = await approachOpponent(page, peer, targetId)
        const inputs = await actWhileSteering(page, sent, x, 'spark')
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

async function actWhileSteering(
    page: Page,
    sent: ClientMessage[],
    x: number,
    action: 'attack' | 'spark'
) {
    const touch = await stickGesture(page)
    await touch.start()
    await touch.drag(x, 0)
    await page.waitForFunction(
        (direction) => window.__ratataTest!.getState().player!.velocity.x * direction > 0,
        x
    )
    const before = sent.length
    if (action === 'spark') {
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
    } else await touch.press('.touch-primary')
    await expect.poll(() => axes(sent.slice(before)).at(-1), { intervals: [20] }).toEqual([x, 0])
    await page.waitForFunction(
        (direction) => {
            const player = window.__ratataTest!.getState().player!
            return player.control?.mode === 'none' && player.velocity.x * direction > 0
        },
        x,
        { timeout: 5000 }
    )
    await touch.end()
    await expectStopped(page)
    const inputs = [
        'attack',
        'use_ability',
        'auto_action',
        'move_input',
        'move_to',
        'cancel_control',
        'release_input',
    ]
    return sent.slice(before).filter(({ type }) => inputs.includes(type))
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

function axes(sent: ClientMessage[]) {
    return sent
        .filter((command) => command.type === 'move_input')
        .map(({ axis }) => [axis.x, axis.y])
}

async function expectStopped(page: Page) {
    const tick = await page.evaluate(() => window.__ratataTest!.getState().snapshot!.tick)
    await page.waitForFunction((after) => {
        const { player, snapshot } = window.__ratataTest!.getState()
        return (
            snapshot!.tick > after + 2 &&
            player!.velocity.x === 0 &&
            player!.velocity.y === 0 &&
            player!.path.length === 0
        )
    }, tick)
}

async function stickGesture(page: Page) {
    const client = await page.context().newCDPSession(page)
    async function center(selector: string, id: number) {
        const box = await page.locator(selector).boundingBox()
        if (!box) throw new Error(`Missing ${selector}`)
        return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const origin = await center('.touch-stick', 1)
    let thumb = origin
    const dispatch = (
        type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
        ...touchPoints: (typeof origin)[]
    ) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
    return {
        start: () => dispatch('touchStart', origin),
        drag(x: number, y: number) {
            thumb = { id: origin.id, x: origin.x + 36 * x, y: origin.y + 36 * y }
            return dispatch('touchMove', thumb)
        },
        press: async (selector: string) => dispatch('touchStart', thumb, await center(selector, 2)),
        end: () => dispatch('touchEnd'),
        cancel: () => dispatch('touchCancel'),
    }
}
