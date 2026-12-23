import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, type Page, test } from '@playwright/test'

import { currentMap, mapObjects } from './dungeon-navigation'
import { joinSocial } from './social-helpers'
import { gatherStarterMaterial, materialCount } from './starter-market'
import { captureInitialSnapshot, enterBuilding, walkTo } from './world-navigation'
import { selectWorldTarget } from './world-target-ui'

test('shows how much fiber is missing and crafts boots after gathering it', async ({ page }) => {
    test.setTimeout(90_000)
    const initial = captureInitialSnapshot(page)
    await joinSocial(page, 'Ремесленник', 'ranger')
    const character = page.getByRole('dialog', { name: 'Персонаж', exact: true })
    const boots = character.getByRole('article').filter({ hasText: 'Сплести сапоги' })
    const craft = boots.getByRole('button', { name: 'Создать', exact: true })

    await openCrafting(page)
    await expect(craft).toBeDisabled()
    await expect(boots.getByText('Не хватает материалов для ремесла. Волокно × 3.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(character).toBeHidden()
    await gatherStarterMaterial(page, initial()!.adventure!.resourceNodes, 'fiber', 3)
    await openCrafting(page)
    await expect(craft).toBeEnabled()
    await craft.click()
    await expect.poll(() => materialCount(page, 'boots')).toBe(1)
})

test('shows the ore deficit and recalculates the selected furnace fuel deficit', async ({
    page,
}) => {
    test.setTimeout(135_000)
    await joinSocial(page, 'Плавильщик без припасов')
    await enterBuilding(page, 'Кузница')
    const position = mapObjects(await currentMap(page), 'World interactions').find(
        ({ type }) => type === 'furnace'
    )!
    await walkTo(page, { x: position.x + 16, y: position.y + 27 }, 6)
    const furnace = `${CENTER_LOCATION_ID}:furnace:smithy`
    await expect
        .poll(
            () =>
                page.evaluate(
                    (id) =>
                        window
                            .__ratataTest!.getState()
                            .snapshot?.adventure?.worldObjects?.find(
                                ({ id: objectId }) => objectId === id
                            )?.furnace?.status,
                    furnace
                ),
            { timeout: 45_000 }
        )
        .toBe('idle')
    await selectWorldTarget(page, `world:${furnace}`)
    await page.keyboard.press('KeyF')
    const panel = page.getByRole('dialog', { name: 'Печь' })
    const reason = panel.getByText(/^Не хватает материалов для плавки\./u)

    await expect(panel.getByRole('button', { name: 'Начать плавку' })).toBeDisabled()
    await expect(reason).toContainText('Железная руда × 1')
    await expect(reason).toContainText('Древесина × 5')
    await expect(reason).toContainText('Хворост × 1')
    await panel.getByRole('combobox', { name: 'Топливо' }).selectOption('brushwood')
    await expect(reason).toContainText('Хворост × 30')
    await expect(reason).toContainText('Железная руда × 1')
    await expect(reason).not.toContainText('Древесина')
})

async function openCrafting(page: Page) {
    await page.locator('canvas[data-game-canvas=true]').focus()
    await page.keyboard.press('KeyP')
    await page.getByRole('tab', { name: 'Ремесло', exact: true }).click()
}
