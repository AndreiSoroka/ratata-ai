import { HERBALIST_MERCHANT_ID } from '@my-game-ratata/contracts'

import { loadNpcAiConfig } from '../src/ai/config'
import type { NpcAiContext, NpcAiProvider, NpcAiReply } from '../src/ai/types'

// The browser fixture never requests admin codes via the Unix terminal socket.
if (process.platform === 'win32') {
    const { mock } = await import('bun:test')
    await mock.module('../src/worldAdminTerminal', () => ({
        openAdminTerminal: () => Promise.resolve(() => undefined),
    }))
}

const { startBackend } = await import('../src/startBackend')

const publishBoardDelivery = Bun.env['E2E_BOARD_DELIVERY'] === '1'
const boardDeliveryTitle = 'Хворост для городского склада'

const browserFixture: NpcAiProvider = {
    decide(context, _settings, signal) {
        signal.throwIfAborted()
        if (
            publishBoardDelivery &&
            context.actorId === 'npc_friendly_girl_1' &&
            context.events.some(
                (event) =>
                    event.kind === 'world' &&
                    (event.reason === 'city_review' ||
                        event.reason === 'city_changed')
            ) &&
            context.observation.city?.publishedOrders?.some(
                (order) => order.title === boardDeliveryTitle
            ) !== true
        ) {
            return Promise.resolve({
                decision: {
                    type: 'quest_board_publish',
                    draft: {
                        title: boardDeliveryTitle,
                        description: 'Принесите хворост в городской запас.',
                        objectives: [
                            {
                                kind: 'deliver',
                                itemId: 'brushwood',
                                quantity: 1,
                                recipientId: 'city:map-2-2',
                            },
                        ],
                        rewardGold: 5,
                        rewardItems: [],
                        funding: 'city',
                    },
                },
                memory: '',
                done: true,
                waitMs: 0,
                taskAcceptance: 'none',
                companionOrder: null,
                speech: null,
            })
        }
        const mira = miraFixture(context)
        if (mira !== undefined) {
            return Promise.resolve(mira)
        }
        const follows =
            context.commandCapabilities?.orders.follow?.allowed === true &&
            context.events.some(
                (event) =>
                    event.kind === 'message' &&
                    (event.text.startsWith('Пойдём вместе:') ||
                        event.text.startsWith('Come with me,') ||
                        (context.actorId === 'npc_veteran_1' &&
                            event.text ===
                                'я хочу отправится в подземелье, пойдем со мной'))
            )
        const english = context.speechLanguage === 'en'
        const offersHerbalism = isHerbalismQuestion(context)
        const hasMessage = context.events.some(
            (event) => event.kind === 'message'
        )
        const speech = follows
            ? english
                ? 'I would be happy to come with you.'
                : 'Согласен идти вместе.'
            : english
              ? 'I’m listening. How can I help?'
              : 'Я слушаю. Чем тебе помочь?'
        return Promise.resolve({
            decision: null,
            memory: '',
            done: true,
            waitMs: 0,
            taskAcceptance: follows ? 'accept' : 'none',
            companionOrder: follows ? 'follow' : null,
            ...(offersHerbalism ? { offerService: 'herbalism' as const } : {}),
            speech: offersHerbalism
                ? 'Могу объяснить травы.'
                : !publishBoardDelivery || hasMessage
                  ? speech
                  : null,
        })
    },
}

/** Only this test provider knows the browser scenarios' exact player lines. */
function miraFixture(context: NpcAiContext): NpcAiReply | undefined {
    const event = context.events.find((entry) => entry.kind === 'message')
    if (context.actorId !== 'npc_friendly_girl_1' || event === undefined) {
        return undefined
    }
    const { text, senderId: targetId } = event
    const reply: NpcAiReply = {
        decision: null,
        speech: null,
        taskAcceptance: 'none',
        memory: '',
        done: true,
        waitMs: 0,
    }
    if (text === 'Хочу продать лечебные травы') {
        return {
            ...reply,
            offerService: 'sell',
            speech: 'Покажи, что хочешь продать.',
        }
    }
    const progress = text === 'Какие у меня активные квесты?'
    if (
        event.channel === 'say' &&
        (progress ||
            text.startsWith('Хочу сдать «') ||
            text === 'Я сделал квест')
    ) {
        return {
            ...reply,
            informationRequest: {
                type: 'personal_quests',
                intent: progress ? 'progress' : 'turn_in',
            },
        }
    }
    return miraQuestReply(context, targetId, text, reply)
}

function miraQuestReply(
    context: NpcAiContext,
    targetId: string,
    text: string,
    reply: NpcAiReply
): NpcAiReply | undefined {
    const contracts = context.observation.contracts
    const orders = contracts?.availableOrders ?? []
    const active = contracts?.issuerQuests?.filter((quest) =>
        ['active', 'ready'].includes(quest.status)
    )
    if (text === 'Какие у меня активные квесты?') {
        if (active !== undefined) {
            return {
                ...reply,
                speech:
                    active[0]?.title ??
                    'Я проверила журнал. У тебя пока нет поручений.',
            }
        }
    }
    const order = orders.find((entry) =>
        text === 'Дай что-нибудь простое'
            ? entry.id === 'slime_hunt'
            : text === `Хочу взять «${entry.title}»`
    )
    if (order !== undefined) {
        return {
            ...reply,
            decision: {
                type: 'quest_board_offer',
                targetId,
                orderId: order.id,
                revision: order.revision,
            },
            speech: 'Посмотри условия поручения.',
        }
    }
    const direct = orders.find(
        (entry) => text === `Хочу сдать «${entry.title}»`
    )
    const instanceId =
        direct?.id ??
        ([
            'Я сделал квест',
            'Хочу сдать этот квест',
            'сделал квест, готов сдать',
        ].includes(text)
            ? active?.[0]?.instanceId
            : undefined)
    if (instanceId !== undefined) {
        return {
            ...reply,
            decision: { type: 'quest_turn_in_request', targetId, instanceId },
            speech: 'Давай сверим, всё ли готово.',
        }
    }
    return undefined
}

function isHerbalismQuestion(
    context: Parameters<NpcAiProvider['decide']>[0]
): boolean {
    return (
        context.actorId === HERBALIST_MERCHANT_ID &&
        context.commandCapabilities?.serviceOffers?.includes('herbalism') ===
            true &&
        context.events.some(
            (event) =>
                event.kind === 'message' &&
                event.text === 'Объясни, пожалуйста, как различать травы.'
        )
    )
}

await startBackend(
    async () => {
        const config = await loadNpcAiConfig({})
        return {
            config: {
                ...config,
                proactive: publishBoardDelivery,
                ...(publishBoardDelivery
                    ? { limits: { ...config.limits, reviewIntervalMs: 2_000 } }
                    : {}),
            },
            name: 'browser fixture',
            provider: browserFixture,
        }
    },
    Bun.env,
    Bun.env['E2E_BELL_DELIVERY'] === '1' ? 'debug' : 'standard'
)
