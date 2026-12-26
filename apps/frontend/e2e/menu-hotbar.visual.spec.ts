import { expect, test } from '@playwright/test'

import { expectThemedBorder, heroThemeCases } from './hero-theme-visual'
import { expectUiFits, readyUiStory } from './ui-story-ready'

const thirdSlotLabels = {
    vanguard: 'Пусто',
    ranger: 'Снайперский выстрел',
    arcanist: 'Барьер',
    cleric: 'Пусто',
}

for (const { heroClass, border, borderWidth, ability } of heroThemeCases) {
    const attack = heroClass === 'ranger' ? /^1: Удар оружием/ : /^1: Удар ножом/
    for (const width of [1280, 390, 320]) {
        const suffix = width === 1280 ? '' : `-${width}`

        test(`production ${heroClass} hotbar preset at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 })
            await page.goto(`/iframe.html?id=game-actionhotbar--${heroClass}&viewMode=story`)
            const bar = page.getByLabel('Быстрые действия')
            await expect(
                bar.getByRole('button', { name: attack }).locator('[data-input-icon="1"]')
            ).toBeVisible()
            await expect(
                bar.getByRole('button', { name: new RegExp(`^2: ${ability}`) })
            ).toBeVisible()
            await expect(
                bar.getByRole('button', { name: new RegExp(`^3: ${thirdSlotLabels[heroClass]}`) })
            ).toBeVisible()
            const menu = bar.getByRole('button', { name: 'Игровое меню' })
            await expect(menu.locator('[data-fantasy-panel="panel-001"]')).toBeVisible()
            await expectThemedBorder(bar.locator('.hud-frame__border'), border, borderWidth)
            await expectUiFits(bar, width)
            await readyUiStory(page)
            await expect(bar).toHaveScreenshot(`hotbar-${heroClass}${suffix}.png`)
        })
    }
}
for (const width of [1280, 390]) {
    test(`production cleric waiting for a prayer target at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/iframe.html?id=game-actionhotbar--cleric-waiting&viewMode=story')
        const bar = page.getByLabel('Быстрые действия')
        await expect(bar.getByRole('status')).toHaveText('Ждём подходящую цель')
        await expect(bar.getByRole('button', { name: /^2: Молитва/ })).toHaveAttribute(
            'aria-pressed',
            'true'
        )
        await expectUiFits(bar, width)
        await readyUiStory(page)
        await expect(bar).toHaveScreenshot(`hotbar-cleric-waiting-${width}.png`)
    })
}

test('production melee hotbar shows the weak strike shortcut while waiting for energy', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1280, height: 844 })
    await page.goto('/iframe.html?id=game-actionhotbar--melee-waiting&viewMode=story')
    const bar = page.getByLabel('Быстрые действия')
    await expect(bar.getByRole('status')).toHaveText('Ждём силы · 1 — слабый удар')
    await expect(bar.getByRole('status').locator('[data-input-icon="1"]')).toBeVisible()
    await expect(bar.getByRole('button', { name: /^1: Удар ножом/ })).toHaveAttribute(
        'aria-pressed',
        'true'
    )
    await expectUiFits(bar, 1280)
    await readyUiStory(page)
    await expect(bar).toHaveScreenshot('hotbar-melee-waiting-1280.png')
})

for (const width of [1280, 390, 320]) {
    for (const { state, second, pressed, contextCount } of [
        { state: 'blade-techniques', second: 'Широкий размах', pressed: 'false', contextCount: 1 },
        { state: 'blade-guard', second: 'Глухая оборона', pressed: 'true', contextCount: 2 },
    ]) {
        test(`production ${state} hotbar at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 844 })
            await page.goto(`/iframe.html?id=game-actionhotbar--${state}&viewMode=story`)
            const bar = page.getByLabel('Быстрые действия')
            await expect(bar).toBeVisible()
            await expect(page.getByRole('status', { name: 'Серия ударов' })).toHaveText(
                'Серия ударов: 2 / 3'
            )
            const secondSlot = bar.getByRole('button', { name: new RegExp(`^2: ${second}`) })
            await expect(secondSlot).toBeVisible()
            await expect(secondSlot).toHaveAttribute('aria-pressed', pressed)
            await expect(bar.getByLabel('Автоповтор')).toHaveCount(0)
            const frame = bar.locator('.hud-frame')
            await expect(frame).toHaveCount(1)
            const fourthSlot = frame.getByRole('button', { name: /^4:/ })
            const menuButton = frame.getByRole('button', { name: 'Игровое меню' })
            await expect(menuButton).toBeVisible()
            const [fourthBounds, menuBounds] = await Promise.all([
                fourthSlot.boundingBox(),
                menuButton.boundingBox(),
            ])
            expect(menuBounds!.x).toBeGreaterThanOrEqual(fourthBounds!.x + fourthBounds!.width)
            expect(menuBounds!.y).toBeLessThan(fourthBounds!.y + fourthBounds!.height)
            expect(menuBounds!.y + menuBounds!.height).toBeGreaterThan(fourthBounds!.y)
            const context = page.locator('.hotbar-context__line')
            await expect(context).toHaveCount(contextCount)
            const lines = await context.all()
            const boxes = await Promise.all(lines.map((line) => line.boundingBox()))
            expect(
                boxes.every(
                    (box, index) =>
                        index === 0 || boxes[index - 1]!.y + boxes[index - 1]!.height < box!.y
                )
            ).toBe(true)
            const bounds = await bar.boundingBox()
            expect(bounds!.x).toBeGreaterThanOrEqual(0)
            expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
            await readyUiStory(page)
            await expect(page).toHaveScreenshot(`hotbar-${state}-${width}.png`)
        })
    }
}

test('production hotbar assignment opens and dismisses at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await page.goto('/iframe.html?id=game-actionhotbar--assignment&viewMode=story')
    const picker = page.getByRole('dialog', { name: 'Назначить слот 4' })
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('button', { name: /Быстрый выстрел/ })).toBeFocused()
    await expect(picker.getByRole('button', { name: /Снайперский выстрел.*20 EN/ })).toBeVisible()
    await readyUiStory(page)
    await expect(picker).toHaveScreenshot('hotbar-assignment-320.png')
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
})

for (const [story, durationMs] of [
    ['archer-shots', 700],
    ['quick-shot', 200],
] as const) {
    test(`${story} aim and release stay distinguishable in the effect preview`, async ({
        page,
    }, info) => {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(
            `/iframe.html?id=combat-authoritative-effect-shapes--${story}&viewMode=story`
        )
        await expect(
            page.getByRole('img', { name: `Прицеливание · ${durationMs} мс` })
        ).toBeVisible()
        await expect(page.getByRole('img', { name: 'Выпуск стрелы' })).toBeVisible()
        await readyUiStory(page)
        await page.screenshot({ path: info.outputPath(`${story}-phases-390.png`) })
    })
}

for (const width of [1280, 390, 320]) {
    test(`production game menu at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto('/iframe.html?id=game-gamemenu--open&viewMode=story&mute=1')
        const menu = page.getByRole('dialog', { name: 'Игровое меню' })
        await expect(menu).toBeVisible({ timeout: 25_000 })
        await expect(menu.getByRole('button', { name: 'Вернуться в игру' })).toBeFocused()
        await expect(menu.getByRole('button', { name: 'Вернуться в игру' })).toHaveAttribute(
            'data-focus-ring',
            'false'
        )
        const npcVoice = menu.getByRole('button', { name: 'Озвучка NPC' })
        await expect(npcVoice).toBeVisible()
        await expect(npcVoice).toHaveText('Озвучка NPC: выключена')
        await expect(npcVoice).toBeDisabled()
        await expect(menu.getByText('В этом режиме звук отключён.')).toHaveCount(0)
        await expect(menu.locator('.menu-panel__divider').last()).toHaveAttribute(
            'data-fantasy-divider',
            'divider-000'
        )
        await expect(menu.locator('.menu-panel__divider').last()).toHaveAttribute(
            'data-fantasy-divider-ends',
            'both'
        )
        await page.keyboard.press('Tab')
        await expect(menu.getByRole('button', { name: 'Персонаж · P', exact: true })).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(menu.getByRole('button', { name: 'Инвентарь · I', exact: true })).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(menu.getByRole('button', { name: 'Метки', exact: true })).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(menu.getByRole('button', { name: 'Сценарии', exact: true })).toBeFocused()
        await page.keyboard.press('Tab')
        const russian = menu.getByRole('button', { name: 'Язык интерфейса: Русский' })
        const english = menu.getByRole('button', { name: 'Язык интерфейса: English' })
        await expect(russian).toBeFocused()
        await expect(russian).toHaveAttribute('aria-pressed', 'true')
        await russian.press('Tab')
        await expect(english).toBeFocused()
        await english.press('Tab')
        await expect(menu.getByRole('button', { name: 'Выйти из игры' })).toBeFocused()
        await expect(menu.getByRole('button', { name: 'Выйти из игры' })).toHaveCSS(
            'outline-style',
            'none'
        )
        const bounds = await menu.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
        expect(bounds!.width).toBe(Math.min(380, width - 32))
        await readyUiStory(page, false)
        await expect(menu).toHaveScreenshot(`game-menu-${width}.png`)
    })
}

test('production game menu fits in English at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 })
    await page.goto('/iframe.html?id=game-gamemenu--open&viewMode=story&mute=1')
    await page.getByRole('button', { name: 'Язык интерфейса: English' }).click({ timeout: 25_000 })
    const translated = page.getByRole('dialog', { name: 'Game menu' })
    await expect(
        translated.getByRole('button', { name: 'Interface language: English' })
    ).toHaveAttribute('aria-pressed', 'true')
    const npcVoice = translated.getByRole('button', { name: 'NPC voice', exact: true })
    await expect(npcVoice).toHaveText('NPC voice: off')
    await expect(npcVoice).toBeDisabled()
    await expect(translated).toHaveScreenshot('game-menu-en-320.png')
})
