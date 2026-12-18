import type {
    ExchangeSnapshot,
    ItemInstanceSnapshot,
    NpcQuestSocialSnapshot,
    SocialSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { usesHerbExchangePolicy } from './cityHerbExchange'
import type { ExchangeService } from './exchange'
import { knowsHerbalism } from './herbalism'
import { observeHerbItem } from './herbObservation'
import type { NpcQuestService } from './npcQuests'
import { npcDialogueMode, scriptedResident } from './npcRoster'
import type { QuestTurnInService } from './questTurnIn'
import type { RoomCommunication } from './roomCommunication'
import type { RoomNpcConversations } from './roomNpcConversations'
import type { WhisperService } from './whispers'

export function projectCharacterInteractions(
    actor: GameCharacter,
    model: boolean
) {
    const mode = npcDialogueMode(actor.id)
    return {
        aiDialogue: model,
        ...(actor.controllerKind === 'network_player'
            ? {}
            : { dialogueMode: mode }),
        whisper:
            actor.soul.canSpeak &&
            (actor.controllerKind === 'network_player' ||
                model ||
                scriptedResident(actor.id)),
        exchange:
            actor.soul.canSpeak &&
            (actor.controllerKind === 'network_player'
                ? actor.connected
                : usesHerbExchangePolicy(actor, model) ||
                  (model && mode !== 'passive')),
    }
}

export function createRoomSocialSnapshot(
    exchanges: ExchangeService,
    quests: NpcQuestService,
    turnIns: QuestTurnInService,
    communication: RoomCommunication,
    turns: RoomNpcConversations,
    whispers: WhisperService
) {
    return (actor: GameCharacter, now: number): SocialSnapshot => {
        const exchange = exchanges.snapshot(actor.id)
        const questView = quests.snapshot(actor.id, now)
        const questTurnIn = turnIns.snapshot(actor, now)
        const identified = knowsHerbalism(actor)
        const partnerId =
            questTurnIn?.issuerId ??
            questView.questOffer?.issuerId ??
            (exchange !== null &&
            ['active', 'invited'].includes(exchange.status)
                ? exchange.partnerId
                : undefined)
        const activity = communication.snapshot(actor, now)
        const npcActivity = turns.activity(actor, now)
        return {
            exchange: observeExchange(exchange, identified),
            privateMessages: whispers.heardMessages(actor.id, true),
            ...turns.departures.snapshot(actor, now),
            ...activity,
            speechActivity: [
                ...(activity.speechActivity ?? []).filter(
                    (activity) =>
                        !npcActivity.some(
                            (npc) => npc.actorId === activity.actorId
                        )
                ),
                ...npcActivity,
            ],
            whisper: whispers.snapshot(actor, now, partnerId, true),
            ...observeQuests({ ...questView, questTurnIn }, identified),
        }
    }
}

function observeExchange(
    exchange: ExchangeSnapshot | null,
    identified: boolean
): ExchangeSnapshot | null {
    if (exchange === null || identified) {
        return exchange
    }
    return {
        ...exchange,
        own: {
            ...exchange.own,
            items: exchange.own.items.map((item) =>
                observeHerbItem(item, false)
            ),
        },
        other: {
            ...exchange.other,
            items: exchange.other.items.map((item) =>
                observeHerbItem(item, false)
            ),
        },
    }
}

function observeQuests(
    view: NpcQuestSocialSnapshot,
    identified: boolean
): NpcQuestSocialSnapshot {
    if (identified) {
        return view
    }
    const result = { ...view }
    if (result.questOffer != null) {
        result.questOffer = observeQuestRewards(result.questOffer)
    }
    if (result.questTurnIn != null) {
        result.questTurnIn = observeQuestRewards(result.questTurnIn)
    }
    if (result.quests !== undefined) {
        result.quests = result.quests.map(observeQuestRewards)
    }
    if (result.issuerQuests !== undefined) {
        result.issuerQuests = result.issuerQuests.map(observeQuestRewards)
    }
    return result
}

function observeQuestRewards<T extends { rewardItems: ItemInstanceSnapshot[] }>(
    quest: T
): T {
    return {
        ...quest,
        rewardItems: quest.rewardItems.map((item) =>
            observeHerbItem(item, false)
        ),
    }
}
