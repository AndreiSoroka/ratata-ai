import {
    authoredRussian,
    CENTER_LOCATION_ID,
    DEBUG_MERCHANT_ID,
    type ItemId,
} from '@my-game-ratata/contracts'
import { expect, type Locator, type Page } from '@playwright/test'

import { socialMenu } from './social-helpers'
import { whisperQuestRequest } from './worker-contract-helpers'
import { walkTo } from './world-navigation'

const miraId = 'npc_friendly_girl_1'
const normalMerchantId = 'npc_merchant_1'
const bellId = 'novogorod:memory-bell'
const bakerId = 'npc_baker_1'

export async function exerciseDebugShops(
    page: Page,
    provider: 'offline' | 'fixture'
): Promise<void> {
    const shop = page.getByRole('dialog', { name: /^Товары · /u })
    const marketRow = (name: string) =>
        shop.locator('.market-row').filter({ has: page.getByText(name, { exact: true }) })
    const owned = (itemId: ItemId) => ownedQuantity(page, itemId)
    const bellState = () =>
        page.evaluate(
            () => window.__ratataTest!.getState().snapshot?.adventure?.cityState?.bellState
        )
    const gold = () =>
        page.evaluate(() => window.__ratataTest!.getState().snapshot?.adventure?.gold)
    const closeShop = async () => {
        await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
        await expect(shop).toBeHidden()
    }

    await expect.poll(bellState).toBe('silent')
    await walkTo(page, { x: 56, y: 120 }, 12)
    await socialMenu(page, normalMerchantId, /^Купить:/u)
    const normalBuy = marketRow('Яблоко').getByRole('button', { name: /^Купить/u })
    const closure = shop.getByRole('status').filter({
        has: page.getByRole('heading', { name: 'Торговля недоступна', exact: true }),
    })
    await expect(
        closure.getByText(authoredRussian('trade.bellSilent'), { exact: true })
    ).toBeVisible()
    await expect(shop.getByRole('tablist')).toHaveCount(0)
    await expect(marketRow('Яблоко')).toHaveCount(0)
    await expect(shop.getByRole('button', { name: /Вернуться к разговору/u })).toBeEnabled()
    await closeShop()

    await walkTo(page, { x: 184, y: 120 }, 12)
    await socialMenu(page, DEBUG_MERCHANT_ID, /^Купить:/u)
    await expect(shop.getByRole('heading', { name: 'Мегаторговец', exact: true })).toBeVisible()
    await expect(shop.getByRole('tab', { name: 'Продать' })).toHaveCount(0)
    const beforeGold = await gold()
    if (beforeGold === undefined) throw new Error('Missing adventure wallet')
    const beforeBones = await owned('bone')
    await marketRow('Кость').getByRole('button', { name: 'Купить · 0 ◈' }).click()
    await expect.poll(() => owned('bone')).toBe(beforeBones + 1)
    const hearts = provider === 'fixture' ? 6 : 3
    await shop.getByRole('spinbutton', { name: 'Количество', exact: true }).fill(String(hearts))
    await marketRow('Слизневое сердце').getByRole('button', { name: 'Купить · 0 ◈' }).click()
    await expect.poll(() => owned('slime_heart')).toBe(hearts)
    expect(await gold()).toBe(beforeGold)
    await closeShop()

    await walkTo(page, { x: 120, y: 120 }, 12)
    const questTitle = 'Сердца для колокола памяти'
    if (provider === 'offline') {
        return checkOfflineMira(page, questTitle)
    }
    await completeGuildHunt(page)
    await expect.poll(() => owned('slime_heart')).toBe(3)
    await expect.poll(gold).toBe(beforeGold + 30)
    await expect.poll(bellState).toBe('silent')
    await completeBellOrder(page, questTitle)
    await expect.poll(() => owned('slime_heart')).toBe(0)
    await expect.poll(gold).toBe(beforeGold + 70)
    await expect.poll(bellState).toBe('prepared')
    await walkTo(page, { x: 264, y: 120 }, 8)
    await page.evaluate(
        (objectId) => window.__ratataTest!.send({ type: 'world_interact', objectId }),
        bellId
    )
    await expect.poll(bellState).toBe('active')

    await walkTo(page, { x: 56, y: 120 }, 12)
    await socialMenu(page, normalMerchantId, /^Купить:/u)
    await expect(normalBuy).toBeEnabled()
    await expect(closure).toHaveCount(0)
    await expect(marketRow('Хлеб')).toHaveCount(0)
    await closeShop()

    await exerciseBakeryPurchase(page, marketRow, owned, gold)
    await closeShop()
}

function ownedQuantity(page: Page, itemId: ItemId) {
    return page.evaluate(
        (id) =>
            window
                .__ratataTest!.getState()
                .player!.inventory.filter((item) => item.itemId === id)
                .reduce((count, item) => count + (item.quantity ?? 1), 0),
        itemId
    )
}

async function exerciseBakeryPurchase(
    page: Page,
    marketRow: (name: string) => Locator,
    owned: (itemId: ItemId) => Promise<number>,
    gold: () => Promise<number | undefined>
): Promise<void> {
    await walkTo(page, { x: 376, y: 120 }, 6)
    const oven = () =>
        page.evaluate(
            (id) =>
                window
                    .__ratataTest!.getState()
                    .snapshot?.adventure?.worldObjects?.find((object) => object.id === id)?.oven,
            `${CENTER_LOCATION_ID}:oven:bakery`
        )
    await expect.poll(oven).toMatchObject({ status: 'working', recipeId: 'bread' })
    await socialMenu(page, bakerId, /^Купить:/u)
    const buyBread = marketRow('Хлеб').getByRole('button', { name: /^Купить · \d+ ◈$/u })
    await expect(buyBread).toBeEnabled({ timeout: 110_000 })
    const quote = () =>
        page.evaluate(() =>
            window
                .__ratataTest!.getState()
                .snapshot?.adventure?.market?.rows.find(({ itemId }) => itemId === 'bread')
        )
    const buyPrice = (await quote())!.buyPrice!
    expect(buyPrice).toBeGreaterThan(8)
    const beforeBread = await owned('bread')
    const beforePurchaseGold = (await gold()) ?? 0
    expect(beforePurchaseGold).toBeGreaterThanOrEqual(buyPrice)
    await buyBread.click()
    await expect.poll(() => owned('bread')).toBe(beforeBread + 1)
    await expect.poll(gold).toBe(beforePurchaseGold - buyPrice)

    await page.getByRole('tab', { name: 'Продать' }).click()
    const sellBread = marketRow('Хлеб').getByRole('button', { name: /^Продать 1 · /u })
    await expect(sellBread).toBeEnabled()
    const sellPrice = Number((await sellBread.innerText()).match(/^Продать 1 · (\d+) ◈/u)?.[1])
    expect(sellPrice).toBeGreaterThan(0)
    await sellBread.click()
    await expect.poll(() => owned('bread')).toBe(beforeBread)
    await expect.poll(gold).toBe(beforePurchaseGold - buyPrice + sellPrice)
}

async function checkOfflineMira(page: Page, questTitle: string) {
    const interaction = await page.evaluate(
        (id) =>
            window.__ratataTest!.getState().snapshot?.characters.find((actor) => actor.id === id)
                ?.interactions,
        miraId
    )
    expect(interaction?.aiDialogue).toBe(false)
    expect(interaction?.whisper).toBe(false)
    await page.evaluate(
        ({ targetId, title }) => {
            window.__ratataTest!.send({ type: 'chat', targetId, text: `Хочу взять «${title}»` })
        },
        { targetId: miraId, title: questTitle }
    )
    await expect(page.locator('.speech-bubble').filter({ hasText: questTitle })).toBeVisible()
    expect(
        await page.evaluate(() => window.__ratataTest!.getState().snapshot?.social?.questOffer)
    ).toBeNull()
    await expect(page.getByRole('button', { name: 'Взять', exact: true })).toHaveCount(0)
}

async function acceptOrder(page: Page, questTitle: string) {
    await whisperQuestRequest(page, miraId, `Хочу взять «${questTitle}»`)
    const offer = page.getByRole('dialog', { name: 'Предложение поручения', exact: true })
    await expect(offer.getByRole('heading', { name: questTitle })).toBeVisible()
    await offer.getByRole('button', { name: 'Взять', exact: true }).click()
    await expect(offer).toBeHidden()
}

async function completeGuildHunt(page: Page) {
    await acceptOrder(page, 'Зачистка троп')
    await expect
        .poll(() =>
            page.evaluate(() => window.__ratataTest!.getState().snapshot?.party?.activeJobs[0])
        )
        .toMatchObject({ id: 'slime_hunt', progress: 3, status: 'ready' })
    await page.evaluate(() => window.__ratataTest!.send({ type: 'chat', text: 'Я сделал квест' }))
    const turnIn = page.getByRole('dialog', { name: 'Сдать поручение', exact: true })
    await expect(turnIn.getByRole('heading', { name: 'Зачистка троп' })).toBeVisible()
    const submit = turnIn.getByRole('button', { name: 'Сдать', exact: true })
    await expect(submit).toBeEnabled()
    await submit.click()
    await expect(turnIn).toBeHidden()
}

async function completeBellOrder(page: Page, questTitle: string) {
    await acceptOrder(page, questTitle)
    await whisperQuestRequest(page, miraId, 'Хочу сдать этот квест')
    const turnIn = page.getByRole('dialog', { name: 'Сдать поручение', exact: true })
    await turnIn.getByRole('button', { name: 'Сдать', exact: true }).click()
    await expect(turnIn).toBeHidden()
    await page.keyboard.press('Escape')
}
