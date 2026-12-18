import {
    npcNameMessage,
    npcQuestMessage,
    type NpcQuestSnapshot,
    type QuestHistoryEntry,
    type QuestRewardMode,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { adventureNpcRoles } from './adventureContent'
import type { GameCharacter } from './character'
import type { ExchangeService } from './exchange'
import { configureNpcQuestDialogue } from './npcQuestDialogue'
import type { NpcQuestService } from './npcQuests'
import type { PartyService } from './parties'
import { questBoardIssuerId } from './questBoardCatalog'
import { conversationContracts, workerReadyAction } from './questConversation'
import { offerOverlap } from './questOfferOverlap'
import { QuestTurnInService } from './questTurnIn'
import { deliveryProgress } from './questTurnInRules'
import type { GameRoom } from './room'

interface DialogueEnvironment {
    room: GameRoom
    adventure: AdventureService
    parties: PartyService
    quests: NpcQuestService
    exchanges: ExchangeService
    actors: () => Iterable<GameCharacter>
}

export class RoomQuestDialogues {
    public readonly turnIns: QuestTurnInService
    private readonly seenCompletions = new Set<string>()
    public constructor(private readonly environment: DialogueEnvironment) {
        this.turnIns = new QuestTurnInService({
            ...environment,
            getCharacter: (id) => environment.room.getCharacter(id),
            characters: environment.actors,
            navigationFor: (actor) => environment.room.navigationFor(actor),
            localeFor: (id) => environment.room.localeFor(id),
        })
        configureNpcQuestDialogue(
            environment.adventure,
            environment.quests,
            environment.room.workerRequests,
            (id) => environment.room.getCharacter(id)
        )
    }

    public confirm(
        actor: GameCharacter,
        id: string,
        accept: boolean,
        now: number,
        rewardMode?: QuestRewardMode
    ): void {
        const result = this.turnIns.confirm(actor, id, accept, now, rewardMode)
        this.environment.room.publishEvents(result.events)
        if (!result.accepted) {
            this.environment.room.publishEvents([
                {
                    kind: 'notice',
                    actorId: actor.id,
                    audienceIds: [actor.id],
                    text: result.error ?? 'Сдача недоступна.',
                },
            ])
        }
    }

    public stop(): void {
        this.turnIns.stop()
        this.environment.parties.stop()
    }

    public conversation(issuerId: string, recipientId: string, now: number) {
        const offer = this.environment.quests.snapshot(
            recipientId,
            now
        ).questOffer
        const issuerQuests = this.contracts(issuerId, recipientId, now)
        const player = this.environment.room.getCharacter(recipientId)
        const activeWorkerRequests = this.environment.parties
            .boardActiveJobs(recipientId)
            .flatMap(({ workRequest }) =>
                workRequest?.clerkId === issuerId
                    ? [
                          {
                              ...workRequest,
                              proofTraded:
                                  this.environment.exchanges.recentlyTransferred(
                                      recipientId,
                                      issuerId,
                                      workRequest.requiredTrophyItemId,
                                      now
                                  ),
                          },
                      ]
                    : []
            )
        const clarification = this.turnIns.dialogue.clarification(
            issuerId,
            recipientId,
            now
        )
        return {
            ...(clarification === undefined ? {} : { clarification }),
            isPartyLeader:
                this.environment.parties.contractGroup(recipientId).leaderId ===
                recipientId,
            questOffer: offer?.issuerId === issuerId ? offer : null,
            issuerQuests,
            activeWorkerRequests,
            ...(issuerId !== questBoardIssuerId || player === undefined
                ? {}
                : this.boardContext(player, issuerQuests, now)),
            questHistory: this.environment.quests.journal.conversation(
                issuerId,
                recipientId
            ),
        }
    }

    private boardContext(
        player: GameCharacter,
        jobs: NpcQuestSnapshot[],
        now: number
    ) {
        const { catalog } = this.turnIns
        const orders = catalog.offerable(player, now)
        const availableOrders = orders.map((order) => ({
            ...order.entry,
            objectives: order.objectives,
            directHandIn: catalog.directPreviewable(player, order, now),
            ...(order.guild?.workRequest === undefined
                ? {}
                : { workRequest: order.guild.workRequest }),
        }))
        return {
            availableOrders,
            directDeliveryProgress: availableOrders
                .filter((order) => order.directHandIn)
                .map((order) => ({
                    orderId: order.id,
                    items: deliveryProgress(player, order.objectives),
                })),
            orderOverlaps: orders.flatMap((order) => {
                const overlap = offerOverlap(order, jobs)
                return overlap === undefined
                    ? []
                    : [
                          {
                              orderId: order.entry.id,
                              instanceId: overlap.quest.instanceId,
                              kind: overlap.kind,
                          },
                      ]
            }),
        }
    }

    public update(now: number): void {
        this.turnIns.update(now)
        for (const player of this.environment.actors()) {
            if (player.controllerKind !== 'network_player') {
                continue
            }
            for (const issuerId of this.knownIssuers(player.id)) {
                const issuer = this.environment.room.getCharacter(issuerId)
                if (issuer === undefined) {
                    continue
                }
                for (const job of this.contracts(issuer.id, player.id, now)) {
                    this.record(player, issuer, job, now)
                    this.reportCompletion(player, job)
                }
            }
        }
    }

    private contracts(
        issuerId: string,
        recipientId: string,
        now: number
    ): NpcQuestSnapshot[] {
        return conversationContracts(
            {
                ...this.environment,
                getCharacter: (id) => this.environment.room.getCharacter(id),
            },
            issuerId,
            recipientId,
            now
        )
    }

    private knownIssuers(playerId: string): Set<string> {
        const ids = new Set(this.environment.quests.journal.issuerIds(playerId))
        for (const job of this.environment.parties.questHistory('', playerId)) {
            const issuerId = job.issuerId ?? job.workRequest?.clerkId
            if (issuerId !== undefined) {
                ids.add(issuerId)
            }
        }
        for (const [id, role] of Object.entries(adventureNpcRoles)) {
            if (role.quest) {
                ids.add(id)
            }
        }
        return ids
    }

    private record(
        player: GameCharacter,
        issuer: GameCharacter,
        job: NpcQuestSnapshot,
        now: number
    ): void {
        const source: QuestHistoryEntry['source'] = job.instanceId.startsWith(
            'story:'
        )
            ? 'story'
            : this.environment.parties
                    .questHistory(issuer.id, player.id)
                    .some((entry) => entry.instanceId === job.instanceId)
              ? 'guild'
              : 'npc'
        const action = nextAction(job, issuer)
        const nextActionMessage =
            job.status === 'ready' && job.workerRequestId === undefined
                ? {
                      key: 'authored.npc.quest.returnToNamedGiver',
                      messageParams: {
                          issuer: npcNameMessage(issuer.id, issuer.nickname),
                      },
                  }
                : npcQuestMessage(action)
        this.environment.quests.journal.record({
            id: job.id,
            instanceId: job.instanceId,
            source,
            issuerId: issuer.id,
            recipientId: player.id,
            title: job.title,
            ...(job.titleMessage === undefined
                ? {}
                : { titleMessage: job.titleMessage }),
            status: job.status,
            at: now,
            rewardGold: job.rewardGold,
            revision: job.revision,
            ...(job.receiptId === undefined
                ? {}
                : { receiptId: job.receiptId }),
            contactId: issuer.id,
            contactName: issuer.nickname,
            locationId: issuer.locationId,
            nextAction: action,
            ...(nextActionMessage === undefined ? {} : { nextActionMessage }),
        })
    }

    private reportCompletion(
        player: GameCharacter,
        job: NpcQuestSnapshot
    ): void {
        const receipt = job.receiptId
        if (job.status !== 'completed' || receipt === undefined) {
            return
        }
        const key = `${receipt}:${player.id}`
        if (this.seenCompletions.has(key)) {
            return
        }
        this.seenCompletions.add(key)
        const text = 'Договор сдан, награда передана.'
        const textMessage = npcQuestMessage(text)
        this.environment.room.publishEvents([
            {
                kind: 'notice',
                actorId: player.id,
                audienceIds: [player.id],
                text,
                ...(textMessage === undefined ? {} : { textMessage }),
            },
        ])
    }
}

function nextAction(job: NpcQuestSnapshot, issuer: GameCharacter): string {
    if (job.status === 'completed') {
        return 'Договор сдан, награда передана.'
    }
    if (job.status === 'ready' && job.workerRequestId !== undefined) {
        return workerReadyAction
    }
    if (job.status === 'ready') {
        return `Вернуться к ${issuer.nickname} и попросить принять работу.`
    }
    return job.notice ?? 'Выполнить условия договора.'
}
