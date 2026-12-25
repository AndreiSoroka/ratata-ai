import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

test('CityDemandReport keeps heating figures scrollable on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 460 })
    await page.goto(uiStoryUrl('entities-shops-citydemandreport--heating-supply'))
    const report = page.getByRole('region', { name: 'Спрос города' })
    await expect(report).toHaveAttribute('data-fantasy-border', 'border-026')
    await expect(report.getByText('Прокрутите таблицу по горизонтали')).toBeVisible()
    const fuel = report.getByRole('row').filter({ hasText: 'Хворост' })
    await expect(fuel.getByRole('rowheader').locator('.ui-item-slot img')).toBeVisible()
    await expect(fuel.getByRole('cell')).toHaveText(['6 / 12 / 24', '2', '1 / 3 ◈', '3 / 1', '0'])
    await readyUiStory(page)
    await expectUiFits(report, 320)
    const scroll = report.locator('.city-demand__scroll')
    expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
    await expect(report).toHaveScreenshot('city-demand-heating-supply-320.png')
    await scroll.evaluate((element) => {
        element.scrollLeft = element.scrollWidth
    })
    await expect(fuel.getByRole('cell', { name: '3 / 1', exact: true })).toBeInViewport()
})

test('CityDemandReport displays all columns together on a wide screen', async ({ page }) => {
    await page.goto(uiStoryUrl('entities-shops-citydemandreport--default'))
    const report = page.getByRole('region', { name: 'Спрос города' })
    await expect(report.getByText('Расход еды за 10 мин: 4 порц.')).toBeVisible()
    const apple = report.getByRole('row').filter({ hasText: 'Яблоко' })
    await expect(apple.getByRole('cell')).toHaveText(['24 / 24 / 48', '—', '1 / 3 ◈', '6 / 4', '2'])
    await expect(
        report.getByRole('columnheader', { name: 'Испортилось за 10 мин' })
    ).toBeInViewport()
    await expect(report.getByText('Прокрутите таблицу по горизонтали')).toBeHidden()
    await readyUiStory(page)
    await expect(report).toHaveScreenshot('city-demand-default-1280.png')
})

test('CityMarket blocks purchases when heating fuel runs out', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 460 })
    await page.goto(uiStoryUrl('entities-shops-citymarket--heating-shortage'))
    const market = page.getByRole('region', { name: 'Городской рынок' })
    const buy = market.getByRole('tabpanel', { name: 'Купить' })
    await expect(buy.locator('.city-market__stock')).toHaveAttribute(
        'data-fantasy-border',
        'border-004'
    )
    await expect(buy.getByText('Хворост')).toBeVisible()
    await expect(buy.getByText('На складе 0 / 24')).toBeVisible()
    await expect(buy.getByRole('button', { name: 'Нет товара' })).toBeDisabled()
    await readyUiStory(page)
    await expectUiFits(market, 390)
    await expect(market).toHaveScreenshot('city-market-heating-shortage-390.png')
})

test('CityMarket quotes arrow bundles on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 670 })
    await page.goto(uiStoryUrl('entities-shops-citymarket--arrow-bundles'))
    const market = page.getByRole('region', { name: 'Городской рынок' })
    await expect(market.getByText('Пачка из 10 стрел')).toHaveCount(2)
    const quantity = market.getByRole('spinbutton')
    await quantity.fill('2')
    await expect(market.getByRole('button', { name: 'Купить 20 · 10 ◈' })).toBeEnabled()
    await expect(market.getByRole('button', { name: 'Купить 20 · 20 ◈' })).toBeDisabled()
    await readyUiStory(page)
    await expectUiFits(market, 390)
    await expect(market).toHaveScreenshot('city-market-arrow-bundles-390.png')

    await quantity.fill('11')
    const limit = market.getByRole('button', { name: 'До 10 пачек за раз', disabled: true })
    await expect(limit).toHaveCount(2)
    await expectUiFits(market, 390)
    await expect(market).toHaveScreenshot('city-market-arrow-limit-390.png')
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(limit.first()).toBeInViewport()
    await expectUiFits(market, 1280)
})

test('CityMarket shows clothing effects alongside prices on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 670 })
    await page.goto(uiStoryUrl('entities-shops-citymarket--clothing'))
    const market = page.getByRole('region', { name: 'Городской рынок' })
    const buy = market.getByRole('tabpanel', { name: 'Купить' })
    await expect(buy.locator('.market-row__effect')).toHaveCount(6)
    const mail = buy.locator('.market-row').filter({ hasText: 'Кольчуга' })
    await expect(mail.getByText(/\+4.*брони/u)).toBeVisible()
    await expect(mail.getByRole('button', { name: /Купить/u })).toBeEnabled()
    await readyUiStory(page)
    await expectUiFits(market, 320)
    await expect(market).toHaveScreenshot('city-market-clothing-320.png')
})

test('CityMarket shows the sellable stock separately from all items in the bag', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 460 })
    await page.goto(uiStoryUrl('entities-shops-citymarket--sell-only'))
    const market = page.getByRole('region', { name: 'Городской рынок' })
    await expect(market.getByRole('tab')).toHaveCount(1)
    const sell = market.getByRole('tab', { name: 'Продать' })
    await sell.press('Home')
    await expect(sell).toHaveAttribute('aria-selected', 'true')
    const stock = market.getByRole('tabpanel', { name: 'Продать' })
    await expect(stock.getByText('В сумке 4')).toBeVisible()
    await expect(stock.getByText('Можно продать: 2')).toBeVisible()
    await expect(stock.getByRole('button', { name: /^Продать 1 /u }).first()).toBeEnabled()
    await market.getByRole('spinbutton').fill('3')
    await expect(stock.getByRole('button', { name: /^Продать 3 /u }).first()).toBeDisabled()
    await readyUiStory(page)
    await expectUiFits(market, 320)
    await expect(market).toHaveScreenshot('city-market-sell-only-320.png')
})

test('CityMarket presents free supplies without a tax or stock count', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 460 })
    await page.goto(uiStoryUrl('entities-shops-citymarket--debug-supply'))
    const market = page.getByRole('region', { name: 'Мегаторговец' })
    await expect(market.getByRole('tab', { name: 'Купить' })).toBeVisible()
    await expect(market.getByRole('tab', { name: 'Продать' })).toHaveCount(0)
    await expect(market.getByText('Кость', { exact: true })).toBeVisible()
    await expect(market.getByRole('button', { name: 'Купить · 0 ◈' })).toBeEnabled()
    await expect(market.getByText('Все предметы бесплатны, запас не ограничен.')).toBeVisible()
    await readyUiStory(page)
    await expectUiFits(market, 390)
    await expect(market).toHaveScreenshot('city-market-debug-supply-390.png')
})

test('RepairWorkshop shows affordable repairs and disables them when blocked', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 460 })
    await page.goto(uiStoryUrl('entities-shops-repairworkshop--default'))
    const workshop = page.getByRole('region', { name: 'Ремонт снаряжения' })
    await expect(workshop).toHaveAttribute('data-fantasy-border', 'border-026')
    await expect(workshop.locator('.ui-item-slot img')).toHaveCount(2)
    const sword = workshop.getByRole('button', { name: 'Починить · 10 ◈' })
    const axe = workshop.getByRole('button', { name: 'Починить · 2 ◈' })
    const repairAll = workshop.getByRole('button', { name: 'Починить всё · 12 ◈' })
    await expect(workshop.getByText('0 / 200 · надето')).toBeVisible()
    await expect(workshop.getByText('850 / 1000')).toBeVisible()
    await expect(sword).toBeEnabled()
    await expect(axe).toBeEnabled()
    await expect(repairAll).toBeEnabled()
    await readyUiStory(page)
    await expectUiFits(workshop, 390)
    await expect(workshop).toHaveScreenshot('repair-workshop-390.png')

    await page.goto(uiStoryUrl('entities-shops-repairworkshop--blocked'))
    await expect(sword).toBeDisabled()
    await expect(axe).toBeDisabled()
    await expect(repairAll).toBeDisabled()
})

test('ItemCondition describes a broken item with no durability left', async ({ page }) => {
    await page.goto(uiStoryUrl('entities-items-itemcondition--broken'))
    await expect(page.getByText('Сломано — нужен ремонт')).toBeVisible()
    await expect(page.getByRole('meter')).toHaveAttribute('value', '0')
    await expect(page.getByRole('meter')).toHaveAttribute('max', '200')
})
