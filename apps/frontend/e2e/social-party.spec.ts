import { type Locator, type Page, test } from '@playwright/test'

import { approachGiftPartner, joinSocial, socialExpect, socialMenu } from './social-helpers'

const expect = socialExpect
test.use({ trace: 'retain-on-failure' })

for (const viewport of [
    { width: 1280, height: 800, name: 'desktop' },
    { width: 390, height: 844, name: 'mobile' },
]) {
    test(`handles party invitations and transfers leadership (${viewport.name})`, async ({
        browser,
    }, info) => {
        test.setTimeout(viewport.name === 'desktop' ? 150_000 : 120_000)
        const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
        })
        try {
            const leader = await context.newPage()
            const guest = await context.newPage()
            const leaderName = `p-a-${viewport.name}-${String(info.repeatEachIndex)}`
            const guestName = `p-b-${viewport.name}-${String(info.repeatEachIndex)}`
            const leaderId = await joinSocial(leader, leaderName)
            const guestId = await joinSocial(guest, guestName)
            await Promise.all(
                [leader, guest].map((page) =>
                    page.addStyleTag({ content: '.test-panel { display: none !important }' })
                )
            )
            await approachGiftPartner(leader, guest, false)

            const outgoing = leader.getByRole('region', { name: 'Приглашение отправлено' })
            const incoming = guest.getByRole('region', { name: 'Приглашение в отряд' })
            const leaderToast = leader.locator('.game-notice')
            const guestToast = guest.locator('.game-notice')
            async function invite() {
                await socialMenu(leader, guestId, /^Пригласить в отряд:/)
                await Promise.all([
                    expect(outgoing.getByRole('status')).toHaveText(
                        `Ожидаем ответа от «${guestName}» на приглашение в отряд.`
                    ),
                    expect(incoming.getByRole('status')).toHaveText(
                        `${leaderName} приглашает вас в отряд.`
                    ),
                ])
                await Promise.all([
                    expect(leaderToast.filter({ hasText: /приглашение отправлено/i })).toHaveCount(
                        0
                    ),
                    expect(guestToast.filter({ hasText: /приглашает тебя в группу/i })).toHaveCount(
                        0
                    ),
                ])
            }

            async function expectClosed() {
                await Promise.all([
                    expect(outgoing).toHaveCount(0),
                    expect(incoming).toHaveCount(0),
                ])
            }

            await invite()
            await Promise.all([
                expect(leaderToast).toHaveCount(0),
                expect(guestToast).toHaveCount(0),
            ])
            await Promise.all([
                assertInvitationLayout(leader, outgoing),
                assertInvitationLayout(guest, incoming),
            ])
            await outgoing
                .getByRole('button', { name: 'Отменить приглашение', exact: true })
                .click()
            await expectClosed()
            await Promise.all([
                expect(leaderToast).toHaveCount(0),
                expect(guestToast).toHaveCount(0),
            ])

            await invite()
            await assertToastBelowInvitations(guest, guestToast)
            await incoming.getByRole('button', { name: 'Отклонить', exact: true }).click()
            await expectClosed()
            await Promise.all([
                expect(leaderToast).toHaveText(`${guestName} отклонил приглашение в группу.`),
                expect(guestToast).toHaveText('Ты отказался от приглашения.'),
            ])

            await invite()
            await incoming.getByRole('button', { name: 'Принять приглашение', exact: true }).click()
            await expectClosed()
            await Promise.all([
                expect(leaderToast).toHaveText(`${guestName} присоединился к группе.`),
                expect(guestToast).toHaveText('Ты вступил в группу по собственной воле.'),
            ])
            async function expectParty(page: Page, partnerName: string, expectedLeader = leaderId) {
                await expect
                    .poll(() =>
                        page.evaluate(() => {
                            const party = window.__ratataTest!.getState().snapshot?.party
                            return {
                                leaderId: party?.leaderId,
                                members: party?.members.map((member) => member.id).sort(),
                            }
                        })
                    )
                    .toEqual({ leaderId: expectedLeader, members: [leaderId, guestId].sort() })
                await expect(
                    page.getByLabel('Мой отряд').getByRole('button', { name: partnerName })
                ).toBeVisible()
            }
            await Promise.all([expectParty(leader, guestName), expectParty(guest, leaderName)])
            await transferLeadership(leader, guest, guestName)
            await Promise.all([
                expectParty(leader, guestName, guestId),
                expectParty(guest, leaderName, guestId),
            ])
        } finally {
            await context.close()
        }
    })
}

async function transferLeadership(leader: Page, guest: Page, guestName: string) {
    const name = 'Передать лидерство'
    const transfer = leader.getByRole('button', { name, exact: true })
    const guestTransfer = guest.getByRole('button', { name, exact: true })
    const dialog = leader.getByRole('dialog', { name, exact: true })
    await expect(guestTransfer).toHaveCount(0)
    await expect(transfer).toBeInViewport({ ratio: 1 })
    await transfer.click()
    await expect(dialog).toContainText(guestName)
    await leader.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(transfer).toBeVisible()
    await transfer.click()
    await dialog.getByRole('button', { name: 'Подтвердить', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(guestTransfer).toBeVisible()
    await expect(transfer).toHaveCount(0)
    for (const page of [leader, guest]) {
        const promoted = page.getByLabel('Мой отряд').getByRole('button', { name: guestName })
        await expect(promoted.getByRole('img', { name: 'Лидер' })).toBeVisible()
    }
}

async function assertToastBelowInvitations(page: Page, toast: Locator) {
    const noticeStack = page.locator('.social-notices')
    const viewport = page.viewportSize()!
    const compact = viewport.width <= 740
    if (compact) {
        const stack = (await noticeStack.boundingBox())!
        await page.setViewportSize({
            width: viewport.width,
            height: Math.ceil(stack.y + stack.height + 8),
        })
    }
    await page.evaluate(() => window.__ratataTest!.send({ type: 'craft', recipeId: 'stone_axe' }))
    await expect(toast).toHaveText('Не хватает материалов для ремесла. Камень × 2, Древесина × 1.')
    await expect(toast).toBeInViewport({ ratio: 1 })
    await expect
        .poll(async () => {
            const [stack, notice] = await Promise.all([
                noticeStack.boundingBox(),
                toast.boundingBox(),
            ])
            return stack && notice ? Math.abs(notice.y - stack.y - stack.height - 8) : Infinity
        })
        .toBeLessThanOrEqual(1)
    if (compact) {
        await expect
            .poll(() => noticeStack.evaluate((stack) => stack.scrollHeight > stack.clientHeight))
            .toBe(true)
        await page.setViewportSize(viewport)
    }
}

async function assertInvitationLayout(page: Page, card: Locator) {
    const width = page.viewportSize()!.width
    await expect(card).toBeInViewport({ ratio: 1 })
    const bounds = (await card.boundingBox())!
    expect(bounds.x + bounds.width / 2).toBeCloseTo(width / 2, 0)

    if (width > 740) {
        expect(bounds.y).toBeCloseTo(14, 0)
        return
    }

    const hud = page.locator('.game-player-status')
    await expect
        .poll(async () => {
            const [invitation, status] = await Promise.all([card.boundingBox(), hud.boundingBox()])
            return invitation!.y - status!.y - status!.height
        })
        .toBeGreaterThanOrEqual(0)
}
