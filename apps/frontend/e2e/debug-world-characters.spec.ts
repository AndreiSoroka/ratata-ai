import assert from 'node:assert/strict'

import type {
    CharacterArchetype,
    ConstellationId,
    GameEventPayload,
    ServerMessage,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { collapseTestControls } from './forest-work-helpers'
import { captureInitialSnapshot, walkTo } from './world-navigation'
import { selectWorldTarget } from './world-target-ui'

const canvasSelector = 'canvas[data-game-canvas=true]'
const dummyId = 'debug:training-dummy'
const roster = [
    { archetype: 'human', creatureType: 'humanoid', stone: 'blade' },
    { archetype: 'slime', creatureType: 'ooze', stone: 'slime' },
    { archetype: 'skeleton', creatureType: 'undead', stone: 'undead' },
    { archetype: 'fat_zombie', creatureType: 'undead', stone: 'fat_zombie' },
] as const

for (const { archetype, creatureType, stone } of roster) {
    const viewport =
        archetype === 'skeleton' ? { width: 390, height: 844 } : { width: 1280, height: 800 }

    test(`plays and develops a ${archetype} on the proving grounds`, async ({ page }) => {
        const initial = captureInitialSnapshot(page)
        const hits = captureDummyHits(page)
        await page.setViewportSize(viewport)
        await page.goto('/?test=1')
        const selection = characterTypeSelect(page)
        await expect(selection).toHaveValue('human')
        await expect(selection.locator('option')).toHaveCount(roster.length)
        await selection.selectOption(archetype)
        await expect(selection).toBeInViewport()
        await expect(page.getByRole('radio', { name: 'Следопыт', exact: true })).toHaveCount(
            archetype === 'human' ? 1 : 0
        )
        await enter(page, `proving-${archetype}`)
        await waitForPlayer(page, archetype)
        await collapseTestControls(page)

        const original = await getPlayer(page)
        assert(original)
        expect(original).toMatchObject({
            creatureType,
            visualId: archetype === 'human' ? 'player' : archetype,
            heroClass: archetype === 'human' ? 'vanguard' : null,
        })
        expect(original.equipment.weapon?.itemId).toBe(
            archetype === 'skeleton' ? 'old_sword' : undefined
        )

        const dummy = initial()?.characters.find(({ id }) => id === dummyId)
        assert(dummy)
        await walkTo(page, { x: dummy.position.x, y: dummy.position.y + 12 }, 2)
        await selectWorldTarget(page, `character:${dummyId}`)
        await page.keyboard.press('1')
        await expect.poll(() => hits.some(({ actorId }) => actorId === original.id)).toBe(true)

        const masteryStone = initial()?.adventure?.worldObjects?.find(
            ({ id }) => id === `debug:mastery:${stone}`
        )
        assert(masteryStone)
        const before = await development(page, stone)
        await walkTo(page, { x: masteryStone.position.x, y: masteryStone.position.y + 16 }, 2)
        await selectWorldTarget(page, `world:${masteryStone.id}`)
        await page.keyboard.press('KeyF')
        await expect.poll(() => development(page, stone)).toBe(before + 1)
    })
}

test('preserves slime feeding progress and gives a new species its own identity', async ({
    page,
}) => {
    const initial = captureInitialSnapshot(page)
    await page.goto('/?test=1')
    const selection = characterTypeSelect(page)
    await selection.selectOption('slime')
    await enter(page, 'proving-slime-meals')
    await waitForPlayer(page, 'slime')
    await collapseTestControls(page)

    const original = await getPlayer(page)
    assert(original)
    const herb = initial()?.adventure?.resourceNodes.find(
        ({ kind, remaining }) => kind === 'herbs' && remaining > 0
    )
    assert(herb)
    const experience = await slimeExperience(page)
    assert(experience !== undefined)
    await walkTo(page, { x: herb.position.x, y: herb.position.y + 16 }, 2)
    await selectWorldTarget(page, `resource:${herb.id}`)
    await page.keyboard.press('KeyF')
    await expect.poll(async () => (await getPlayer(page))?.feeding?.kind).toBe('herb')
    await expect.poll(() => slimeExperience(page), { timeout: 10_000 }).not.toBe(experience)
    const gainedExperience = await slimeExperience(page)
    assert(gainedExperience !== undefined)

    await page.reload()
    await waitForPlayer(page, 'slime')
    expect((await getPlayer(page))?.id).toBe(original.id)
    expect(await slimeExperience(page)).toBe(gainedExperience)
    await leaveWorld(page)
    await expect(selection).toHaveValue('slime')
    await selection.selectOption('skeleton')
    await enter(page, original.nickname)
    await expect(page.getByRole('alert')).toContainText(/другое имя/iu)
    await enter(page, 'proving-second-skeleton')
    await waitForPlayer(page, 'skeleton')
    expect((await getPlayer(page))?.id).not.toBe(original.id)
})

function characterTypeSelect(page: Page) {
    return page.getByRole('combobox', { name: 'Вид персонажа' })
}

function captureDummyHits(page: Page): GameEventPayload[] {
    const hits: GameEventPayload[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(String(payload)) as ServerMessage
            if (
                message.type === 'event' &&
                message.event.kind === 'damage' &&
                message.event.targetId === dummyId
            )
                hits.push(message.event)
        })
    })
    return hits
}

async function enter(page: Page, nickname: string): Promise<void> {
    await page.getByRole('textbox', { name: 'Имя героя' }).fill(nickname)
    await page.getByRole('button', { name: 'Войти', exact: true }).click()
}

async function waitForPlayer(page: Page, archetype: CharacterArchetype): Promise<void> {
    await page.waitForFunction(
        (type) =>
            window.__ratataTest?.getState().mapReady &&
            window.__ratataTest.getState().player?.archetype === type,
        archetype
    )
}

function getPlayer(page: Page) {
    return page.evaluate(() => window.__ratataTest?.getState().player)
}

async function development(page: Page, id: ConstellationId): Promise<number> {
    const player = await getPlayer(page)
    if (id === 'fat_zombie')
        return (
            player?.progression?.constellations?.nodes.filter(
                (node) => node.constellationId === id && node.unlocked
            ).length ?? -1
        )
    return player?.progression?.masteries.find((entry) => entry.id === id)?.level ?? -1
}

async function slimeExperience(page: Page): Promise<string | undefined> {
    return (await getPlayer(page))?.progression?.masteries.find(({ id }) => id === 'slime')
        ?.totalExperience
}

async function leaveWorld(page: Page): Promise<void> {
    await page.locator(canvasSelector).focus()
    await page.keyboard.press('Escape')
    await page
        .getByRole('dialog', { name: 'Игровое меню' })
        .getByRole('button', { name: 'Выйти из игры', exact: true })
        .click()
}
