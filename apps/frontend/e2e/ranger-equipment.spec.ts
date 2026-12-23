import { expect, test } from '@playwright/test'

test('a new ranger can stow the slingshot and equip the same instance again', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?test=1')
    await page.waitForFunction(() => Boolean(window.__ratataTest))
    await page.evaluate(() => window.__ratataTest!.join('ranger-gear', 'ranger'))
    const player = () => page.evaluate(() => window.__ratataTest!.getState().player!)
    const sling = (await player()).equipment.weapon!
    expect(sling.itemId).toBe('slingshot')
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyI')
    const bag = page.getByRole('dialog', { name: 'Инвентарь и снаряжение' })
    const offhand = bag.locator('[data-equipment-slot="offhand"]')
    await expect(offhand).toHaveAccessibleDescription(/Обе руки заняты.*Рогатка/u)
    await bag.locator('[data-equipment-slot="weapon"]').click()
    await bag.getByRole('button', { name: 'Снять', exact: true }).click()
    await expect.poll(async () => (await player()).equipment.weapon).toBeUndefined()
    const stowed = await player()
    const index = stowed.inventory.findIndex((item) => item.instanceId === sling.instanceId)
    expect(index).toBeGreaterThanOrEqual(0)
    await expect(offhand).not.toHaveAccessibleDescription(/Обе руки заняты/u)
    await bag.locator('.inventory-slot').nth(index).click()
    await bag.getByRole('button', { name: 'Надеть', exact: true }).click()
    await expect.poll(async () => (await player()).equipment.weapon).toEqual(sling)
    await expect(offhand).toHaveAccessibleDescription(/Обе руки заняты.*Рогатка/u)
    expect((await player()).inventory.some((item) => item.instanceId === sling.instanceId)).toBe(
        false
    )
})
