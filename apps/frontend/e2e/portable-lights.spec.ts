import { expect, test } from '@playwright/test'

import { expectEchoReconnect } from './echo-reconnect'
import { joinSocial, socialMenu } from './social-helpers'
import { gatherStarterMaterial } from './starter-market'
import { captureInitialSnapshot, enterBuilding, walkTo } from './world-navigation'

const merchantId = 'npc_merchant_1'

test('buys, equips, swaps and unequips portable lights through the shop and inventory', async ({
    page,
}) => {
    test.setTimeout(150_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    const initialSnapshot = captureInitialSnapshot(page)
    await joinSocial(page, 'portable-light-buyer')
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })

    const sources = initialSnapshot()?.adventure?.resourceNodes ?? []
    // Leave one fiber for archery after the boots. Four fibers and five sticks pay ≥14.
    const supplies = [
        { itemId: 'fiber', name: 'Волокно', quantity: 4 },
        { itemId: 'brushwood', name: 'Хворост', quantity: 5 },
    ] as const
    for (const { itemId, quantity } of supplies)
        await gatherStarterMaterial(page, sources, itemId, quantity)
    await enterBuilding(page, 'Лавка')
    await page.waitForFunction(
        (id) => window.__ratataTest!.observe().targets.some((target) => target.id === id),
        merchantId
    )
    const merchant = await page.evaluate(
        (id) => window.__ratataTest!.observe().targets.find((target) => target.id === id)!,
        merchantId
    )
    await walkTo(page, merchant.position, 20)
    await socialMenu(page, merchantId, /^Купить:/u)

    const shop = page.getByRole('dialog', { name: /^Товары · /u })
    const marketRow = (name: string) =>
        shop.locator('.market-row').filter({ has: page.getByText(name, { exact: true }) })
    const quantity = shop.getByRole('spinbutton')
    await shop.getByRole('tab', { name: 'Продать' }).click()
    for (const { name, quantity: amount } of supplies) {
        await quantity.fill(String(amount))
        await marketRow(name)
            .getByRole('button', { name: /^Продать /u })
            .click()
    }
    await expect
        .poll(() => page.evaluate(() => window.__ratataTest!.getState().snapshot!.adventure!.gold))
        .toBeGreaterThanOrEqual(13)
    await shop.getByRole('tab', { name: 'Купить' }).click()
    await quantity.fill('1')
    await marketRow('Факел').getByRole('button', { name: 'Купить · 3 ◈' }).click()
    await marketRow('Фонарь').getByRole('button', { name: 'Купить · 10 ◈' }).click()
    await expect
        .poll(() =>
            page.evaluate(() =>
                window.__ratataTest!.getState().player!.inventory.map((item) => item.itemId)
            )
        )
        .toEqual(['torch', 'lantern'])
    expect(
        await page.evaluate(() => window.__ratataTest!.getState().player!.lightSource)
    ).toBeUndefined()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(shop).toHaveCount(0)

    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyI')
    const bag = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
    const lightSlot = bag.locator('[data-equipment-slot="light"]')
    await expect(lightSlot).toHaveAccessibleName('Свет')
    const light = () => page.evaluate(() => window.__ratataTest!.getState().player?.lightSource)
    for (const [itemId, label] of [
        ['torch', 'Факел'],
        ['lantern', 'Фонарь'],
    ] as const) {
        await bag.getByRole('button', { name: label, exact: true }).click()
        await bag.getByRole('button', { name: 'Надеть', exact: true }).click()
        await expect.poll(light).toBe(itemId)
        await expect(lightSlot.getByRole('img', { name: label })).toBeVisible()
    }
    await expect(bag.getByRole('button', { name: 'Факел', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bag).toHaveCount(0)
    await expectEchoReconnect(page)
    await page.keyboard.press('KeyI')
    await expect(bag).toBeVisible()
    await lightSlot.click()
    await bag.getByRole('button', { name: 'Снять', exact: true }).click()
    await expect.poll(light).toBeUndefined()
    await expect(lightSlot).toHaveAccessibleName('Свет')
    await expect(bag.getByRole('button', { name: 'Фонарь', exact: true })).toBeVisible()
})
