import type { ClientMessage } from '@my-game-ratata/contracts'
import { type Page, test } from '@playwright/test'

import { approachGiftPartner, joinSocial, socialExpect } from './social-helpers'

const expect = socialExpect

// Routed joins carry private credentials.
test.use({ trace: 'off' })

for (const width of [1280, 390]) {
    test.describe(`party recovery at ${width}px`, () => {
        test.use({ viewport: { width, height: 844 } })

        test('keeps the crown for a brief outage and transfers it on expiry', async ({
            page: leader,
            context,
        }) => {
            test.setTimeout(120_000)
            const guest = await context.newPage()
            const wire = await interceptLeader(leader)
            const leaderName = `lead-return-${width}`
            const guestName = `ally-return-${width}`
            // Let the second player's page load before the leader starts its connection.
            const guestId = await joinSocial(guest, guestName)
            await leader.bringToFront()
            const leaderId = await joinSocial(leader, leaderName)
            for (const page of [leader, guest]) {
                await page.addStyleTag({ content: '.test-panel { display: none !important }' })
            }
            await approachGiftPartner(leader, guest, false)
            await leader.evaluate(
                (targetId) => window.__ratataTest!.send({ type: 'party_invite', targetId }),
                guestId
            )
            await guest.getByRole('button', { name: 'Принять приглашение', exact: true }).click()
            await expect(crown(guest, leaderName)).toBeVisible()
            const partyId = (await partyState(guest))?.partyId
            expect(partyId).toBeTruthy()
            const together = { partyId, leaderId, members: [leaderId, guestId].sort() }
            await expect.poll(() => partyState(leader)).toEqual(together)

            // Delay the next join until the teammate has observed a real disconnect.
            await leader.bringToFront()
            expect(wire.socketCount()).toBe(1)
            await wire.drop('delay')
            await expectOfflineLeader(guest, leaderName)
            await expect.poll(wire.joinPending).toBe(true)
            wire.restore()
            for (const page of [leader, guest]) {
                await expect.poll(() => partyState(page)).toEqual(together)
                await expect(crown(page, leaderName)).toBeVisible()
                await expect(page.getByLabel('Мой отряд')).not.toContainText('Не в сети')
            }

            // A second interruption stays offline past the server's ten-second deadline.
            await wire.drop('offline')
            await expectOfflineLeader(guest, leaderName)
            const promoted = { partyId, leaderId: guestId, members: [guestId] }
            await expect.poll(() => partyState(guest), { timeout: 16_000 }).toEqual(promoted)
            await expect(crown(guest, guestName)).toBeVisible()
            wire.restore()
            await leader.bringToFront()
            await leader.getByRole('button', { name: 'Переподключиться', exact: true }).click()
            await expect
                .poll(() => partyState(leader))
                .toEqual({
                    partyId: null,
                    leaderId: null,
                    members: [leaderId],
                })
            await expect(leader.getByLabel('Мой отряд')).toHaveCount(0)
            await expect.poll(() => partyState(guest)).toEqual(promoted)
            await expect(crown(guest, guestName)).toBeVisible()
        })
    })
}

function partyState(page: Page) {
    return page.evaluate(() => {
        const { mapReady, snapshot } = window.__ratataTest!.getState()
        const party = snapshot?.party
        if (!mapReady || !party) return
        return {
            partyId: party.partyId,
            leaderId: party.leaderId,
            members: party.members.map((member) => member.id).sort(),
        }
    })
}

function crown(page: Page, name: string) {
    return page
        .getByLabel('Мой отряд')
        .getByRole('button', { name })
        .getByRole('img', { name: 'Лидер' })
}

async function expectOfflineLeader(guest: Page, name: string) {
    await expect(guest.getByLabel('Мой отряд').getByRole('button', { name })).toContainText(
        'Не в сети'
    )
    await expect(crown(guest, name)).toBeVisible()
}

async function interceptLeader(page: Page) {
    let sockets = 0
    let outage: 'delay' | 'offline' | undefined
    let pending: (() => void) | undefined
    let disconnect: () => Promise<void>
    await page.routeWebSocket(/\/ws$/, (client) => {
        sockets++
        const server = client.connectToServer()
        disconnect = async () => {
            await Promise.all([client.close({ code: 4000 }), server.close({ code: 4000 })])
        }
        client.onMessage((raw) => {
            if (outage && (JSON.parse(raw.toString()) as ClientMessage).type === 'join') {
                if (outage === 'offline') void disconnect()
                else pending = () => server.send(raw)
                return
            }
            server.send(raw)
        })
    })
    return {
        drop(reason: 'delay' | 'offline') {
            outage = reason
            return disconnect()
        },
        socketCount: () => sockets,
        joinPending: () => Boolean(pending),
        restore() {
            outage = undefined
            pending?.()
            pending = undefined
        },
    }
}
