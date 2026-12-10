import { expect, type Page, type Route, test } from '@playwright/test'

import {
    defaultNpcAiSelection,
    npcAiProviderCatalog,
    npcAiProviderNames,
    parseNpcAiSelection,
} from '../../backend/src/ai/providerSelection'
import type { NpcAiSettingsView } from '../../backend/src/ai/providerSettings'
import { createNpcAiSettingsHandler } from '../../backend/src/npcAiSettingsServer'

const origin = 'http://npc-settings.test'

function view(selection = defaultNpcAiSelection(['codex'])): NpcAiSettingsView {
    return {
        world: 'ready',
        providers: npcAiProviderNames.map((name) => ({
            ...npcAiProviderCatalog[name],
            name,
            choice: selection[name],
            active: selection[name].enabled,
            status: { state: 'ready' },
        })),
        assignments: [{ actorId: 'npc-1', role: 'companion', provider: 'codex' }],
    }
}

// Serve the real HTML, external modules and CSP entirely inside the test.
test.beforeEach(async ({ page }) => {
    let state = view()
    const handler = createNpcAiSettingsHandler(
        {
            worldMode: { readMode: () => 'online_ai', writeMode: () => undefined },
            npcAi: {
                view: () => state,
                async update(selection) {
                    state = view(parseNpcAiSelection(selection))
                    return state
                },
                recheck(name) {
                    const provider = state.providers.find((entry) => entry.name === name)!
                    provider.status = { state: 'checking' }
                    return state
                },
            },
        },
        { port: 80, shared: true }
    )
    await page.route(origin + '/**', async (route) => {
        const request = route.request()
        const response = await handler(
            new Request(request.url(), {
                method: request.method(),
                headers: { ...request.headers(), host: new URL(origin).host },
                body: request.postData(),
            })
        )
        await route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: await response.text(),
        })
    })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'))
})

function controls(page: Page) {
    const card = page.getByRole('group').filter({ hasText: 'Codex CLI' })
    return {
        model: card.getByLabel('Модель'),
        effort: card.getByLabel('Reasoning'),
        check: card.getByRole('button', { name: 'Проверить' }),
        save: page.getByRole('button', { name: 'Сохранить' }),
    }
}

test('waits for initial state and keeps the draft after a failed save', async ({ page }) => {
    const errors: Error[] = []
    page.on('pageerror', (error) => errors.push(error))
    await page.route('**/api/state', (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.goto(origin)
    const { model, save } = controls(page)
    await expect(page.getByText('Сервер игры недоступен.')).toBeVisible()
    await expect(save).toBeDisabled()
    await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit())
    await page.clock.fastForward(2000)
    await expect(save).toBeEnabled()
    await model.fill('custom')
    await page.route(
        '**/api/selection',
        (route) => route.fulfill({ status: 400, json: { error: 'Не удалось сохранить' } }),
        { times: 1 }
    )
    await save.click()
    await expect(page.getByText('Не удалось сохранить')).toBeVisible()
    await expect(model).toHaveValue('custom')
    await save.click()
    await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
    expect(errors).toEqual([])
})

test('polls provider health without replacing the focused field or losing unsaved choices', async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(origin)
    const { model, effort, check } = controls(page)
    await model.focus()
    await model.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 4))
    const changed = view()
    changed.world = 'checking'
    await page.route('**/api/state', (route) => route.fulfill({ json: changed }), { times: 1 })
    await page.clock.fastForward(2000)
    await expect(page.getByText(/Мир ждёт проверки/)).toBeVisible()
    await expect(model).toBeFocused()
    await expect(model).toHaveJSProperty('selectionStart', 1)
    await expect(model).toHaveJSProperty('selectionEnd', 4)

    await model.fill('draft')
    await effort.selectOption('high')
    await check.click()
    await expect(check).toBeDisabled()
    await expect(page.getByText('проверяется…')).toBeVisible()
    changed.providers[0]!.status = { state: 'failed', reason: 'Провайдер недоступен' }
    changed.assignments[0]!.provider = null
    await page.route('**/api/state', (route) => route.fulfill({ json: changed }), { times: 1 })
    await page.clock.fastForward(2000)
    await expect(page.getByText('Провайдер недоступен')).toBeVisible()
    await expect(page.getByRole('cell', { name: '—' })).toBeVisible()
    await expect(check).toBeEnabled()
    await expect(model).toHaveValue('draft')
    await expect(effort).toHaveValue('high')
})

async function holdNext(page: Page, path: string) {
    const request = Promise.withResolvers<Route>()
    await page.route(origin + path, (route) => request.resolve(route), { times: 1 })
    return request
}

test('keeps edits made during save and ignores a late pre-save poll', async ({ page }) => {
    await page.goto(origin)
    const { model, save } = controls(page)
    await expect(save).toBeEnabled()
    const poll = await holdNext(page, '/api/state')
    await page.clock.fastForward(2000)
    const oldRequest = await poll.promise
    const put = await holdNext(page, '/api/selection')
    await model.fill('first')
    await save.click()
    const firstSave = await put.promise
    await expect(save).toBeDisabled()
    await model.fill('second')
    await firstSave.fallback()
    await expect(page.getByText('Есть несохранённые изменения')).toBeVisible()
    await expect(model).toBeFocused()
    await expect(model).toHaveValue('second')
    await save.click()
    await expect(page.getByText('Сохранено', { exact: true })).toBeVisible()
    const finished = page.waitForEvent('requestfinished', {
        predicate: (request) => request === oldRequest.request(),
    })
    await oldRequest.fulfill({ json: { ...view(), world: 'checking' } })
    await finished
    await page.clock.runFor(50)
    await expect(model).toHaveValue('second')
    await expect(page.getByText(/Мир запущен/)).toBeVisible()
    await page.reload()
    await expect(model).toHaveValue('second')
})
