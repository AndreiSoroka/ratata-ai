import type { ItemId } from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

import { selectSocialTarget } from './social-helpers'

/** Wait for a worker's real report, then ask the clerk for that named order. */
export async function openObservedWorkerOffer(
    page: Page,
    clerkId: string,
    trophy: ItemId
): Promise<void> {
    const currentOrder = () =>
        page.evaluate(
            ({ id, itemId }) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.party?.jobs.find(
                        ({ workRequest }) =>
                            workRequest?.clerkId === id &&
                            workRequest.stage === 'waiting' &&
                            workRequest.requiredTrophyItemId === itemId
                    )?.title,
            { id: clerkId, itemId: trophy }
        )
    await expect.poll(currentOrder, { timeout: 105_000 }).toBeTruthy()
    const title = await currentOrder()
    await whisperQuestRequest(page, clerkId, `Хочу взять «${title}»`)
    const offer = page.getByRole('dialog', { name: 'Предложение поручения', exact: true })
    await expect(offer.getByRole('heading', { name: title, exact: true })).toBeVisible()
}

export async function whisperQuestRequest(
    page: Page,
    clerkId: string,
    text: string
): Promise<void> {
    const whisper = page.getByRole('dialog', { name: /^Шёпот:/u })
    if (!(await whisper.isVisible())) {
        await approachClerk(page, clerkId)
        await selectSocialTarget(page, clerkId)
        await page.keyboard.press('KeyF')
        await page.getByRole('menuitem', { name: /^Шёпот:/u }).press('Enter', { timeout: 8_000 })
        await expect(whisper).toBeVisible()
    }
    const input = whisper.getByRole('textbox', { name: 'Сказать шёпотом' })
    await input.fill(text)
    await input.press('Enter')
}

export async function abandonGuildContract(page: Page, instanceId: string): Promise<void> {
    await page.evaluate(
        (instanceId) => window.__ratataTest!.send({ type: 'guild_abandon', instanceId }),
        instanceId
    )
    await expect
        .poll(() =>
            page.evaluate(
                (id) =>
                    window
                        .__ratataTest!.getState()
                        .snapshot?.party?.activeJobs.some((job) => job.instanceId === id) ?? false,
                instanceId
            )
        )
        .toBe(false)
}

export async function approachMira(page: Page): Promise<string> {
    await page.waitForFunction(() =>
        window
            .__ratataTest!.observe()
            .targets.some(({ kind, name }) => kind === 'building' && name === 'Гильдия искателей')
    )
    const entered = await page.evaluate(() => {
        const api = window.__ratataTest!
        const guild = api
            .observe()
            .targets.find(({ kind, name }) => kind === 'building' && name === 'Гильдия искателей')!
        return api.navigate({ targetKey: guild.key }, { timeoutMs: 30_000 })
    })
    expect(entered.status, entered.reason).toBe('arrived')
    await page.waitForFunction(() =>
        window
            .__ratataTest!.observe()
            .targets.some(({ kind, name }) => kind === 'character' && name === 'Mira')
    )
    const id = await page.evaluate(
        () =>
            window
                .__ratataTest!.observe()
                .targets.find(({ kind, name }) => kind === 'character' && name === 'Mira')!.id
    )
    await approachClerk(page, id)
    return id
}

async function approachClerk(page: Page, id: string): Promise<void> {
    const approach = await page.evaluate(
        (id) =>
            window.__ratataTest!.navigate(
                { targetKey: `character:${id}` },
                { timeoutMs: 15_000, tolerance: 24 }
            ),
        id
    )
    expect(approach.status, approach.reason).toBe('arrived')
}
