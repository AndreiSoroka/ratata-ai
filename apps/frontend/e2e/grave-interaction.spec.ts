import {
    type GameEventPayload,
    resourceNeedsRestoration,
    type ResourceSnapshot,
    type Vector2,
} from '@my-game-ratata/contracts'
import { expect, type Page, test, type TestInfo } from '@playwright/test'

import {
    collectRitualBone,
    defendRitual,
    maintainShot,
    nearestRitualThreat,
    withdrawRangers,
} from './grave-defense'
import {
    attachBrowserDiagnostics,
    attachCombatFailure,
    captureBrowserDiagnostics,
    capturePrayerManaAtStart,
    capturePurificationTargets,
    captureWorldDamage,
} from './grave-diagnostics'
import { approachObservedGrave, scoutGrave, travelParty } from './grave-targeting'
import { selectedWorldTarget } from './world-target-ui'

const cases = [
    // Final-death scenarios use the north; each ritual gets its own authored source.
    { mobile: false, direction: 'west', viewport: { width: 1280, height: 800 } },
    { mobile: true, direction: 'south', viewport: { width: 390, height: 844 } },
] as const
for (const { mobile, direction, viewport } of cases) {
    test(`attacks and explicitly purifies an observed grave (${mobile ? 'mobile' : 'desktop'})`, async ({
        page,
        context,
    }, info) => {
        // Leave the ritual its full deadline after travel and clearing the guards.
        test.setTimeout(420_000)
        await page.setViewportSize(viewport)
        const rangers = await Promise.all(Array.from({ length: 4 }, () => context.newPage()))
        const diagnostics = captureBrowserDiagnostics([page, ...rangers])
        const worldDamage = captureWorldDamage(page)
        const purificationTargets = capturePurificationTargets(page)
        const manaAtStart = capturePrayerManaAtStart(page)
        try {
            await Promise.all(
                rangers.map((ranger) => ranger.setViewportSize({ width: 480, height: 360 }))
            )
            await join(page, 'cleric')
            for (const [index, ranger] of rangers.entries())
                await join(ranger, 'ranger', String(index))
            const sourcePosition = await travelParty([page, ...rangers], direction)
            await scoutGrave(rangers, sourcePosition)
            const grave = await clearGraveApproach(rangers, sourcePosition)
            const ranger = await livingRanger(rangers)
            await approachSource(page, grave)
            await shootGrave(page, ranger, grave!, worldDamage)
            await withdrawRangers(rangers, grave!.position)
            await approachObservedGrave(page, grave!.key)
            await page.screenshot({ path: info.outputPath('grave-active.png') })
            await inspectGrave(page, mobile, info)
            await startPurification(page, mobile)
            await expect.poll(() => purificationTargets).toEqual([grave!.id])
            await expect
                .poll(() =>
                    page.evaluate(
                        () => window.__ratataTest!.getState().player?.abilities?.casting?.mode
                    )
                )
                .toBe('purify_grave')
            await expect
                .poll(() =>
                    page.evaluate(() => {
                        const { player } = window.__ratataTest!.getState()
                        const cast = player?.abilities?.casting
                        const zone = window.__ratataGameDebug
                            ?.prayerAreas?.()
                            .find((area) => area.actorId === player?.id)
                        return zone?.abilityId === 'pray' && zone.radius === cast?.radius
                    })
                )
                .toBe(true)
            await expect(page.locator('.control-status')).toHaveCount(0)
            const casting = await page.evaluate(() => window.__ratataTest!.getState().player!)
            await cancelRitual(page, mobile)
            expect(casting.resourceChecks?.prayers.pray.purify_grave).toBe('ready')
            expect(casting.resources.mana.kind).toBe('percent')
            await expect
                .poll(() =>
                    page.evaluate(() => window.__ratataTest!.getState().player?.abilities?.casting)
                )
                .toBeNull()
            await expectLocalPrayerAreaCleared(page)
            expect(
                await page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot!.graves!.find((grave) => grave.id === id)!.phase,
                    grave!.id
                )
            ).toBe('active')
            await expect
                .poll(() =>
                    page.evaluate(
                        () => window.__ratataTest!.getState().player?.abilities?.cooldowns.pray ?? 0
                    )
                )
                .toBe(0)
            await approachObservedGrave(page, grave!.key)
            await startPurification(page, mobile)
            await expect.poll(() => purificationTargets).toEqual([grave!.id, grave!.id])
            await page.screenshot({ path: info.outputPath('grave-channel.png') })
            await completePurification(page, rangers, grave!.id, grave!.position)
            await expectLocalPrayerAreaCleared(page)
            expect(
                await page.evaluate(
                    (key) =>
                        window.__ratataTest!.observe().targets.some((target) => target.key === key),
                    grave!.key
                )
            ).toBe(false)
            const finished = await page.evaluate(() => window.__ratataTest!.getState().player!)
            expect(finished.resources.mana.kind).toBe('percent')
            expect(manaAtStart.length).toBeGreaterThanOrEqual(2)
            expect(manaAtStart.every(resourceNeedsRestoration)).toBe(true)
            await expect(selectedWorldTarget(page)).toHaveCount(0)
            await page.screenshot({ path: info.outputPath('grave-purified.png') })
            await attachOutcome(
                page,
                ranger,
                info,
                grave!.id,
                casting.resources.mana,
                finished.resources.mana
            )
            expect(await page.evaluate(() => window.__ratataTest!.getState().player?.alive)).toBe(
                true
            )
        } catch (error) {
            await attachBrowserDiagnostics(info, error, diagnostics)
            await attachCombatFailure([page, ...rangers], info)
            throw error
        } finally {
            await Promise.all(rangers.map((ranger) => ranger.close()))
        }
    })
}

async function expectLocalPrayerAreaCleared(page: Page): Promise<void> {
    await expect
        .poll(() =>
            page.evaluate(() => {
                const { localPlayerId } = window.__ratataTest!.getState()
                return window.__ratataGameDebug
                    ?.prayerAreas?.()
                    .some((area) => area.actorId === localPlayerId)
            })
        )
        .toBe(false)
}

async function completePurification(
    page: Page,
    rangers: Page[],
    id: string,
    position: { x: number; y: number }
): Promise<void> {
    const identity = await page.evaluate(() => window.__ratataTest!.getState().player!.id)
    await repeatPurification(page, id)
    const deadline = Date.now() + 210_000
    let last: Awaited<ReturnType<typeof ritualState>> | undefined
    while (Date.now() < deadline) {
        await defendRitual(rangers, position)
        last = await ritualState(page, id)
        expect(last.identity, `Ritual identity lost: ${JSON.stringify(last)}`).toBe(identity)
        expect(last.alive, `Ritual caster defeated: ${JSON.stringify(last)}`).toBe(true)
        if (last.phase === 'purified') break
        if (last.control?.mode === 'none' && last.stunMsLeft === 0)
            await repeatPurification(page, id)
        await page.evaluate(
            (after) => window.__ratataTest!.waitFor({ type: 'tick', after }, { timeoutMs: 1000 }),
            last.tick
        )
    }
    expect(last?.phase, `Ritual stalled: ${JSON.stringify(last)}`).toBe('purified')
    expect(last?.purification).toEqual({ completed: 5, required: 5 })
    await page.evaluate(() => {
        const api = window.__ratataTest!
        api.send({ type: 'cancel_control' })
        if (api.getState().player?.abilities?.casting) api.send({ type: 'cancel_prayer' })
    })
}

async function repeatPurification(page: Page, id: string): Promise<void> {
    await page.evaluate(
        (id) =>
            window.__ratataTest!.send({
                type: 'auto_action',
                action: {
                    kind: 'prayer',
                    abilityId: 'pray',
                    targeting: { mode: 'triage', preferredGrave: { kind: 'grave', id } },
                },
            }),
        id
    )
}

function ritualState(page: Page, id: string) {
    return page.evaluate((id) => {
        const { player, snapshot, notice } = window.__ratataTest!.getState()
        const grave = snapshot?.graves?.find((grave) => grave.id === id)
        return {
            identity: player?.id,
            alive: player?.alive,
            stunMsLeft: player?.cooldowns.stunMsLeft,
            control: player?.control,
            notice,
            tick: snapshot!.tick,
            phase: grave?.phase,
            purification: grave?.purification,
        }
    }, id)
}

async function approachSource(
    page: Page,
    grave: { key: string; position: { x: number; y: number } }
): Promise<void> {
    const reached = await page.evaluate(
        (position) =>
            window.__ratataTest!.navigate(
                { x: position.x, y: position.y + 104 },
                { timeoutMs: 20_000 }
            ),
        grave.position
    )
    expect(reached.status, reached.reason).toBe('arrived')
    expect(
        await page.evaluate(
            (key) => window.__ratataTest!.observe().targets.some((target) => target.key === key),
            grave.key
        )
    ).toBe(true)
}

async function attachOutcome(
    page: Page,
    ranger: Page,
    info: TestInfo,
    id: string,
    manaDuringChannel: ResourceSnapshot,
    manaAfterCompletion: ResourceSnapshot
): Promise<void> {
    await expect
        .poll(() =>
            ranger.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.graves?.find((grave) => grave.id === id)?.phase,
                id
            )
        )
        .toBe('purified')
    await info.attach('grave-outcome', {
        contentType: 'application/json',
        body: JSON.stringify({
            manaDuringChannel,
            manaAfterCompletion,
            grave: await page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.graves?.find((grave) => grave.id === id),
                id
            ),
        }),
    })
}

async function inspectGrave(page: Page, mobile: boolean, info: TestInfo): Promise<void> {
    const prompt = page.getByRole('button', { name: /^F Могила(?:$| ·)/u })
    await expect(prompt).toBeVisible()
    if (mobile) {
        const bounds = await prompt.boundingBox()
        const hotbar = await page.locator('.hotbar__tray').boundingBox()
        expect(bounds).not.toBeNull()
        expect(hotbar).not.toBeNull()
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(hotbar!.y)
        await prompt.click()
    } else {
        await page.locator('canvas[data-game-canvas=true]').focus()
        await page.keyboard.press('KeyF')
    }
    await expect(selectedWorldTarget(page)).toHaveAttribute('data-selected-target-key', /^grave:/)
    const grave = { name: 'Могила', exact: true } as const
    const panel = page.getByRole('dialog', grave).or(page.getByRole('region', grave))
    await expect(panel.getByLabel('Состояние могилы')).toContainText('Киркой быстрее')
    await expect(panel.getByRole('menuitem', { name: /^(?!Обыскать:)/u })).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('grave-menu.png') })
    if (mobile) await panel.getByRole('button', { name: 'Закрыть действия' }).click()
    else await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
}

async function startPurification(page: Page, mobile: boolean): Promise<void> {
    const prayer = page.locator('.hotbar__tray').getByRole('button', { name: /^2: /u })
    if (mobile) await prayer.click()
    else {
        await page.locator('canvas[data-game-canvas=true]').focus()
        await page.keyboard.press('Digit2')
    }
}

async function cancelRitual(page: Page, mobile: boolean): Promise<void> {
    const cancel = page.getByRole('button', { name: 'Прервать молитву' })
    if (mobile) {
        await cancel.evaluate(
            (button) => {
                if (!(button instanceof HTMLButtonElement) || button.textContent?.trim() !== '×')
                    throw new Error('Expected the mobile prayer cancel button')
                button.click()
            },
            undefined,
            { timeout: 1500 }
        )
    } else {
        await expect(cancel).toBeHidden()
        await page.keyboard.press('Escape')
    }
}
async function shootGrave(
    page: Page,
    ranger: Page,
    grave: { id: string; key: string; position: Vector2 },
    events: GameEventPayload[]
): Promise<void> {
    const first = events.length
    const before = await page.evaluate(
        (id) =>
            window.__ratataTest!.getState().snapshot!.graves!.find((grave) => grave.id === id)!
                .health,
        grave.id
    )
    expect(before.kind).toBe('percent')
    await ranger.evaluate(async ({ key, position }) => {
        const api = window.__ratataTest!
        // The solid tile just south of the grave blocks a shot at its center.
        const approach = await api.navigate(
            { x: position.x + 40, y: position.y },
            { timeoutMs: 15_000, tolerance: 2 }
        )
        if (approach.status !== 'arrived')
            throw new Error(`Shot approach ${approach.status}: ${approach.reason}`)
        if (!api.observe().targets.some((target) => target.key === key))
            throw new Error('The ranger cannot see the grave from the firing position')
    }, grave)
    await expect
        .poll(() =>
            ranger.evaluate(
                () => window.__ratataTest!.getState().player?.resourceChecks?.abilities.shot
            )
        )
        .toBe('ready')
    const actorId = await ranger.evaluate((id) => {
        const api = window.__ratataTest!
        api.send({
            type: 'auto_action',
            action: {
                kind: 'ability',
                abilityId: 'shot',
                target: { kind: 'grave', id },
                once: true,
            },
        })
        return api.getState().localPlayerId
    }, grave.id)
    const matchingHit = () =>
        events
            .slice(first)
            .find((event) => event.actorId === actorId && event.target?.id === grave.id)
    await expect.poll(matchingHit, { timeout: 10_000 }).toBeTruthy()
    expect(matchingHit()).not.toHaveProperty('amount')
    expect(matchingHit()?.hitQuality).toMatch(/weak|normal|strong|critical/)
    await page.evaluate(async () => {
        const api = window.__ratataTest!
        await api.waitFor({ type: 'tick', after: api.getState().snapshot!.tick })
    })
    await expect
        .poll(() =>
            page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.graves?.find((grave) => grave.id === id)?.health,
                grave.id
            )
        )
        .toMatchObject({ kind: 'percent' })
    await expect
        .poll(async () => {
            const health = await page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot!.graves!.find((grave) => grave.id === id)!.health,
                grave.id
            )
            return health.kind === 'percent' ? health.percent : 100
        })
        .toBeLessThanOrEqual(before.kind === 'percent' ? before.percent : 100)
    const hp = await page.evaluate(
        (id) =>
            window.__ratataTest!.getState().snapshot!.graves!.find((grave) => grave.id === id)!
                .health,
        grave.id
    )
    expect(hp.kind).toBe('percent')
    if (hp.kind === 'percent') {
        expect(Number.isInteger(hp.percent)).toBe(true)
        expect(hp.percent).toBeGreaterThan(0)
        expect(hp.percent).toBeLessThan(100)
    }
    await ranger.evaluate(() => {
        const api = window.__ratataTest!,
            player = api.getState().player!
        api.send({
            type: 'move_to',
            target: { x: player.position.x + 120, y: player.position.y + 80 },
        })
    })
}

async function join(page: Page, heroClass: 'cleric' | 'ranger', suffix = ''): Promise<void> {
    await page.goto('/?test=1')
    await page
        .getByRole('textbox', { name: 'Имя героя' })
        .fill(`grave-${heroClass}-${Date.now().toString(36)}${suffix}`)
    await page
        .getByRole('radio', { name: heroClass === 'cleric' ? 'Клирик' : 'Следопыт', exact: true })
        .check()
    await page.getByRole('button', { name: 'Войти', exact: true }).click()
    await page.waitForFunction(
        () => {
            const state = window.__ratataTest?.getState()
            return state?.mapReady === true && state.player?.alive === true
        },
        undefined,
        { timeout: 30_000 }
    )
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })
}

async function livingRanger(rangers: Page[]): Promise<Page> {
    for (const ranger of rangers) {
        if (await ranger.evaluate(() => window.__ratataTest!.getState().player?.alive))
            return ranger
    }
    throw new Error('The ordinary ranger party was defeated')
}
async function clearGraveApproach(
    rangers: Page[],
    position: Vector2
): Promise<{ id: string; key: string; position: { x: number; y: number } }> {
    const scout = await livingRanger(rangers)
    const sourceId = await scout.waitForFunction(
        ({ x, y }) =>
            window
                .__ratataTest!.getState()
                .snapshot?.graves?.find(
                    (grave) =>
                        grave.propId !== undefined &&
                        grave.phase === 'active' &&
                        grave.position.x === x &&
                        grave.position.y === y
                )?.id,
        position,
        { timeout: 10_000 }
    )
    const id = await sourceId.jsonValue()
    const grave = { id, key: `grave:${id}`, position }
    // Approach while fighting, rather than walking unarmed into the guardian's
    // patrol first. Each ranger keeps its own cardinal firing lane at Shot reach.
    // Earlier cases can leave distant mobs and create new death graves. Clear only
    // actual threats to this source, rediscovering them after each resolved death.
    for (let count = 0; count < 12; count++) {
        const threat = await nearestRitualThreat(rangers, grave.position, 260)
        if (!threat) return grave
        await expect
            .poll(
                async () => {
                    await Promise.all(
                        rangers.map((page, index) => maintainShot(page, threat.id, index))
                    )
                    const witnesses = await Promise.all(
                        rangers.map((ranger) =>
                            ranger.evaluate(
                                (id) =>
                                    window
                                        .__ratataTest!.getState()
                                        .snapshot?.characters.find((actor) => actor.id === id)
                                        ?.alive,
                                threat.id
                            )
                        )
                    )
                    return witnesses.includes(false)
                },
                { timeout: 45_000, intervals: [250] }
            )
            .toBe(true)
        if (threat.details.archetype === 'skeleton') await collectRitualBone(rangers, threat.id)
    }
    throw new Error('The ranger party did not clear the observed ritual area')
}
