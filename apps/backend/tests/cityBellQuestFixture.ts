import type { AgentDecision } from '@my-game-ratata/contracts'
import { expect } from 'vitest'

import { questId, required, type setup } from './cityBellAiFixture'
import { miraId, npcReply } from './npcAiRuntimeFixture'
import { receivedSnapshot } from './snapshotTestHelpers'

type Fixture = ReturnType<typeof setup>
type Speaker = Fixture['player']

/** Resolve only the provider. The socket, deadlines, actions and delivery all run in the room. */
export async function questTurn(
    f: Fixture,
    text: string,
    {
        personal = false,
        channel = 'chat',
        speaker = f.player,
    }: {
        personal?: boolean
        channel?: 'chat' | 'whisper'
        speaker?: Speaker
    } = {}
) {
    const index = f.provider.turns.length
    speaker.send({ type: channel, targetId: miraId, text })
    await f.advance()
    let turn = required(f.provider.turns[index])
    if (channel === 'chat') {
        expect(turn.context.observation.contracts?.issuerQuests).toBeUndefined()
        expect(
            turn.context.observation.contracts?.directDeliveryProgress
        ).toBeUndefined()
        expect(
            turn.context.observation.contracts?.clarification
        ).toBeUndefined()
        if (personal) {
            turn.resolve(
                npcReply(null, {
                    informationRequest: { type: 'personal_quests' },
                    taskAcceptance: 'none',
                })
            )
            await f.advance()
            turn = required(f.provider.turns[index + 1])
        }
    }
    const contracts = required(turn.context.observation.contracts)
    const respond = async (
        speech: string,
        decision: AgentDecision | null = null
    ) => {
        turn.resolve(npcReply(decision, { speech, taskAcceptance: 'none' }))
        await f.advance()
    }
    const select = async (orderId: string, speech: string) => {
        const order = required(
            contracts.availableOrders?.find((entry) => entry.id === orderId)
        )
        await respond(speech, {
            type: 'quest_board_offer',
            targetId: speaker.actor.id,
            orderId,
            revision: order.revision,
        })
    }
    return { contracts, respond, select, language: turn.context.speechLanguage }
}

export async function boardOffer(f: Fixture, text: string, id = questId) {
    const turn = await questTurn(f, text)
    await turn.select(
        id,
        turn.language === 'en' ? 'Here are the terms.' : 'Вот условия.'
    )
}

export async function bellHandIn(
    f: Fixture,
    text: string,
    channel: 'chat' | 'whisper' = 'chat',
    speaker = f.player
) {
    const turn = await questTurn(f, text, { personal: true, channel, speaker })
    const story = turn.contracts.issuerQuests?.find((job) => job.id === questId)
    const order = turn.contracts.availableOrders?.find(
        (job) => job.id === questId && job.directHandIn === true
    )
    const instanceId = required(story?.instanceId ?? order?.id)
    await turn.respond('Сверим условия поставки.', {
        type: 'quest_turn_in_request',
        targetId: speaker.actor.id,
        instanceId,
    })
}

export async function clarifyBell(f: Fixture) {
    const turn = await questTurn(f, 'Как там мой заказ?', { personal: true })
    const contract = required(
        turn.contracts.issuerQuests?.find((job) => job.id === questId)
    )
    await turn.respond('Разберёмся с сердцами?', {
        type: 'quest_clarify',
        targetId: f.player.actor.id,
        choices: [{ id: contract.instanceId, revision: contract.revision }],
    })
    expect(receivedSnapshot(f.player.sent).social?.questTurnIn).toBeNull()
}

export async function answerBell(f: Fixture, text: string) {
    const turn = await questTurn(f, text, { personal: true })
    const choice = required(turn.contracts.clarification?.choices[0])
    expect(choice.id).toBe('story:' + f.player.actor.id + ':' + questId)
    expect(receivedSnapshot(f.player.sent).social?.questTurnIn).toBeNull()
    await turn.respond('Тогда проверим поставку.', {
        type: 'quest_turn_in_request',
        targetId: f.player.actor.id,
        instanceId: choice.id,
    })
}

export async function discussOrders(
    f: Fixture,
    example: {
        details: readonly string[]
        locale: 'ru' | 'en'
        hunt: string
        description: string
        huntReward: string
    }
) {
    for (const prompt of example.details) {
        const turn = await questTurn(f, prompt)
        expect(turn.language).toBe(example.locale)
        const hunt = required(
            turn.contracts.availableOrders?.find(
                (order) => order.id === 'slime_hunt'
            )
        )
        expect(hunt).toMatchObject({ rewardGold: 30, directHandIn: false })
        const reply = [
            example.hunt,
            example.description,
            example.huntReward,
        ].join('. ')
        await turn.respond(reply)
        expect(f.speech().at(-1)?.text).toBe(reply)
    }
}
