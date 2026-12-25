import { expect, type Page, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

async function openCard(page: Page, story: string, { width = 320, args = '' } = {}) {
    await page.setViewportSize({ width, height: 640 })
    const url = uiStoryUrl(`entities-quests-guildquestcard--${story}`)
    await page.goto(args ? `${url}&${new URLSearchParams({ args })}` : url)
    const card = page.getByRole('article', { name: 'Общий контракт', exact: true })
    await expect(card).toBeVisible()
    await readyUiStory(page)
    await expectUiFits(card, width)
    return card
}

test('shows a ready contract with the shared progress bar and chat turn-in guidance', async ({
    page,
}) => {
    const card = await openCard(page, 'default', { width: 1280 })
    const progress = card.getByRole('progressbar', { name: 'Доступно в рюкзаке лидера' })
    await expect(progress).toHaveAttribute('aria-valuenow', '3')
    await expect(progress).toHaveAttribute('aria-valuemax', '3')
    const trophy = card.getByRole('listitem').filter({ hasText: 'Слизневое сердце × 3' })
    await expect(trophy.locator('img')).toBeVisible()
    await expect(card.getByText(/Попросите Миру принять заказ/)).toBeVisible()
    await expect(card).not.toContainText('вклад в цель')
    await expect(card.getByRole('button')).toHaveCount(1)
    await expect(card.getByRole('button', { name: 'Отказаться от договора' })).toBeEnabled()
    await expect(card).toHaveScreenshot('guild-quest-ready-1280.png')
})

test('asks a party member to trade hearts to the leader', async ({ page }) => {
    const card = await openCard(page, 'party-member')
    const progress = card.getByRole('progressbar', { name: 'Доступно в рюкзаке лидера' })
    await expect(progress).toHaveAttribute('aria-valuenow', '2')
    await expect(card.getByText(/Передайте трофеи лидеру через обмен/)).toBeVisible()
    await expect(card.getByRole('button', { name: 'Отказаться от договора' })).toBeDisabled()
    await expect(card).toHaveScreenshot('guild-quest-party-member-320.png')
})

test('shows two bones and an empty progress bar for the solo road contract', async ({ page }) => {
    const card = await openCard(page, 'skeleton-hunt')
    const progress = card.getByRole('progressbar', { name: 'Доступно для сдачи' })
    await expect(progress).toHaveAttribute('aria-valuenow', '0')
    await expect(progress).toHaveAttribute('aria-valuemax', '2')
    await expect(card.getByText('Кость × 2')).toBeVisible()
    await expect(card.getByText('40 золотых')).toBeVisible()
    await expect(card).toHaveScreenshot('guild-quest-bones-320.png')
})

test('shows automatic settlement after the worker verifies the site', async ({ page }) => {
    const card = await openCard(page, 'verified')
    await expect(card.getByText('Участок проверен. Мира подойдёт в городе')).toBeVisible()
    await expect(card).not.toContainText('попросите принять работу')
    await expect(card).not.toContainText('Нужно дождаться')
    await expect(card).toHaveScreenshot('guild-quest-verified-320.png')
})

test('explains a blocked verification trip after the trophy is accepted', async ({ page }) => {
    const card = await openCard(page, 'trial-blocked')
    await expect(card.getByText('Работник пробует работать', { exact: true })).toBeVisible()
    await expect(card.getByRole('status')).toHaveText(/Пшеница ещё растёт/)
    await expect(card.getByText(/Трофей принят/)).toBeVisible()
    await expect(card.getByRole('button', { name: 'Передать трофей и доложить' })).toBeHidden()
    await expect(card.getByRole('button', { name: 'Отказаться от обращения' })).toBeEnabled()
    await expect(card).toHaveScreenshot('guild-quest-trial-blocked-320.png')
})

test('shows where the skeleton blocked the route to the mine', async ({ page }) => {
    const card = await openCard(page, 'blocked-ore-route')
    await expect(card.locator('dd').getByText('Северные предместья', { exact: true })).toBeVisible()
    await expect(card.locator('dd').getByText('Северная застава', { exact: true })).toBeVisible()
    await expect(card).toHaveScreenshot('guild-quest-blocked-ore-route-320.png')
})

test('shows a single wolf fang for a wolf sighting', async ({ page }, info) => {
    const card = await openCard(page, 'wolf-sighting')
    await expect(card.locator('dd').getByText('Волк', { exact: true })).toBeVisible()
    const trophy = card.getByRole('listitem').filter({ hasText: 'Волчий клык × 1' })
    await expect(trophy.locator('img')).toHaveJSProperty('naturalWidth', 16)
    await card.screenshot({ path: info.outputPath('guild-quest-wolf-320.png') })
})

test('shows the trophy and disables abandoning for players without permission', async ({
    page,
}) => {
    const card = await openCard(page, 'awaiting-proof')
    const trophy = card.getByRole('listitem').filter({ hasText: 'Кость × 1' })
    await expect(trophy.locator('img')).toHaveJSProperty('naturalWidth', 16)
    await expect(card.getByText('Подойдёт трофей, найденный раньше.')).toHaveCount(0)
    const abandon = card.getByRole('button', { name: 'Отказаться от обращения' })
    await expect(card.getByRole('button')).toHaveCount(1)
    await expect(abandon).toBeEnabled()

    await openCard(page, 'awaiting-proof', { args: 'canAbandon:!false' })
    await expect(abandon).toBeDisabled()
})

test('shows the player’s share and identifies who receives item rewards', async ({ page }) => {
    const card = await openCard(page, 'shared-reward')
    await expect(card.getByText('Получено вами: 15 золотых', { exact: true })).toBeVisible()
    await expect(card.getByRole('listitem').filter({ hasText: 'Яблоко × 1' })).toBeVisible()
    await expect(
        card.getByText('Предметную награду получает тот, кто сдаёт договор.')
    ).toBeVisible()
    await expect(card.getByRole('button')).toHaveCount(0)
})
