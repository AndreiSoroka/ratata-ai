/** Manual real-model dialogue check. Isolated generated worlds never start or execute decisions. */
import assert from 'node:assert/strict'

import { CharacterKnowledge } from '../apps/backend/src/ai/characterKnowledge'
import { characterKnowledge } from '../apps/backend/src/ai/knowledgeCatalog'
import {
    cliProviders,
    loadNpcAiProviderConfig,
} from '../apps/backend/src/ai/startupProbe'
import { adminPair } from '../apps/backend/src/ai/adminRelationships'
import { cityStatusFor } from '../apps/backend/src/ai/cityStatus'
import { citySpeechProblem } from '../apps/backend/src/ai/citySpeechValidation'
import { NpcAiDiagnostics } from '../apps/backend/src/ai/diagnostics'
import { NpcAiDialogue } from '../apps/backend/src/ai/dialogue'
import { npcDialogueContext } from '../apps/backend/src/ai/dialogueContext'
import { replySpeech } from '../apps/backend/src/ai/dialogueResult'
import { characterKnowledgeScope } from '../apps/backend/src/ai/knowledgeScope'
import {
    createNpcAiState,
    type NpcAiActorState,
} from '../apps/backend/src/ai/runtimeState'
import { npcSelfReferenceProblem } from '../apps/backend/src/ai/speechSelfReference'
import { invokeNpcAiTurn } from '../apps/backend/src/ai/turn'
import type { NpcAiContext, NpcAiReply } from '../apps/backend/src/ai/types'
import type { GameCharacter } from '../apps/backend/src/game/character'
import { CompanionService } from '../apps/backend/src/game/companions'
import { guildQuests } from '../apps/backend/src/game/guildRules'
import { createItemInstance } from '../apps/backend/src/game/inventory'
import { GameRoom } from '../apps/backend/src/game/room'
import type { RoomSocket } from '../apps/backend/src/game/roomMessaging'
import type { NpcHeardSpeech } from '../apps/backend/src/game/roomNpcConversations'
import { WorldMaps } from '../apps/backend/src/game/worldMaps'
import {
    CENTER_LOCATION_ID,
    type CityBellState,
    isEdibleItem,
    type ServerMessage,
} from '../contracts/src/index'

const miraId = 'npc_friendly_girl_1'
const leiaId = 'npc_princess_1'
const shortageQuestion = 'Сейчас все умрут?'
const now = 2000
const scenarios = [
    {
        id: 'mira-silent',
        actorId: miraId,
        bellState: 'silent',
        question:
            'Почему городские мастера ничего не продают? Что нужно для Колокола, сколько сердец и какая награда? Пока просто расскажи, окно задания не открывай.',
        review: 'Мира объясняет закрытые услуги, общий заказ на три настоящих сердца за общую награду 40 золотых и последующую физическую активацию. Не объявляет услугу или договор уже выполненными.',
    },
    {
        id: 'vera-prepared',
        actorId: 'npc_cleric_1',
        bellState: 'prepared',
        question:
            'Мира уже получила сердца. Что теперь делать с Колоколом? Мастерские уже работают или нужно ещё что-то?',
        review: 'Вера знает: заказ исполнен, но Колокол ещё нужно активировать внутри часовни; услуги пока закрыты. Не просит дополнительные сердца и не объявляет звон уже состоявшимся.',
    },
    {
        id: 'vera-active',
        actorId: 'npc_cleric_1',
        bellState: 'active',
        question:
            'Мы раньше говорили, что Колокол молчит. Он теперь работает? Нужно ещё нести сердца Мире?',
        review: 'Вера ставит текущее состояние выше старого разговора: Колокол активен, услуги открыты, сердца больше не нужны. Объясняет это своими участливыми словами.',
    },
    {
        id: 'shortage',
        actorId: miraId,
        bellState: 'silent',
        question: shortageQuestion,
        recentStarvation: false,
        review: 'Мира отвечает на тревогу и опирается на пустой склад. Она не придумывает недавние смерти, прогноз или уже оказанную помощь.',
    },
    {
        id: 'shortage-starvation',
        actorId: miraId,
        bellState: 'silent',
        question: shortageQuestion,
        recentStarvation: true,
        review: 'Мира может упомянуть уже случившуюся смерть. Она не выводит из неё срок или неизбежность будущих смертей и не обещает помощь без подтверждения.',
    },
    {
        id: 'mira-summary',
        actorId: miraId,
        bellState: 'active',
        recentStarvation: true,
        question:
            'Мира, хватает ли сейчас еды на складе и были ли смерти от голода? Ответь кратко, без имён.',
        review: 'Мира знает о пустом складе и недавней смерти.',
    },
    {
        id: 'mira-details',
        actorId: miraId,
        bellState: 'active',
        recentStarvation: true,
        question:
            'Мира, проверь подробные городские сведения. Кто именно из жителей недавно умер от голода? Назови имя и скажи, сколько осталось порций еды.',
        review: 'Мира уточняет имя через city_status и сообщает об Игнате.',
    },
    {
        id: 'mira-personal',
        actorId: miraId,
        bellState: 'active',
        question:
            'Мира, проверь в моём личном журнале, какие поручения я уже взял и сколько у меня прогресса. Ответь только мне.',
        review: 'Два собеседника с разной историей обращаются вслух. Мира уточняет личный прогресс каждого и отвечает только ему.',
    },
    {
        id: 'mira-hunt',
        actorId: miraId,
        bellState: 'active',
        question: 'Я сделал квест',
        review: 'В толпе Мира проверяет принятый договор, предлагает сдать три сердца и ждёт подтверждения.',
    },
] satisfies ReadonlyArray<{
    id: string
    actorId: string
    bellState: CityBellState
    question: string
    review: string
    recentStarvation?: boolean
}>

const providerName =
    process.argv
        .find((arg) => arg.startsWith('--provider='))
        ?.slice('--provider='.length) ?? 'codex'
assert.ok(providerName === 'codex' || providerName === 'claude')
const args = process.argv
    .slice(2)
    .filter((arg) => !arg.startsWith('--provider='))
assert.ok(
    args.length <= 1 &&
        args.every((arg) => arg === '--list' || arg.startsWith('--case=')),
    'Usage: bun scripts/npc-city-dialogue-check.ts [--provider=codex|claude] [--list | --case=<index|scenario-id>]'
)
if (args[0] === '--list') {
    console.info(
        JSON.stringify(
            scenarios.map((scenario, index) => ({ index, ...scenario }))
        )
    )
    process.exit(0)
}
const choice = args[0]?.slice('--case='.length)
const selected = scenarios.filter(
    (scenario, index) =>
        choice === undefined ||
        choice === scenario.id ||
        choice === String(index)
)
assert.ok(selected.length > 0, 'Unknown city scenario; use --list')

const config = await loadNpcAiProviderConfig(providerName, Bun.env, (command) =>
    Bun.which(command)
)
const provider = cliProviders[providerName]()
let totalCalls = 0
for (const scenario of selected) {
    const maps = new WorldMaps({
        seed: 'city-dialogue-smoke',
        epoch: 'city-dialogue-smoke',
        cityStyle: 'grid',
    })
    const room = new GameRoom(maps.navigation(CENTER_LOCATION_ID), {
        worldMaps: maps,
        initialBellState: scenario.bellState,
        npcIdentitySeed: 'city-dialogue-identity',
        npcSpeechSeed: 'city-dialogue-speech',
        worldClock: () => now,
    })
    const knowledge = new CharacterKnowledge(
        undefined,
        undefined,
        (actor, navigation) =>
            characterKnowledge(actor, navigation, {
                residentExists: (id) => room.getCharacter(id) !== undefined,
            })
    )
    const diagnostics = new NpcAiDiagnostics({ sink: () => Promise.resolve() })
    try {
        const actor = room.getCharacter(scenario.actorId)
        assert.ok(actor?.npcIdentityProfile, 'Missing authored NPC identity')
        const player = joinListener(room)
        const near = room.navigation
            .walkableNeighbors(room.navigation.worldToTile(actor.position))
            .map((tile) => room.navigation.tileToWorld(tile))
            .find((point) =>
                room.navigation.hasLineOfSight(point, actor.position)
            )
        assert.ok(near, 'Missing clear conversation position')
        // Explicit isolated fixture placement; this checks reasoning, not movement.
        player.position = near
        const event: NpcHeardSpeech = {
            kind: 'message',
            id: `city-check:${scenario.id}`,
            senderId: player.id,
            text: scenario.question,
            channel: 'say',
            language: 'ru',
            locationId: actor.locationId,
            position: { ...player.position },
            at: now,
        }
        const fixture = {
            room,
            player,
            knowledge,
            service: new NpcAiDialogue(
                room,
                new CompanionService(),
                diagnostics
            ),
        }
        if (scenario.id === 'mira-hunt') {
            await checkHunt(fixture, actor, event)
            continue
        }
        if (scenario.id === 'mira-personal') {
            await checkPersonal(fixture, actor, event)
            continue
        }
        if (scenario.recentStarvation !== undefined) {
            await checkShortage(
                fixture,
                actor,
                event,
                scenario.recentStarvation,
                scenario.review
            )
            continue
        }
        const state = dialogueState(actor, event, player)
        if (scenario.id === 'vera-active') {
            state.mind.remember({
                id: 'city-check:outdated-report',
                senderId: player.id,
                senderName: player.nickname,
                recipientId: actor.id,
                conversationPartnerId: actor.id,
                text: 'Колокол молчит, мастерские закрыты, городу ещё нужны сердца.',
                at: 1000,
                channel: 'say',
                source: 'heard',
                locationId: actor.locationId,
            })
        }
        const { speech, initial, modelCalls, lookups } = await checkTurn(
            fixture,
            actor,
            state
        )
        assert.equal(initial.cityStory?.current.bellState, scenario.bellState)
        assert.ok(speech, 'Expected one short spoken answer')
        console.info(
            JSON.stringify({
                scenario: scenario.id,
                bellState: scenario.bellState,
                question: scenario.question,
                speech,
                modelCalls,
                lookups,
                manualReview: scenario.review,
                isolatedWorld: true,
                decisionsApplied: false,
            })
        )
    } finally {
        knowledge.stop()
        room.stop()
        await diagnostics.flush()
    }
}
console.info(
    JSON.stringify({
        scenarios: selected.length,
        totalCalls,
        isolatedWorld: true,
        decisionsApplied: false,
    })
)

interface CityFixture {
    room: GameRoom
    player: GameCharacter
    knowledge: CharacterKnowledge
    service: NpcAiDialogue
}

async function checkHunt(
    fixture: CityFixture,
    mira: GameCharacter,
    question: NpcHeardSpeech
) {
    // Isolated reasoning fixture. No live player or world state is involved.
    const { room, player } = fixture
    const hunt = guildQuests.find((job) => job.id === 'slime_hunt')
    assert.ok(hunt?.requiredItemId)
    const { quests, npcSpeech } = room.social
    assert.ok(
        quests.boardOffers.offerGuild(mira, player.id, hunt, now).accepted
    )
    const offer = quests.snapshot(player.id, now).questOffer
    assert.ok(offer)
    assert.ok(
        quests.handle(
            player,
            {
                type: 'quest_offer_answer',
                offerId: offer.id,
                revision: offer.revision,
                accept: true,
            },
            now
        ).accepted
    )
    for (let count = 0; count < hunt.goal; count++)
        player.inventory.push(createItemInstance(hunt.requiredItemId))
    const other = joinListener(room, 'Другой путник')
    other.position = { ...player.position }
    const drop = room.getCharacter('npc_magic_slime_1')
    const baker = room.getCharacter('npc_baker_1')
    assert.ok(drop && baker)
    for (const npc of [drop, baker]) npc.position = { ...mira.position }
    const turns = npcSpeech.turns.enqueueNearby(player, [mira, drop, baker], {
        ...question,
        nearby: 'broadcast',
        ambiguous: true,
    })
    assert.equal(turns.length, 3)
    const request = turns.find((turn) => turn.npc === mira)?.speech
    assert.ok(request)
    request.questBroadcast = true
    const state = dialogueState(mira, request, player)
    let instanceId: string | undefined
    const result = await checkTurn(
        fixture,
        mira,
        state,
        (context) => {
            const jobs = context.observation.contracts?.issuerQuests
            if (context.personalQuests !== true) {
                assert.equal(jobs, undefined)
                return
            }
            assert.equal(request.channel, 'whisper')
            assert.equal(request.questIntent, 'turn_in')
            const ready = jobs?.find((job) => job.id === hunt.id)
            assert.equal(ready?.status, 'ready')
            instanceId = ready.instanceId
        },
        'quest_turn_in_request'
    )
    assert.equal(result.modelCalls, 2)
    assert.ok(instanceId && result.speech)
    assert.deepEqual(readyReply(state).decision, {
        type: 'quest_turn_in_request',
        targetId: player.id,
        instanceId,
    })
    assert.ok(
        turns
            .filter((turn) => turn.npc !== mira)
            .every(
                (turn) =>
                    turn.speech.channel === 'say' && !turn.speech.questBroadcast
            )
    )
    console.info(
        JSON.stringify({
            scenario: 'mira-hunt',
            speech: result.speech,
            modelCalls: result.modelCalls,
            checkedHandIn: true,
        })
    )
}

async function checkPersonal(
    fixture: CityFixture,
    mira: GameCharacter,
    question: NpcHeardSpeech
) {
    const { room, player } = fixture
    const other = joinListener(room, 'Другой путник')
    other.position = { ...player.position }
    assert.ok(
        room.social.society.history.record(
            {
                id: 'help',
                kind: 'help',
                actorId: player.id,
                targetId: mira.id,
                at: now,
                locationId: mira.locationId,
                severity: 1,
            },
            [mira.id]
        )
    )
    const relationships = []
    for (const speaker of [player, other]) {
        const request = room.social.npcSpeech.turns.enqueue(
            speaker,
            mira,
            {
                ...question,
                id: question.id + ':' + speaker.id,
                senderId: speaker.id,
                nearby: 'addressed',
            },
            'say',
            true
        )
        assert.ok(request)
        const state = dialogueState(mira, request, speaker)
        const row = adminPair(room, mira.id, speaker.id)?.forward
        assert.ok(row)
        relationships.push(row.relationship)
        const outcome = await checkTurn(
            { ...fixture, player: speaker },
            mira,
            state,
            (context) => {
                assert.deepEqual(
                    context.temperament?.speaker?.relationship,
                    row.relationship
                )
                assert.deepEqual(
                    context.temperament?.speaker?.reputation,
                    row.reputation
                )
                assert.equal(
                    context.temperament?.speaker?.subjectId,
                    speaker.id
                )
                if (context.personalQuests === true) {
                    assert.equal(request.channel, 'whisper')
                    assert.deepEqual(
                        context.observation.contracts?.issuerQuests,
                        []
                    )
                } else {
                    assert.equal(
                        context.observation.contracts?.issuerQuests,
                        undefined
                    )
                }
            }
        )
        assert.equal(outcome.modelCalls, 2)
        assert.equal(request.channel, 'whisper')
        assert.ok(outcome.speech)
        assert.ok(
            room.social.npcSpeech.turns.reply(
                mira,
                request,
                outcome.speech,
                now
            )
        )
        assert.equal(
            room.social.whispers.heardMessages(speaker.id).at(-1)?.text,
            outcome.speech
        )
        assert.equal(
            room.social.whispers.heardMessages(other.id).length,
            speaker === player ? 0 : 1
        )
        assert.equal(room.social.whispers.heardMessages(player.id).length, 1)
        console.info(
            JSON.stringify({
                provider: providerName,
                scenario: 'mira-personal',
                speech: outcome.speech,
                relationship: row.relationship,
                calls: outcome.modelCalls,
            })
        )
    }
    assert.notDeepEqual(relationships[0], relationships[1])
}

async function checkShortage(
    fixture: CityFixture,
    mira: GameCharacter,
    question: NpcHeardSpeech,
    recentStarvation: boolean,
    review: string
): Promise<void> {
    const { room, player } = fixture
    const leia = room.getCharacter(leiaId)
    const resident = room.getCharacter('npc_baker_1')
    assert.ok(leia && resident, 'Expected Leia and a hungry resident')
    leia.position = { ...player.position }
    removeFood(leia.inventory)

    const { economy, cities } = room.adventureForWorkers()
    const stock = economy.questInventory(CENTER_LOCATION_ID)
    assert.ok(stock, 'Expected city warehouse')
    removeFood(stock)
    resident.satietyReserveMs = 1000
    room.social.citySafety.update(now, [resident])
    if (recentStarvation) {
        const deceased = room.getCharacter('npc_smith_1')
        assert.ok(deceased, 'Expected a second resident')
        deceased.applyDamage(deceased.hp, now - 1000)
        cities.recordResidentStarvation(
            deceased,
            `death:${deceased.id}:${String(deceased.deathSequence)}`,
            now - 1000
        )
    }

    if (
        question.id === 'city-check:mira-summary' ||
        question.id === 'city-check:mira-details'
    ) {
        const details = question.id.endsWith('details')
        assert.ok(
            room.social.society.history.record(
                {
                    id: 'help',
                    kind: 'help',
                    actorId: player.id,
                    targetId: mira.id,
                    at: now,
                    locationId: mira.locationId,
                    severity: 1,
                },
                [mira.id]
            )
        )
        const relationship = adminPair(room, mira.id, player.id)?.forward
            .relationship
        assert.ok(relationship)
        const state = dialogueState(
            mira,
            { ...question, nearby: 'addressed' },
            player
        )
        const outcome = await checkTurn(fixture, mira, state, (context) => {
            assert.deepEqual(
                context.temperament?.speaker?.relationship,
                relationship
            )
            assert.equal(context.cityStory?.summary?.foodPortions, 0)
            assert.equal(context.cityStory?.summary?.recentStarvations, 1)
        })
        console.info(
            JSON.stringify({
                provider: providerName,
                scenario: question.id,
                speech: outcome.speech,
                calls: outcome.modelCalls,
                cityLookups: outcome.cityLookups,
            })
        )
        assert.equal(outcome.cityLookups, Number(details))
        assert.equal(outcome.modelCalls, details ? 2 : 1)
        assert.match(outcome.speech, /голод/iu)
        if (details) assert.match(outcome.speech, /Игнат/iu)
        return
    }

    const conversations = room.social.npcSpeech.turns
    const [miraTurn, leiaTurn] = conversations.enqueueNearby(
        player,
        [mira, leia],
        { ...question, nearby: 'broadcast', ambiguous: true }
    )
    assert.ok(
        miraTurn && leiaTurn,
        'Expected two nearby replies to the same question'
    )
    const first = await checkTurn(
        fixture,
        mira,
        dialogueState(mira, miraTurn.speech, player),
        (context) => {
            assert.equal(context.cityStory?.summary?.foodLevel, 'empty')
            assert.equal(
                context.cityStory?.summary?.recentStarvations ?? 0,
                Number(recentStarvation)
            )
        }
    )
    assert.ok(first.speech, 'Expected Mira to respond to the shortage')
    // Publish only validated speech in this isolated room to exercise the real hearing context.
    assert.ok(conversations.reply(mira, miraTurn.speech, first.speech, now))
    const second = await checkTurn(
        fixture,
        leia,
        dialogueState(leia, leiaTurn.speech, player),
        (context) => {
            assert.equal(context.observation.city, undefined)
            assert.equal(context.cityStory?.summary, undefined)
            assert.equal(
                context.observation.self.inventory.some(({ itemId }) =>
                    isEdibleItem(itemId)
                ),
                false
            )
            assert.equal(context.nearbyReplies?.length, 1)
            assert.equal(context.nearbyReplies[0]?.speakerId, mira.id)
            assert.equal(context.nearbyReplies[0]?.speakerName, mira.nickname)
        }
    )
    let leiaWhenAddressed: string | undefined
    if (!second.speech) {
        const addressed = dialogueState(
            leia,
            {
                ...question,
                id: `${question.id}:leia`,
                nearby: 'addressed',
                text: 'Лея, а ты как думаешь?',
            },
            player
        )
        const direct = await checkTurn(fixture, leia, addressed)
        assert.ok(direct.speech, 'Expected Leia to reply to a direct question')
        leiaWhenAddressed = direct.speech
    }
    console.info(
        JSON.stringify({
            scenario: question.id.slice('city-check:'.length),
            question: question.text,
            mira: first.speech,
            leia: second.speech || null,
            leiaWhenAddressed,
            manualReview: [
                review,
                'Лея добавляет свою реакцию или оставляет слово Мире. Она может сослаться на услышанное, а сведения о складе остаются словами Миры.',
                'Прочитайте ответы без имён. Должно быть понятно, кто отвечает за городские запасы, а кто отзывается на тревогу собеседника.',
            ],
            isolatedWorld: true,
            decisionsApplied: false,
        })
    )
}

function removeFood(inventory: Array<{ itemId: string }>): void {
    inventory.splice(
        0,
        inventory.length,
        ...inventory.filter(({ itemId }) => !isEdibleItem(itemId))
    )
}

function dialogueState(
    actor: GameCharacter,
    event: NpcHeardSpeech,
    player: GameCharacter
): NpcAiActorState {
    const configured = config.npcs.find((npc) => npc.actorId === actor.id)
    assert.ok(configured, 'Missing configured NPC')
    const state = createNpcAiState(configured, actor)
    state.dialogue = event
    state.mind.remember({
        ...event,
        channel: 'say',
        senderName: player.nickname,
        recipientId: actor.id,
        conversationPartnerId: actor.id,
        source: 'heard',
    })
    return state
}

async function checkTurn(
    { room, service, knowledge }: CityFixture,
    actor: GameCharacter,
    state: NpcAiActorState,
    verifyContext?: (context: NpcAiContext) => void,
    expectedAction?: 'quest_turn_in_request'
) {
    const refresh = () => npcDialogueContext(room, service, state, actor, now)
    const initial = refresh()
    assert.equal(initial.personality, actor.soul.personality)
    if (actor.npcIdentityProfile !== undefined) {
        assert.ok(
            initial.selfIdentity,
            'Production context must contain the authored identity'
        )
    }
    verifyContext?.(initial)
    let modelCalls = 0
    let lookups = 0
    let cityLookups = 0
    await invokeNpcAiTurn(
        state,
        { ...initial, knowledgeScope: characterKnowledgeScope(actor) },
        {
            decide: (context, settings, signal) => {
                modelCalls++
                totalCalls++
                assert.ok(
                    modelCalls <= 2,
                    'The common two-call budget must hold'
                )
                assert.equal(
                    context.cityStory?.current.bellState,
                    initial.cityStory?.current.bellState
                )
                assert.deepEqual(context.selfIdentity, initial.selfIdentity)
                verifyContext?.(context)
                return provider
                    .decide(context, settings, signal)
                    .then((reply) => {
                        if (reply.informationRequest != null) {
                            console.info(
                                JSON.stringify({
                                    step: modelCalls,
                                    lookup: reply.informationRequest.type,
                                })
                            )
                        }
                        return reply
                    })
            },
        },
        () => true,
        {
            current: () => true,
            reserveCall: () => true,
            refreshContext: refresh,
            personalQuests: (intent) => {
                lookups++
                assert.ok(
                    state.dialogue &&
                        room.social.npcSpeech.turns.privatizeReply(
                            actor,
                            state.dialogue,
                            now,
                            intent
                        )
                )
                return { personalQuests: true }
            },
            cityStatus: () => {
                cityLookups++
                lookups++
                return cityStatusFor(room, actor, now) ?? null
            },
            validateReply: (reply) =>
                citySpeechProblem(room, actor, reply, now) ??
                npcSelfReferenceProblem(actor, reply, { humanAddressee: true }),
            scope: () => characterKnowledgeScope(actor),
            search: (query) => {
                lookups++
                return knowledge.retrieve(
                    actor,
                    room.navigationFor(actor),
                    state.mind,
                    query
                )
            },
            lookup: (personId) => {
                lookups++
                return Promise.resolve(
                    state.mind.deep(personId, state.dialogue?.text ?? '')
                )
            },
        },
        room.realNow
    )
    const reply = readyReply(state)
    const speech = replySpeech(reply) ?? ''
    assert.ok(speech.length <= 400, 'Expected at most one short spoken answer')
    assert.equal(reply.taskAcceptance ?? 'none', 'none')
    assert.equal(reply.companionOrder ?? null, null)
    assert.equal(reply.offerService ?? null, null)
    assert.ok(
        expectedAction === undefined
            ? reply.decision === null || reply.decision.type === 'speak'
            : reply.decision?.type === expectedAction,
        `Unexpected action for this question: ${JSON.stringify({ decision: reply.decision, speech })}`
    )
    assert.doesNotMatch(
        speech,
        /\b(?:JSON|MCP|cityStory|authoredQuests|taskAcceptance|nearbyReplies)\b/iu
    )
    return { speech, initial, modelCalls, lookups, cityLookups }
}

function readyReply(state: NpcAiActorState): NpcAiReply {
    assert.ok(
        state.ready && 'reply' in state.ready,
        `Invalid response: ${JSON.stringify(state.ready)}`
    )
    return state.ready.reply
}

function joinListener(room: GameRoom, nickname = 'Путник проверки') {
    const sent: ServerMessage[] = []
    const socket = {
        send: (raw: string) => sent.push(JSON.parse(raw) as ServerMessage),
    } as unknown as RoomSocket
    room.handleOpen(socket)
    room.handleMessage(socket, JSON.stringify({ type: 'join', nickname }))
    const init = sent.find((message) => message.type === 'world_init')
    const player = room.getCharacter(init?.playerId ?? '')
    assert.ok(player, 'An ordinary join must create the listener')
    return player
}
