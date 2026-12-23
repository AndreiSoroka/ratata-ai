import type {
    ClientMessage,
    GameLocale,
    ServerMessage,
    SpeechTranslationServerMessage,
} from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { findForestBranch } from './forest-work-helpers'
import { approachGiftPartner } from './social-helpers'

const russian = 'Где находится городской рынок?'
const english = 'Where is the city gate?'

test.use({ locale: 'ru-RU', storageState: { cookies: [], origins: [] } })

test('starts in English and retains a Russian sign-in preference on reload', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle('Ratata — Lands of Novogorod')
    await expect(page.getByRole('button', { name: 'Enter game', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Advanced settings', exact: true })).toBeVisible()
    const language = page.getByLabel('Interface language')
    await expect(language).toHaveValue('en')
    await language.selectOption('ru')

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
    await expect(page).toHaveTitle('Ratata — Земли Новогорода')
    await expect(page.getByLabel('Язык интерфейса')).toHaveValue('ru')
    await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeVisible()
})

for (const locale of ['ru', 'en'] as const) {
    test(`localizes the hotbar and a real brushwood harvest in ${locale}`, async ({ page }) => {
        test.setTimeout(60_000)
        await openLocalizedGame(page, locale, `Harvest ${locale}`)
        await page.locator('canvas[data-game-canvas]').focus()
        await page.keyboard.press('Shift+Digit4')
        const picker = page.getByRole('dialog', {
            name: locale === 'ru' ? 'Назначить слот 4' : 'Assign slot 4',
        })
        await expect(
            picker.getByRole('button', { name: locale === 'ru' ? /Удар ножом/ : /Knife strike/ })
        ).toBeVisible()
        await page.keyboard.press('Escape')

        const branch = await findForestBranch(page, undefined)
        const arrival = await page.evaluate(
            (position) =>
                window.__ratataTest!.navigate(position, { tolerance: 12, timeoutMs: 35_000 }),
            branch.position
        )
        expect(arrival.status, arrival.reason).toBe('arrived')
        await page.evaluate((nodeId) => {
            window.__ratataTest!.send({ type: 'gather', nodeId })
        }, branch.id)
        await expect(page.locator('.game-notice')).toHaveText(
            locale === 'ru' ? 'Хворост +1.' : 'Brushwood +1.'
        )
        await expect
            .poll(() =>
                page.evaluate(() =>
                    window
                        .__ratataTest!.getState()
                        .player!.inventory.some(({ itemId }) => itemId === 'brushwood')
                )
            )
            .toBe(true)
    })
}

test('shows party acceptance receipts in each player’s own language', async ({
    browser,
    baseURL,
}) => {
    test.setTimeout(60_000)
    const englishContext = await browser.newContext({
        baseURL,
        viewport: { width: 1280, height: 800 },
    })
    const russianContext = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
    })
    try {
        const leader = await englishContext.newPage()
        const guest = await russianContext.newPage()
        await openLocalizedGame(leader, 'en', 'Locale Leader')
        await openLocalizedGame(guest, 'ru', 'Locale Guest')
        await approachGiftPartner(leader, guest, false)
        const guestId = await guest.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
        await leader.evaluate(
            (targetId) => window.__ratataTest!.send({ type: 'party_invite', targetId }),
            guestId
        )
        await guest.getByRole('button', { name: 'Принять приглашение', exact: true }).click()
        await Promise.all([
            expect(leader.locator('.game-notice')).toHaveText('Locale Guest joined the party.'),
            expect(guest.locator('.game-notice')).toHaveText(
                'Ты вступил в группу по собственной воле.'
            ),
        ])
        await expect(leader.locator('.game-notice')).toHaveCount(0, { timeout: 7_000 })
    } finally {
        await Promise.all([englishContext.close(), russianContext.close()])
    }
})

async function openLocalizedGame(page: Page, locale: GameLocale, nickname: string): Promise<void> {
    await page.goto('/?test=1')
    if (locale === 'ru') {
        await page.getByLabel('Interface language').selectOption('ru')
    }
    await join(page, nickname)
}

test('shows an English arrival notice after crossing a regional boundary', async ({ page }) => {
    test.setTimeout(55_000)
    await page.goto('/?test=1')
    await join(page, 'Locale Traveler')
    const [travel] = await Promise.all([
        page.evaluate(() => window.__ratataTest!.travel('north', { timeoutMs: 35_000 })),
        expect(
            page.getByRole('status').filter({ hasText: 'Location: Northern Outskirts' })
        ).toBeVisible({ timeout: 40_000 }),
    ])
    expect(travel).toMatchObject({ status: 'arrived', locationId: 'map-2-1' })
})

test('chooses a locale and translates the same public chat receipt for each listener', async ({
    browser,
    baseURL,
}) => {
    test.setTimeout(65_000)
    const contexts = await Promise.all([
        browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
        browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } }),
    ])
    const [ru, en] = (await Promise.all(contexts.map((context) => context.newPage()))) as [
        Page,
        Page,
    ]
    try {
        const russianClient = await speechFixture(ru, 'ru', english, 'Где городские ворота?')
        const englishClient = await speechFixture(en, 'en', russian, 'Where is the city market?')
        await ru.goto('/?test=1')
        await en.goto('/?test=1')
        await ru.getByLabel('Interface language').selectOption('ru')
        await expect(ru.locator('html')).toHaveAttribute('lang', 'ru')
        await expect(en.locator('html')).toHaveAttribute('lang', 'en')
        await expect(en).toHaveTitle(/Lands of Novogorod/)
        await join(ru, 'Locale Redwood')
        await join(en, 'Locale Fir')
        expect(russianClient.commands).toContainEqual(
            expect.objectContaining({ type: 'join', locale: 'ru' })
        )
        expect(englishClient.commands).toContainEqual(
            expect.objectContaining({ type: 'join', locale: 'en' })
        )
        const point = await ru.evaluate(() => window.__ratataTest!.getState().player!.position)
        const route = await en.evaluate(
            (position) =>
                window.__ratataTest!.navigate(position, { timeoutMs: 20_000, tolerance: 22 }),
            point
        )
        expect(route.status).toBe('arrived')

        await ru.getByRole('button', { name: 'Развернуть историю чата' }).click()
        await en.getByRole('button', { name: 'Expand chat history' }).click()
        await sendChat(ru, russian)
        await checkTranslation(en, englishClient, 'Messages heard', 'Original')
        await sendChat(en, english)
        await checkTranslation(ru, russianClient, 'Услышанные реплики', 'Оригинал')
        await checkLiveWhisper(ru, en, englishClient.real)

        await en.locator('canvas[data-game-canvas]').focus()
        await en.keyboard.press('Escape')
        const menu = en.getByRole('dialog', { name: 'Game menu' })
        await menu.getByRole('button', { name: 'Interface language: Русский' }).click()
        await expect(en.locator('html')).toHaveAttribute('lang', 'ru')
        await expect
            .poll(() => englishClient.commands)
            .toContainEqual({ type: 'set_locale', locale: 'ru' })
        expect(await en.evaluate(() => window.__ratataTest!.getState().connected)).toBe(true)
        await en.reload()
        await en.waitForFunction(() => window.__ratataTest?.getState().mapReady)
        await expect(en.locator('html')).toHaveAttribute('lang', 'ru')
        await en.keyboard.press('Escape')
        await expect(en.getByRole('button', { name: 'Язык интерфейса: English' })).toBeVisible()
    } finally {
        await Promise.all(contexts.map((context) => context.close()))
    }
})

async function join(page: Page, name: string): Promise<void> {
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    await page.evaluate((nickname) => window.__ratataTest!.join(nickname, 'vanguard'), name)
    await expect(page.locator('canvas[data-game-canvas]')).toBeVisible()
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })
}

async function sendChat(page: Page, text: string): Promise<void> {
    await page.evaluate(
        (message) => window.__ratataTest!.send({ type: 'chat', text: message }),
        text
    )
}

async function checkLiveWhisper(sender: Page, listener: Page, real: boolean): Promise<void> {
    if (!real) return
    const recipient = await listener.evaluate(() => window.__ratataTest!.getState().localPlayerId!)
    await sender.evaluate(
        ({ targetId, text }) => window.__ratataTest!.send({ type: 'whisper', targetId, text }),
        { targetId: recipient, text: russian }
    )
    await expect
        .poll(() =>
            listener.evaluate(
                () =>
                    window.__ratataTest!.getState().snapshot?.social?.whisper?.messages.at(-1)
                        ?.translation?.locale
            )
        )
        .toBe('en')
    const whisper = listener.getByRole('listitem').filter({ hasText: /^Whisper · Locale Redwood/ })
    await expect(whisper.locator('span[lang="en"]')).toBeVisible()
}

async function speechFixture(
    page: Page,
    locale: GameLocale,
    original: string,
    translation: string
) {
    const commands: ClientMessage[] = []
    const real = process.env['E2E_REAL_TRANSLATION'] === '1'
    let deliver: (() => void) | undefined
    await page.routeWebSocket(/\/ws$/, (socket) => {
        const server = socket.connectToServer()
        socket.onMessage((raw) => {
            if (typeof raw === 'string') {
                const command = JSON.parse(raw) as ClientMessage
                if (command.type === 'join') {
                    delete command.resumeToken
                    delete command.connectionToken
                }
                commands.push(command)
            }
            server.send(raw)
        })
        server.onMessage((raw) => {
            const message = typeof raw === 'string' ? (JSON.parse(raw) as ServerMessage) : undefined
            if (message?.type === 'speech_translation' && !real) return
            socket.send(raw)
            if (real || message?.type !== 'event') return
            const { event } = message
            if (
                event.kind !== 'chat' ||
                event.text !== original ||
                !event.language ||
                !event.actorId ||
                event.speechId === undefined
            )
                return
            const update: SpeechTranslationServerMessage = {
                type: 'speech_translation',
                actorId: event.actorId,
                speechId: event.speechId,
                locale,
                text: translation,
            }
            deliver = () => socket.send(JSON.stringify(update))
        })
    })
    return { commands, locale, original, real, translation, deliver: () => deliver?.() }
}

async function checkTranslation(
    page: Page,
    fixture: Awaited<ReturnType<typeof speechFixture>>,
    historyLabel: string,
    originalLabel: string
): Promise<void> {
    const history = page.getByRole('list', { name: historyLabel })
    if (!fixture.real) {
        await expect(history.getByText(fixture.original, { exact: true })).toBeVisible()
        fixture.deliver()
    }
    const row = history
        .getByRole('listitem')
        .filter({ has: page.getByText(originalLabel, { exact: true }) })
    await expect(row).toHaveCount(1)
    const main = row.locator(`> span[lang="${fixture.locale}"]`)
    await expect(main).toBeVisible()
    if (!fixture.real) await expect(main).toHaveText(fixture.translation)
    await row.getByText(originalLabel, { exact: true }).click()
    await expect(row.getByText(fixture.original, { exact: true })).toBeVisible()
}
