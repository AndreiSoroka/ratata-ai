import { expect, type Page, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

const stories = {
    cart: 'entities-scenarios-scenariocartstepfields',
    combat: 'entities-scenarios-scenariocombatstepfields',
    deposit: 'entities-scenarios-scenariodepositstepfields',
    plot: 'entities-scenarios-scenariofarmplotfield',
}

async function openFields(page: Page, subject: keyof typeof stories, variant = 'default') {
    await page.goto(uiStoryUrl(`${stories[subject]}--${variant}`))
    const fields = page.locator('#storybook-root > .automation-fields')
    await expect(fields).toBeVisible()
    return fields
}

const variants = {
    cart: ['default', 'detach', 'missing-cart'],
    combat: ['default', 'attack', 'follow', 'missing-ability'],
    deposit: ['default', 'all-items', 'missing-chest'],
    plot: ['default', 'unselected', 'missing-plot'],
}
for (const subject of Object.keys(stories) as (keyof typeof stories)[]) {
    for (const variant of variants[subject]) {
        for (const width of variant === 'default' ? [1280, 320] : [320]) {
            test(`scenario ${subject} fields ${variant} at ${width}px`, async ({ page }) => {
                await page.setViewportSize({ width, height: 844 })
                const fields = await openFields(page, subject, variant)
                await readyUiStory(page)
                await expectUiFits(fields, width)
                expect(await fields.evaluate((root) => root.scrollWidth <= root.clientWidth)).toBe(
                    true
                )
                await expect(fields).toHaveScreenshot(`scenario-${subject}-${variant}-${width}.png`)
            })
        }
    }
}

test('a missing cart can be replaced by the nearest one or detached', async ({ page }) => {
    const fields = await openFields(page, 'cart', 'missing-cart')
    const cart = fields.getByRole('combobox', { name: 'Тележка', exact: true })
    const action = fields.getByRole('combobox', { name: 'Действие с тележкой' })
    await expect(cart.locator('option:checked')).toBeDisabled()
    await expect(cart).toHaveValue('market-cart')
    await cart.selectOption('')
    await expect(cart.locator('option:disabled')).toHaveCount(0)
    await action.selectOption('detach')
    await expect(cart).toHaveCount(0)
    await action.selectOption('attach')
    await expect(cart).toHaveValue('')
})

test('ability changes reset the target and reaction targets appear only when allowed', async ({
    page,
}) => {
    const fields = await openFields(page, 'combat')
    const ability = fields.getByRole('combobox', { name: 'Умение' })
    const target = fields.getByRole('combobox', { name: 'Выбор цели' })
    await expect(target).toHaveValue('visible_enemy')
    await expect(target.locator('option[value="reaction_target"]')).toHaveCount(0)
    await ability.selectOption('barrier')
    await expect(target).toHaveValue('self')
    await expect(target.locator('option')).toHaveCount(1)
    await openFields(page, 'combat', 'follow')
    await expect(ability).toHaveCount(0)
    await expect(target).toHaveValue('reaction_target')
    await target.selectOption('nearest_friendly')
    await expect(target).toHaveValue('nearest_friendly')
})

test('a miner can edit one material, add another and explicitly return to all items', async ({
    page,
}) => {
    const fields = await openFields(page, 'deposit')
    const item = (index: number) =>
        fields.getByRole('combobox', { name: `Тип предмета ${index}`, exact: true })
    const add = fields.getByRole('combobox', { name: 'Добавить тип предмета' })
    await expect(item(1)).toHaveValue('iron_ore')
    await expect(item(2)).toHaveValue('stone')
    await expect(add.locator('option[value="stone"]')).toBeDisabled()
    await item(1).selectOption('wood')
    await expect(item(2)).toHaveValue('stone')
    await add.selectOption('iron_ore')
    await expect(item(3)).toHaveValue('iron_ore')
    await expect(add).toHaveValue('')
    await item(2).selectOption('')
    await expect(item(1)).toHaveValue('wood')
    await expect(item(2)).toHaveValue('iron_ore')
    await item(2).selectOption('')
    await item(1).selectOption('')
    await expect(add).toHaveCount(0)
    const all = fields.getByRole('combobox', { name: 'Тип предмета', exact: true })
    await expect(all.locator('option:checked')).toHaveText('Все подходящие предметы')
})

test('a previously selected plot stays unavailable until another visible plot is chosen', async ({
    page,
}) => {
    const fields = await openFields(page, 'plot', 'missing-plot')
    const plot = fields.getByRole('combobox', { name: 'Грядка' })
    await expect(plot.locator('option:checked')).toHaveText('Выбранная грядка сейчас не видна')
    await expect(plot.locator('option:checked')).toBeDisabled()
    const next = await plot.locator('option:enabled').first().getAttribute('value')
    await plot.selectOption(next!)
    await expect(plot).toHaveValue(next!)
    await expect(plot.locator('option:checked')).toBeEnabled()
    await expect(plot.getByText('Выбранная грядка сейчас не видна')).toHaveCount(0)
})
