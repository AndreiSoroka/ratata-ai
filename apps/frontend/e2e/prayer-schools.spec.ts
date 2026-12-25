import {
    ABILITY_DEFINITIONS,
    type GameEventPayload,
    healthPercent,
    type PrayerAbilityId,
    resourceFillPercent,
    type ServerMessage,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { selectedWorldTarget } from './world-target-ui'

const schools: PrayerAbilityId[] = ['pray_road', 'pray']
const unavailableSchools: PrayerAbilityId[] = ['pray_lantern', 'pray_grave']

for (const width of [390, 1280]) {
    const checkSupport = width === 1280 ? expectVeraSupport : undefined

    test(`learns Vera's two independent prayers and refuses unknown schools (${width}px)`, async ({
        page,
    }, info) => {
        test.setTimeout(120_000)
        const events = observePrayerEvents(page)
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/?test=1')
        await page.waitForFunction(() => Boolean(window.__ratataTest))
        await page.evaluate(
            (name) => window.__ratataTest!.join(name, 'ranger'),
            `schools-${width}-${info.project.name}`
        )
        await expect
            .poll(() =>
                page.evaluate(() =>
                    window
                        .__ratataTest!.observe()
                        .targets.some(
                            (target) =>
                                target.kind === 'building' && target.name === 'Часовня памяти'
                        )
                )
            )
            .toBe(true)
        await enterChapel(page)
        const teacher = await page.evaluate(() => {
            const api = window.__ratataTest!
            const observed = api
                .observe()
                .targets.find(
                    (target) => target.kind === 'character' && target.name === 'Сестра Вера'
                )!
            return api.getState().snapshot!.characters.find((actor) => actor.id === observed.id)!
        })
        const navigation = await page.evaluate(
            (id) =>
                window.__ratataTest!.navigate(
                    { targetKey: `character:${id}` },
                    { timeoutMs: 30_000, tolerance: 24 }
                ),
            teacher.id
        )
        expect(navigation.status).toBe('arrived')
        await selectAlly(page, teacher.nickname)
        await assertUnavailableLessons(page, teacher.id, events.rejectedLessons)
        const slots = page.getByLabel('Быстрые действия').getByRole('button', { name: /^[1-4]:/ })
        const roadPrayerInFourthSlot = new RegExp(`^4: ${ABILITY_DEFINITIONS.pray_road.name}`)
        await expect(slots.nth(3)).toHaveAccessibleName(/4: Пусто/)
        await learnPrayer(page, 'pray_road')
        await expect(slots.nth(3)).toHaveAccessibleName(roadPrayerInFourthSlot)
        await learnPrayer(page, 'pray')
        // A new ranger has a slingshot equipped, so the backup knife is unavailable.
        await expect(slots.nth(0)).toHaveAccessibleName(/^1: Удар оружием/)
        await expect(slots.nth(1)).toHaveAccessibleName(/^2: Быстрый выстрел/)
        await expect(slots.nth(2)).toHaveAccessibleName(/^3: Снайперский выстрел/)
        await expect(slots.nth(3)).toHaveAccessibleName(roadPrayerInFourthSlot)
        const player = await page.evaluate(() => window.__ratataTest!.getState().player!)
        expect(player.progression!.deity.id).toBe('road')
        expect(Object.keys(player.abilities!.prayers!)).toEqual(expect.arrayContaining(schools))
        for (const abilityId of unavailableSchools)
            expect(player.abilities!.known).not.toContain(abilityId)
        await checkSupport?.(page, teacher.id, events.combat)
        await page.keyboard.press('KeyF')
        await page.getByRole('menuitem', { name: 'Объявить врагом', exact: true }).click()
        await expect
            .poll(() =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot?.characters.find((candidate) => candidate.id === id)
                            ?.relationship,
                    teacher.id
                )
            )
            .toBe('hostile')
        for (const [index, abilityId] of schools.entries()) {
            await page.keyboard.press(`Shift+Digit${index + 1}`)
            const picker = page.getByRole('dialog', { name: `Назначить слот ${index + 1}` })
            const choice = picker.getByRole('button', {
                name: new RegExp(`${ABILITY_DEFINITIONS[abilityId].name} \\d+ MP`),
            })
            await expect(choice).toBeVisible()
            await choice.press('Enter')
            const slot = page.getByLabel('Быстрые действия').getByRole('button', {
                name: new RegExp(`^${index + 1}: ${ABILITY_DEFINITIONS[abilityId].name}`),
            })
            await expect(slot).toBeVisible()
            await castLearnedPrayer(page, abilityId, index + 1, teacher.id)
            await expect
                .poll(() =>
                    page.evaluate(
                        () => window.__ratataTest?.getState().player?.abilities?.lastPrayerAbilityId
                    )
                )
                .toBe(abilityId)
            await expect
                .poll(() =>
                    page.evaluate(() => window.__ratataTest?.getState().player?.abilities?.casting)
                )
                .toBeNull()
            await expect
                .poll(() =>
                    page.evaluate((id) => {
                        const player = window.__ratataTest?.getState().player
                        if (player?.abilities) return player.abilities.cooldowns[id] ?? 0
                    }, abilityId)
                )
                .toBe(0)
        }
        await expect
            .poll(() =>
                page.evaluate(() => window.__ratataTest?.getState().player?.progression?.deity.id)
            )
            .toBe('road')
        await page.screenshot({ path: info.outputPath(`vera-two-prayers-${width}.png`) })
    })
}

async function learnPrayer(page: Page, abilityId: PrayerAbilityId): Promise<void> {
    await page.keyboard.press('KeyF')
    const lesson = page.getByRole('menuitem', {
        name: `Изучить: ${ABILITY_DEFINITIONS[abilityId].name}`,
        exact: true,
    })
    await expect(lesson).toBeVisible()
    await lesson.press('Enter')
    await expect
        .poll(() =>
            page.evaluate(
                (id) => window.__ratataTest?.getState().player?.abilities?.known.includes(id),
                abilityId
            )
        )
        .toBe(true)
}

async function castLearnedPrayer(
    page: Page,
    abilityId: PrayerAbilityId,
    slot: number,
    hostileId: string
): Promise<void> {
    if (abilityId === 'pray_road') {
        const selected = selectedWorldTarget(page)
        const key = `character:${hostileId}`
        if ((await selected.count()) === 0) await page.keyboard.press('KeyE')
        await expect(selected).toHaveAttribute('data-selected-target-key', key)
    }
    await page.keyboard.press(`Digit${slot}`)
    if (abilityId === 'pray_road') {
        await expectRoadSong(page)
        await expect(selectedWorldTarget(page)).toHaveAttribute(
            'data-selected-target-key',
            `character:${hostileId}`
        )
    }
}

async function expectRoadSong(page: Page): Promise<void> {
    const song = page.getByRole('button', { name: 'Походная песня · восстановление EN ×5' })
    await expect(song).toBeVisible()
    await page.waitForFunction(
        () => {
            const player = window.__ratataTest?.getState().player
            const cast = player?.abilities?.casting
            const zone = window.__ratataGameDebug
                ?.prayerAreas?.()
                .find((area) => area.actorId === player?.id)
            return (
                cast?.abilityId === 'pray_road' &&
                cast.targetId === player?.id &&
                zone?.abilityId === cast.abilityId &&
                zone.radius === cast.radius
            )
        },
        undefined,
        { timeout: 5000 }
    )
}

async function expectVeraSupport(
    page: Page,
    veraId: string,
    combat: GameEventPayload[]
): Promise<void> {
    const player = () => page.evaluate(() => window.__ratataTest!.getState().player!)
    const recipient = await player()
    expect(healthPercent(recipient.health)).toBe(100)
    expect(resourceFillPercent(recipient.resources.energy)).toBe(100)
    const veraCasts = () =>
        combat.filter(({ actorId, kind }) => actorId === veraId && kind === 'cast')
    const previousCasts = veraCasts()
    await observeIdleVera(page, veraId)
    expect(veraCasts()).toEqual(previousCasts)

    await page.evaluate(() => window.__ratataTest!.send({ type: 'use_ability', abilityId: 'shot' }))
    await expect
        .poll(() => combat)
        .toContainEqual(
            expect.objectContaining({ actorId: recipient.id, abilityId: 'shot', phase: 'started' })
        )
    const roadCasts = () => veraCasts().slice(previousCasts.length)
    await expect.poll(roadCasts).toMatchObject([
        { abilityId: 'pray_road', targetId: recipient.id, phase: 'started' },
        { abilityId: 'pray_road', targetId: recipient.id, phase: 'completed' },
    ])
    await expect.poll(async () => resourceFillPercent((await player()).resources.energy)).toBe(100)
    await observeIdleVera(page, veraId)
    expect(roadCasts()).toHaveLength(2)
}

async function observeIdleVera(page: Page, veraId: string): Promise<void> {
    const serverTime = await page.evaluate(
        () => window.__ratataTest!.getState().snapshot!.serverTime
    )
    await page.waitForFunction(
        ({ veraId, until }) => {
            const snapshot = window.__ratataTest!.getState().snapshot
            const vera = snapshot?.characters.find(({ id }) => id === veraId)
            return (snapshot?.serverTime ?? 0) >= until && vera?.abilities?.casting === null
        },
        { veraId, until: serverTime + ABILITY_DEFINITIONS.pray_road.windupMs },
        { timeout: 8000 }
    )
}

async function selectAlly(page: Page, name: string): Promise<void> {
    const selected = selectedWorldTarget(page)
    const count = await page.evaluate(() => window.__ratataTest!.observe().targets.length + 1)
    for (let index = 0; index < count; index += 1) {
        await page.keyboard.press('Tab')
        if ((await selected.getAttribute('data-selected-target-name')) === name) break
    }
    await expect(selected).toHaveAttribute('data-selected-target-name', name)
}

async function enterChapel(page: Page): Promise<void> {
    const entered = await page.evaluate(() => {
        const api = window.__ratataTest!
        const chapel = api
            .observe()
            .targets.find(
                (target) => target.kind === 'building' && target.name === 'Часовня памяти'
            )!
        return api.navigate({ targetKey: chapel.key }, { timeoutMs: 30_000 })
    })
    expect(entered.status).toBe('arrived')
    // A previous visitor can have started the city's clock. Wait for Vera to
    // finish her round and come to rest before taking lessons in the chapel.
    await page.waitForFunction(
        () => {
            const api = window.__ratataTest!
            const teacher = api
                .observe()
                .targets.find(
                    (target) => target.kind === 'character' && target.name === 'Сестра Вера'
                )
            return (
                teacher &&
                api
                    .getState()
                    .snapshot?.characters.some(
                        (actor) => actor.id === teacher.id && actor.alive && actor.path.length === 0
                    )
            )
        },
        undefined,
        { timeout: 65_000, polling: 250 }
    )
}

function observePrayerEvents(page: Page) {
    let count = 0
    const combat: GameEventPayload[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(String(payload)) as ServerMessage
            if (message.type !== 'event') return
            if (message.event.textMessage?.key === 'authored.learning.teacherUnavailable') count++
            if (['cast', 'attack', 'notice'].includes(message.event.kind))
                combat.push(message.event)
        })
    })
    return { rejectedLessons: () => count, combat }
}

async function assertUnavailableLessons(
    page: Page,
    teacherId: string,
    rejectedLessons: () => number
): Promise<void> {
    await page.keyboard.press('KeyF')
    for (const abilityId of unavailableSchools) {
        await expect(
            page.getByRole('menuitem', {
                name: `Изучить: ${ABILITY_DEFINITIONS[abilityId].name}`,
                exact: true,
            })
        ).toHaveCount(0)
    }
    await page.keyboard.press('Escape')
    for (const [index, abilityId] of unavailableSchools.entries()) {
        await page.evaluate(
            ({ id, targetId }) =>
                window.__ratataTest!.send({
                    type: 'learn_ability',
                    abilityId: id,
                    targetId,
                }),
            { id: abilityId, targetId: teacherId }
        )
        await expect.poll(rejectedLessons).toBe(index + 1)
        await expect(page.locator('.game-notice')).toHaveText(
            'Этот персонаж не обучает выбранной способности.'
        )
        expect(
            await page.evaluate(
                (id) => window.__ratataTest!.getState().player!.abilities!.known.includes(id),
                abilityId
            )
        ).toBe(false)
    }
}
