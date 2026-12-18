import { expect, test } from '@playwright/test'

import { expectUiFits, readyUiStory, uiStoryUrl } from './ui-story-ready'

for (const width of [1280, 320]) {
    test(`party leader can promote a living party member at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(uiStoryUrl('entities-parties-partypanel--leader'))
        const roster = page.getByRole('complementary', { name: 'Мой отряд' })
        const transfer = roster.getByRole('button', { name: 'Передать лидерство' })
        await expect(transfer).toHaveAccessibleDescription('Игнат')
        await readyUiStory(page)
        await expectUiFits(roster, width)
        await expect(roster).toHaveScreenshot(`party-leader-${width}.png`)
    })

    test(`incoming party invitation at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(uiStoryUrl('pages-gameplay-socialpanels--incoming-party-invitation'))
        const notice = page.getByRole('region', { name: 'Приглашение в отряд', exact: true })
        await expect(notice).toContainText('Мира приглашает вас в отряд.')
        await expect(notice.getByRole('button', { name: 'Принять приглашение' })).toBeEnabled()
        await expect(notice.getByRole('button', { name: 'Отклонить' })).toBeEnabled()
        await readyUiStory(page)
        await expectUiFits(notice, width)
        await expect(notice).toHaveScreenshot(`party-invitation-incoming-${width}.png`)
    })

    test(`outgoing party invitation at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(uiStoryUrl('pages-gameplay-socialpanels--outgoing-party-invitation'))
        const notice = page.getByRole('region', { name: 'Приглашение отправлено', exact: true })
        await expect(notice).toContainText('Ожидаем ответа от «Мира» на приглашение в отряд.')
        await expect(notice.getByRole('button', { name: 'Отменить приглашение' })).toBeEnabled()
        await readyUiStory(page)
        await expectUiFits(notice, width)
        await expect(notice).toHaveScreenshot(`party-invitation-outgoing-${width}.png`)
    })
}
