import {
    healthNeedsRestoration,
    healthPercent,
    type ServerMessage,
} from '@my-game-ratata/contracts'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { joinSocial, selectSocialTarget } from './social-helpers'
import { walkTo } from './world-navigation'
import { selectedWorldTarget } from './world-target-ui'

test.describe('shared gameplay controls', () => {
    test.setTimeout(60_000)
    for (const mobile of [false, true]) {
        test(`rebinds default slots and casts with the keyboard (${mobile ? 'mobile' : 'desktop'})`, async ({
            page,
        }, info) => {
            await page.setViewportSize(
                mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }
            )
            await joinSocial(page, `keys-${info.workerIndex}-${mobile}`, 'arcanist')
            const hud = page.locator('.game-player-status')
            await expect(hud.locator('.hud-frame')).toBeVisible()
            await expect(hud.getByRole('list', { name: 'Эффекты игрока' })).toHaveCount(0)
            await expect(hud.getByText('Всё в порядке', { exact: true })).toHaveCount(0)
            const slots = page
                .getByLabel('Быстрые действия')
                .getByRole('button', { name: /^[1-4]:/ })
            await expect(slots).toHaveCount(4)
            await expect(slots.nth(0)).toHaveAccessibleName(/1: Удар ножом/)
            await expect(slots.nth(2)).toHaveAccessibleName(/3: Барьер/)
            await page.keyboard.press('Shift+Digit1')
            await expect(page.getByRole('dialog', { name: 'Назначить слот 1' })).toBeVisible()
            // Mage order: spark, barrier. WASD is handled by the picker.
            const position = await page.evaluate(
                () => window.__ratataTest?.getState().player?.position
            )
            await page.keyboard.press('KeyS')
            await page.keyboard.press('Enter')
            await expect(slots.nth(0)).toHaveAccessibleName(/1: Барьер/)
            expect(
                await page.evaluate(() => window.__ratataTest?.getState().player?.position)
            ).toEqual(position)
            await page.keyboard.press('Digit1')
            await expectPrivateBarrier(page)
            await expectDisclosedBarrier(hud, mobile)
            await expectSelfSelection(page, hud, mobile)
            await expect(slots.nth(0).locator('.hotbar-cooldown')).toBeVisible()
            await page.keyboard.press('Shift+Digit4')
            await page.keyboard.press('ArrowDown')
            await page.keyboard.press('ArrowDown')
            await page.keyboard.press('ArrowDown')
            await page.keyboard.press('Enter')
            await expect(slots.nth(3)).toHaveAccessibleName(/4: Яблоко/)
            const box = await page.getByLabel('Быстрые действия').boundingBox()
            expect(box?.x).toBeGreaterThanOrEqual(0)
            expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(mobile ? 390 : 1280)
        })
    }
})

test('forms a party, cancels follow on manual input and allows a deliberate hit on an ally', async ({
    browser,
}, info) => {
    test.setTimeout(60_000)
    const firstContext = await browser.newContext()
    const secondContext = await browser.newContext()
    const first = await firstContext.newPage()
    const second = await secondContext.newPage()
    const events = observeCombat(first)
    try {
        const firstId = await joinSocial(first, `party-a-${info.workerIndex}`, 'cleric')
        const secondId = await joinSocial(second, `party-b-${info.workerIndex}`, 'vanguard')
        await first.evaluate(
            (targetId) => window.__ratataTest!.send({ type: 'party_invite', targetId }),
            secondId
        )
        await expect
            .poll(() =>
                second.evaluate(
                    () => window.__ratataTest!.getState().snapshot?.party?.invitations.length
                )
            )
            .toBe(1)
        await second.evaluate(
            (targetId) => window.__ratataTest!.send({ type: 'party_invite', targetId }),
            firstId
        )
        await expect
            .poll(() =>
                second.evaluate(
                    () => window.__ratataTest!.getState().snapshot?.party?.invitations.length
                )
            )
            .toBe(1)
        await second.evaluate(() => {
            const invitationId = window.__ratataTest!.getState().snapshot!.party!.invitations[0]!.id
            window.__ratataTest!.send({ type: 'party_answer', invitationId, accept: true })
        })
        const party = first.getByLabel('Мой отряд')
        await expect(party.getByRole('button', { pressed: false })).toHaveCount(2)
        await expect(first.getByRole('img', { name: 'Лидер', exact: true })).toHaveCount(1)
        await expect(party).not.toContainText('100%')
        await expect(party.locator('.party-member__health').first()).toHaveAttribute(
            'aria-valuenow',
            '100'
        )
        await first.evaluate(
            (targetId) => window.__ratataTest!.send({ type: 'follow', targetId }),
            secondId
        )
        await expect
            .poll(() => first.evaluate(() => window.__ratataTest!.getState().player?.control?.mode))
            .toBe('follow')
        await first.keyboard.press('KeyW')
        await expect
            .poll(() => first.evaluate(() => window.__ratataTest!.getState().player?.control?.mode))
            .toBe('none')
        await hitPartyMember(first, second, firstId, secondId, party, events)
        await leaveParty(first)
    } finally {
        await firstContext.close()
        await secondContext.close()
    }
})

test('basic attack swings with self selected and hits after selecting a declared enemy', async ({
    page,
    browser,
}, info) => {
    test.setTimeout(60_000)
    const events = observeCombat(page)
    const playerId = await joinSocial(page, `city-combat-${info.workerIndex}`)
    // A roaming merchant can leave interaction range while the hero walks to its spawn.
    const peer = await browser.newPage()
    try {
        const targetId = await joinSocial(peer, `opponent-${info.workerIndex}`)
        const meeting = await peer.evaluate(() => window.__ratataTest!.getState().player!.position)
        await page.bringToFront()
        const arrival = await page.evaluate(
            (point) => window.__ratataTest!.navigate(point, { tolerance: 0 }),
            meeting
        )
        expect(arrival.status, arrival.reason).toBe('arrived')
        await checkBasicAttack(page, playerId, targetId, events)
    } finally {
        await peer.close()
    }
})

async function checkBasicAttack(
    page: Page,
    playerId: string,
    targetId: string,
    events: CombatEvent[]
) {
    const snapshot = () =>
        page.evaluate(
            (id) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.characters.find((actor) => actor.id === id),
            targetId
        )
    await expect.poll(snapshot).toMatchObject({ id: targetId, relationship: 'friendly' })
    const before = (await snapshot())!
    await selectSocialTarget(page, targetId)
    await page.keyboard.press('KeyF')
    await page.getByRole('menuitem', { name: 'Объявить врагом', exact: true }).click()
    await expect.poll(snapshot).toMatchObject({ personalHostile: true })

    // Keep the opponent within knife reach, but behind the forward swing.
    const tileHeight = await page.evaluate(
        () => window.__ratataTest!.getState().location!.map.tileHeight
    )
    const { x, y } = before.position
    await walkTo(page, { x, y: y + tileHeight / 2 }, 0)
    expect(await page.evaluate(() => window.__ratataTest!.getState().player!.facing)).toBe('down')
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyQ')
    await expect(selectedWorldTarget(page)).toHaveAttribute(
        'data-selected-target-key',
        `character:${playerId}`
    )
    await page.keyboard.press('Digit1')
    await expectForwardMiss(page, playerId, playerId, events)
    expect(healthPercent((await snapshot())!.health)).toBe(healthPercent(before.health))
    await page.keyboard.press('Escape')
    await expect(selectedWorldTarget(page)).toHaveCount(0)
    await page.keyboard.press('KeyE')
    await expect(selectedWorldTarget(page)).toHaveAttribute(
        'data-selected-target-key',
        `character:${targetId}`
    )
    const targetPanel = page.getByRole('region', { name: 'Выбранная цель' })
    await expect(targetPanel).toHaveAttribute('data-target-key', `character:${targetId}`)
    await expect(targetPanel).toHaveAttribute('data-selection-source', 'manual')
    await expect(targetPanel.getByRole('progressbar')).not.toHaveAttribute(
        'aria-valuetext',
        /\d+\/\d+/
    )
    await hitDeclaredEnemy(page, playerId, targetId, events)
    await expect
        .poll(async () => healthPercent((await snapshot())!.health), { timeout: 10_000 })
        .toBeLessThan(healthPercent(before.health))
    await page.keyboard.press('Escape')
    await expect(targetPanel).toHaveCount(0)
}

async function hitDeclaredEnemy(
    page: Page,
    playerId: string,
    targetId: string,
    events: CombatEvent[]
) {
    // A single press can legitimately be dodged. Never repeat a missing or misdirected swing.
    for (let attempt = 0; attempt < 5; attempt++) {
        const start = events.length
        await page.keyboard.press('Digit1')
        const outcome = () =>
            events
                .slice(start)
                .find(
                    ({ event }) =>
                        event.actorId === playerId &&
                        ['damage', 'miss', 'parry'].includes(event.kind)
                )
        await expect.poll(outcome).toBeDefined()
        const { event, serverTime } = outcome()!
        expect(event).toMatchObject({ targetId, attackOrigin: 'basic', delivery: 'melee_physical' })
        if (event.kind === 'damage') return
        await waitForRecovery(page, serverTime)
    }
    throw new Error('All five basic attacks were defended')
}

async function hitPartyMember(
    first: Page,
    second: Page,
    playerId: string,
    targetId: string,
    party: Locator,
    events: CombatEvent[]
) {
    await first.bringToFront()
    expect(
        await first.evaluate(
            (id) =>
                window.__ratataTest!.navigate(
                    { targetKey: `character:${id}` },
                    { tolerance: 24, timeoutMs: 15_000 }
                ),
            targetId
        )
    ).toMatchObject({ status: 'arrived' })
    const ally = party.getByRole('button', { name: /party-b-/u })
    await ally.click()
    await expect(selectedWorldTarget(first)).toHaveAttribute(
        'data-selected-target-key',
        `character:${targetId}`
    )
    const target = () =>
        first.evaluate(
            (id) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.characters.find((actor) => actor.id === id),
            targetId
        )
    await first.locator('canvas[data-game-canvas=true]').focus()
    expect(await target()).toMatchObject({ relationship: 'friendly' })
    await first.keyboard.press('Digit1')
    await expectForwardMiss(first, playerId, targetId, events)
    expect(healthNeedsRestoration((await target())!.health)).toBe(false)
    await first.keyboard.press('KeyF')
    const declare = first.getByRole('menuitem', { name: 'Объявить врагом', exact: true })
    await expect(declare).toBeVisible()
    expect(await target()).toMatchObject({ relationship: 'friendly' })
    await declare.click()
    await expect.poll(target).toMatchObject({ personalHostile: true, relationship: 'hostile' })

    await first.keyboard.press('KeyF')
    await first.getByRole('menuitem', { name: 'Снять свою враждебность', exact: true }).click()
    await expect.poll(target).toMatchObject({ relationship: 'friendly' })
    await first.keyboard.press('KeyF')
    await declare.click()
    await expect.poll(target).toMatchObject({ personalHostile: true })

    const wounded = async () =>
        healthNeedsRestoration(
            await second.evaluate(() => window.__ratataTest!.getState().player!.health)
        )
    expect(await wounded()).toBe(false)
    await first.keyboard.press('Digit1')
    await first.keyboard.press('Digit1')
    await expect.poll(wounded, { timeout: 10_000 }).toBe(true)
    await first.keyboard.press('Escape')
    await expect(party.getByRole('button', { name: /party-b-/u })).toBeVisible()
}

type CombatEvent = Extract<ServerMessage, { type: 'event' }>

function observeCombat(page: Page): CombatEvent[] {
    const events: CombatEvent[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(String(payload)) as ServerMessage
            if (message.type === 'event') events.push(message)
        })
    })
    return events
}

async function expectForwardMiss(
    page: Page,
    actorId: string,
    selectedId: string,
    events: CombatEvent[]
): Promise<void> {
    const miss = () =>
        events.find(({ event }) => event.actorId === actorId && event.kind === 'miss')
    await expect.poll(miss).toMatchObject({ event: { hitQuality: 'miss' } })
    expect(miss()!.event).not.toHaveProperty('targetId')
    await expect(selectedWorldTarget(page)).toHaveAttribute(
        'data-selected-target-key',
        `character:${selectedId}`
    )
    await waitForRecovery(page, miss()!.serverTime)
}

async function waitForRecovery(page: Page, resolvedAt: number) {
    await page.waitForFunction((time) => {
        const { snapshot, player } = window.__ratataTest!.getState()
        return snapshot && snapshot.serverTime >= time && player?.cooldowns.attackMsLeft === 0
    }, resolvedAt)
}

async function leaveParty(page: Page): Promise<void> {
    const party = page.getByLabel('Мой отряд')
    await party.getByRole('button', { name: 'Покинуть отряд', exact: true }).click()
    await expect(party).toHaveCount(0)
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot?.party?.partyId))
        .toBeNull()
}

async function expectDisclosedBarrier(hud: Locator, mobile: boolean): Promise<void> {
    const strip = hud.locator('.player-effects-strip')
    const effects = strip.getByRole('list', { name: 'Эффекты игрока' })
    const barrier = effects.getByRole('button', { name: /Магический барьер/ })
    const detail = strip.locator('[data-player-effect-detail]')
    await expect(barrier).toHaveAttribute('data-player-effect', 'barrier')
    await expect(barrier).toBeVisible()
    await expect(barrier).toHaveAttribute('aria-expanded', 'false')
    await expect(detail).toHaveCount(0)
    await barrier.press('Enter')
    await expect(barrier).toHaveAttribute('aria-expanded', 'true')
    await expect(detail).toContainText('Магический барьер')

    const frameBounds = (await hud.locator('.game-player-status__vitals').boundingBox())!
    const stripBounds = (await strip.boundingBox())!
    const stripRight = stripBounds.x + stripBounds.width
    if (mobile) {
        expect(stripBounds.y).toBeGreaterThanOrEqual(frameBounds.y + frameBounds.height)
        expect(stripRight).toBeCloseTo(frameBounds.x + frameBounds.width, 1)
    } else {
        expect(stripRight).toBeLessThanOrEqual(frameBounds.x)
        expect(stripBounds.y).toBeCloseTo(frameBounds.y, 1)
    }
}

async function expectSelfSelection(page: Page, hud: Locator, mobile: boolean): Promise<void> {
    const selfId = await page.evaluate(() => window.__ratataTest!.getState().localPlayerId)
    const selected = selectedWorldTarget(page)
    const target = hud.getByRole('region', { name: 'Выбранная цель' })
    const playerFrame = hud.locator('.game-player-status__vitals')
    await page.locator('canvas[data-game-canvas=true]').focus()
    await expect(target).toHaveCount(0)
    await page.keyboard.press('KeyQ')
    await expect(hud.locator('[data-player-effect-detail="barrier"]')).toBeVisible()
    await expect(selected).toHaveAttribute('data-selected-target-key', `character:${selfId}`)
    await expect(target).toHaveAttribute('data-target-key', `character:${selfId}`)
    await expect(target).toHaveAttribute('data-selection-source', 'manual')
    const targetBox = (await target.boundingBox())!
    const playerBox = (await playerFrame.boundingBox())!
    if (mobile) {
        expect(targetBox.y).toBeGreaterThanOrEqual(playerBox.y + playerBox.height)
    } else {
        expect(targetBox.x + targetBox.width).toBeLessThanOrEqual(playerBox.x)
    }
    await page.keyboard.press('KeyQ')
    await expect(selected).toHaveCount(0)
    await expect(target).toHaveCount(0)
}

async function expectPrivateBarrier(page: Page): Promise<void> {
    await expect
        .poll(() =>
            page.evaluate(
                () => window.__ratataTest?.getState().player?.abilities?.barrier?.expiresAt ?? 0
            )
        )
        .toBeGreaterThan(0)
    expect(
        await page.evaluate(() => window.__ratataTest!.getState().player?.abilities?.barrier)
    ).not.toHaveProperty('remaining')
}
