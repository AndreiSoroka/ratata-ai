import type { AdminTurnPage } from '@my-game-ratata/contracts'
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test'

import { joinSocial } from './social-helpers'
import { approachForestMarket } from './starter-market'

const mira = 'npc_friendly_girl_1'
const merchant = 'npc_merchant_1'

async function useRussianAdmin(context: BrowserContext, url: string) {
    const origin = new URL(url).origin
    await context.addInitScript((adminOrigin) => {
        if (window.location.origin === adminOrigin)
            localStorage.setItem('ratata.admin.locale', 'ru')
    }, origin)
}

async function fitsViewport(page: Page, width: number) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
    )
}

test('shows NPC resources on the relationships tab at both viewport sizes', async ({
    page,
}, info) => {
    const ui = String(info.config.metadata['settingsUrl'])
    await useRussianAdmin(page.context(), ui)
    await page.goto(ui + '#/characters/' + mira + '/relationships')
    const vitals = page.locator('dl[aria-label="Ресурсы NPC"]')
    for (const [width, height] of [
        [1280, 800],
        [390, 844],
    ] as const) {
        await page.setViewportSize({ width, height })
        for (const label of ['Здоровье', 'Энергия', 'Мана', 'Сытость']) {
            await expect(vitals.getByText(label, { exact: true })).toBeVisible()
        }
        await expect(vitals.locator('dd')).toHaveCount(4)
        await expect(vitals.locator('dd').first()).toHaveText(/\d+\s*\/\s*\d+/u)
        await fitsViewport(page, width)
    }
})

for (const { name, width, height } of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 390, height: 844 },
]) {
    test(`inspects one NPC, searches its knowledge and follows a relationship (${name})`, async ({
        page,
    }, info) => {
        const ui = String(info.config.metadata['settingsUrl'])
        await useRussianAdmin(page.context(), ui)
        const errors: string[] = []
        page.on('pageerror', (error) => errors.push(error.message))
        await page.setViewportSize({ width, height })
        await page.goto(String(info.config.metadata['settingsApi']))
        await expect(page).toHaveURL(ui)
        await page.getByRole('link', { name: 'Персонажи', exact: true }).click()
        await page.getByRole('searchbox', { name: 'Имя или ID' }).fill('Мира')
        await page
            .getByRole('navigation', { name: 'Выбор NPC' })
            .getByRole('link', { name: mira })
            .click()
        const tabs = page.getByRole('navigation', { name: 'Карточка NPC' })
        await tabs.getByRole('link', { name: 'Личность' }).click()
        await expect(page).toHaveURL(ui + '#/characters/' + mira + '/identity')
        await page.reload()
        await expect(page.getByRole('heading', { name: 'Предыстория' })).toBeVisible()
        await fitsViewport(page, width)
        await page.screenshot({ path: info.outputPath(`identity-${name}.png`) })
        await page.getByRole('button', { name: /Пауза.*автообновление/ }).click()
        await expect(page.getByRole('button', { name: /Возобновить/ })).toHaveAttribute(
            'aria-pressed',
            'true'
        )
        await tabs.getByRole('link', { name: 'Знания' }).click()
        await page.getByRole('searchbox', { name: 'Поиск по каталогу' }).fill('Новогород')
        const article = page.locator('article details').first()
        await article.locator('summary').click()
        await expect(article.locator('p').first()).toContainText(/Новогород/i)
        await page
            .getByRole('searchbox', { name: 'Запрос для ИИ' })
            .fill('Что умеет делать кузнец Игнат?')
        await page.getByRole('button', { name: 'Проверить', exact: true }).click()
        await expect(page.getByText(/^(Гибридный|Лексический) поиск$/)).toBeVisible({
            timeout: 16000,
        })
        await fitsViewport(page, width)
        await page.getByRole('link', { name: 'Матрица отношений', exact: true }).click()
        await page.getByRole('button', { name: 'Доверие' }).click()
        await page.getByRole('searchbox', { name: 'От кого' }).fill(mira)
        await page.getByRole('searchbox', { name: 'К кому' }).fill(merchant)
        const cell = page.getByRole('table').getByRole('link', { name: /Доверие/ })
        await cell.click()
        await expect(page.getByRole('heading', { name: 'Известная репутация' })).toHaveCount(2)
        await fitsViewport(page, width)
        await page.screenshot({ path: info.outputPath(`matrix-${name}.png`) })
        await page.getByRole('link', { name: /Чат и память · Mira/ }).click()
        await expect(page).toHaveURL(ui + '#/characters/' + mira + '/memory?person=' + merchant)
        await expect(page.getByRole('heading', { name: 'Чат и память' })).toBeVisible()
        expect(errors).toEqual([])
    })
}

test('keeps the selected NPC and query when switching the inspector language', async ({
    page,
}, info) => {
    const url = String(info.config.metadata['settingsUrl']) + '#/characters/' + mira + '/knowledge'
    await page.goto(url)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { name: 'Characters', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Mira', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Knowledge', exact: true })).toHaveAttribute(
        'aria-current',
        'page'
    )
    const query = page.locator('article form').getByRole('searchbox')
    const raw = 'Что умеет делать кузнец Игнат?'
    await query.fill(raw)
    await page.getByLabel('Interface language', { exact: true }).selectOption('ru')
    await expect(page).toHaveURL(url)
    await expect(page.getByRole('link', { name: 'Знания', exact: true })).toHaveAttribute(
        'aria-current',
        'page'
    )
    await expect(query).toHaveValue(raw)
})

test('records a conversation through normal game commands and retains it on stop', async ({
    page,
    context,
    browserName,
}, info) => {
    test.setTimeout(90000)
    const ui = String(info.config.metadata['settingsUrl'])
    await useRussianAdmin(context, ui)
    const api = new URL('api/debug/', String(info.config.metadata['settingsApi']))
    const headers = { origin: new URL(ui).origin }
    await page.goto(ui + '#/characters/' + merchant + '/turns')
    await page.getByRole('button', { name: 'Начать запись' }).click()
    await expect(page.getByText('Идёт запись')).toBeVisible()
    const player = await context.newPage()
    try {
        await joinSocial(player, 'Смотритель')
        await approachForestMarket(player)
        const message = 'Савва, как сегодня торговля?'
        await player.evaluate(
            ({ targetId, text }) => window.__ratataTest!.send({ type: 'chat', targetId, text }),
            { targetId: merchant, text: message }
        )
        await expect
            .poll(
                async () => {
                    const result = await page.request.get(
                        new URL('turns?actorId=' + merchant, api).href,
                        { headers }
                    )
                    const data = (await result.json()) as AdminTurnPage
                    return data.items.some(
                        (turn) => turn.attemptCount > 0 && turn.status !== 'running'
                    )
                },
                { timeout: 12000 }
            )
            .toBe(true)
        await page.getByRole('button', { name: 'Остановить', exact: true }).click()
        await expect(page.getByText('Запись выключена')).toBeVisible()
        await page
            .getByRole('navigation', { name: 'Записанные ходы' })
            .getByRole('link')
            .first()
            .click()
        const json = page
            .locator('details')
            .filter({ has: page.getByText('Контекст вызова · JSON', { exact: true }) })
        await json.locator('summary').click()
        await expect(json.locator('pre')).toContainText(message)
        await expect(page.getByRole('heading', { name: 'Результат на сервере' })).toBeVisible()
        await checkChromiumCopy(json, browserName)
        await page.screenshot({ path: info.outputPath('recorded-turn.png') })
        const turnId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('turn')
        expect(turnId).toBeTruthy()
        await page.getByRole('link', { name: 'Промпт', exact: true }).click()
        await expect(page).toHaveURL(
            ui + '#/characters/' + merchant + '/prompt?turn=' + String(turnId)
        )
        await expect(json.locator('pre')).toContainText(message)
        await page.getByRole('button', { name: 'Обновить', exact: true }).click()
        await expect(json.locator('pre')).toContainText(message)
        await page.getByRole('link', { name: 'Чат и память', exact: true }).click()
        await expect(page.locator('article')).toContainText(message)
        await page.getByRole('button', { name: 'Очистить историю' }).click()
        await page.getByRole('button', { name: 'Удалить', exact: true }).click()
        await expect(page.getByRole('button', { name: 'Очистить историю' })).toBeDisabled()
        await expect(page.locator('article')).toContainText(message)
    } finally {
        await player.close()
        await page.request.put(new URL('recording', api).href, {
            headers,
            data: { recording: false },
        })
        await page.request.delete(new URL('turns', api).href, { headers })
    }
})

async function checkChromiumCopy(json: Locator, browserName: string) {
    if (browserName !== 'chromium') return
    const page = json.page()
    await page
        .context()
        .grantPermissions(['clipboard-write'], { origin: new URL(page.url()).origin })
    await json.getByRole('button', { name: 'Копировать' }).click()
    await expect(json.getByRole('status')).toHaveText('Скопировано')
}
