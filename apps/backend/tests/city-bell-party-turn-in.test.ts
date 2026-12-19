import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
    actor,
    placeForConversation,
    questId,
    required,
    setup,
    stopCityBellAiFixtures,
} from './cityBellAiFixture'
import { giveHearts } from './cityBellFixture'
import { bellHandIn, boardOffer } from './cityBellQuestFixture'
import { miraId } from './npcAiRuntimeFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'
import { receivedSnapshot } from './snapshotTestHelpers'

beforeEach(() => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(1000)
})
afterEach(async () => {
    await stopCityBellAiFixtures()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

async function partyAtMira() {
    const f = setup(miraId, 'city_coordinator')
    const mira = actor(f, miraId)
    const friend = joinScenarioRoom(f.room, 'Друг')
    const view = (speaker = f.player) => receivedSnapshot(speaker.sent)
    for (const speaker of [f.player, friend]) {
        placeForConversation(f, mira, speaker)
        giveHearts(speaker.actor)
    }
    f.player.send({ type: 'party_invite', targetId: friend.actor.id })
    await f.advance()
    friend.send({
        type: 'party_answer',
        invitationId: required(view(friend).party?.invitations[0]).id,
        accept: true,
    })
    await f.advance()
    const partyId = required(view().party?.partyId)
    const transfer = (from: typeof friend, to: typeof friend) =>
        from.send({
            type: 'party_transfer_leadership',
            partyId,
            targetId: to.actor.id,
        })
    return { f, mira, friend, view, transfer }
}

it.each([false, true])(
    'requires the current party leader to deliver city Bell hearts (already accepted: %s)',
    async (accepted) => {
        const { f, mira, friend, view, transfer } = await partyAtMira()
        if (accepted) {
            await boardOffer(f, 'Беру заказ для Колокола.')
            const offer = required(view().social?.questOffer)
            f.player.send({
                type: 'quest_offer_answer',
                offerId: offer.id,
                revision: offer.revision,
                accept: true,
                rewardMode: 'submitter',
            })
            await f.advance()
        }
        await bellHandIn(f, 'Сдаю сердца для Колокола.', 'whisper')
        const prompt = required(view().social?.questTurnIn)
        expect(prompt).toMatchObject({ source: 'story', canConfirm: true })
        expect(prompt.preAcceptance === true).toBe(!accepted)

        // Confirm in the same tick, before any snapshot can close the old window.
        transfer(f.player, friend)
        f.player.send({
            type: 'quest_turn_in_confirm',
            confirmationId: prompt.id,
            accept: true,
        })
        await f.advance()
        expect(view().party?.leaderId).toBe(friend.actor.id)
        expect(view().social?.questTurnIn).toBeNull()
        for (const speaker of [f.player, friend]) {
            expect(speaker.actor.inventory).toHaveLength(3)
            expect(view(speaker).adventure).toMatchObject({
                gold: 0,
                cityState: { bellState: 'silent' },
            })
        }

        const playerId = f.player.actor.id
        const social = f.room.social
        const orders = social.conversation(
            miraId,
            playerId,
            Date.now()
        ).availableOrders
        expect(
            orders?.some((job) => job.id === questId && job.directHandIn)
        ).toBe(false)
        const forged = social.questDialogue.decide(
            mira,
            {
                type: 'quest_turn_in_request',
                targetId: playerId,
                instanceId: prompt.instanceId,
            },
            Date.now(),
            {
                autonomous: false,
                freshDialogueTargetId: playerId,
                freshDialogueMessageId: 'stale-request',
                freshDialogueAt: Date.now(),
                introduction: 'Сверим условия.',
            }
        )
        expect(forged.accepted).toBe(false)
        expect(
            social.snapshot(f.player.actor, Date.now()).questTurnIn
        ).toBeNull()

        // The accepted story and its distribution mode stay with the original player.
        if (accepted) {
            transfer(friend, f.player)
            await f.advance()
        }
        const leader = accepted ? f.player : friend
        const member = accepted ? friend : f.player
        await bellHandIn(f, 'Принимай сердца для Колокола.', 'whisper', leader)
        const fresh = required(view(leader).social?.questTurnIn)
        expect(fresh.id).not.toBe(prompt.id)
        leader.send({
            type: 'quest_turn_in_confirm',
            confirmationId: fresh.id,
            accept: true,
            ...(accepted ? {} : { rewardMode: 'party_equal' as const }),
        })
        await f.advance()
        expect(view(leader).adventure).toMatchObject({
            gold: accepted ? 40 : 20,
            cityState: { bellState: 'prepared' },
            quest: {
                status: 'completed',
                rewardMode: accepted ? 'submitter' : 'party_equal',
            },
        })
        expect(view(member).adventure?.gold).toBe(accepted ? 0 : 20)
        expect(leader.actor.inventory).toHaveLength(0)
        expect(member.actor.inventory).toHaveLength(3)
    }
)
