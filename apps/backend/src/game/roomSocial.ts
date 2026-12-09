import {
    type AgentDecision,
    type ClientMessage,
    type GameEventPayload,
    npcQuestMessage,
    type NpcRequestStatus,
} from '@my-game-ratata/contracts'

import type { NpcAiCoordinator } from '../ai/coordinator'
import type { AdventureService } from './adventure'
import type { AgentDecisionResult } from './agentDecisions'
import type { GameCharacter } from './character'
import type { ExchangeService } from './exchange'
import { privateNoticeEvent } from './notices'
import { isNpcQuestClient, isNpcQuestDecision } from './npcQuestCommands'
import { NpcQuestService } from './npcQuests'
import type { NpcQuestDecisionContext } from './npcQuestTypes'
import { npcDialogueMode } from './npcRoster'
import type { PartyService } from './parties'
import { handleExchange } from './playerExchangeFeedback'
import type { GameRoom } from './room'
import { RoomCitySafety } from './roomCitySafety'
import { RoomCommunication } from './roomCommunication'
import { RoomMerchantVisits } from './roomMerchantVisits'
import { RoomNpcContacts } from './roomNpcContacts'
import { RoomQuestDialogues } from './roomQuestDialogues'
import { createRoomExchange, isExchange } from './roomSocialExchange'
import { handleSocialSpeech } from './roomSocialSpeech'
import {
    createRoomSocialSnapshot,
    projectCharacterInteractions,
} from './roomSocialViews'
import { RoomSociety } from './roomSociety'
import { createWhisperObserver } from './roomWhisperObserver'
import { WhisperService } from './whispers'
import { workerActivity } from './workerActivity'

export class RoomSocial {
    public readonly society: RoomSociety
    public readonly citySafety: RoomCitySafety
    public readonly whispers: WhisperService
    public readonly exchanges: ExchangeService
    public readonly exchangeAcceptanceProblem: ReturnType<
        typeof createRoomExchange
    >['acceptanceProblem']
    public readonly recordExchangeInquiry: ReturnType<
        typeof createRoomExchange
    >['recordInquiry']
    public readonly quests: NpcQuestService
    private readonly questDialogues: RoomQuestDialogues
    private readonly communication: RoomCommunication
    public readonly npcSpeech: RoomNpcContacts
    public readonly merchantVisits: RoomMerchantVisits
    private readonly exchange: ReturnType<typeof createRoomExchange>

    public constructor(
        private readonly room: GameRoom,
        private readonly adventure: AdventureService,
        parties: PartyService,
        private readonly ai: () => NpcAiCoordinator | undefined,
        private readonly actors: () => Iterable<GameCharacter>
    ) {
        this.society = new RoomSociety(room, actors)
        this.citySafety = new RoomCitySafety(room, adventure)
        this.communication = new RoomCommunication(room, ai)
        this.exchange = createRoomExchange(room, adventure, ai)
        this.exchanges = this.exchange.service
        this.exchangeAcceptanceProblem = this.exchange.acceptanceProblem
        this.recordExchangeInquiry = this.exchange.recordInquiry
        this.whispers = new WhisperService({
            getCharacter: (id) => room.getCharacter(id),
            navigationFor: (actor) => room.navigationFor(actor),
            heard: createWhisperObserver(
                (actor, event, targetId) =>
                    this.npcSpeech.receive(actor, event, targetId),
                () => this.questDialogues.turnIns,
                (actor, listener) =>
                    adventure.cities.observeSpeech(actor.id, listener.id),
                (...args) => this.merchantVisits.heard(...args)
            ),
            translate: (...args) =>
                room.speechTranslations.privateSpeech(...args),
        })
        this.merchantVisits = new RoomMerchantVisits(
            room,
            adventure,
            this.whispers
        )
        this.npcSpeech = new RoomNpcContacts(
            room,
            adventure,
            this.whispers,
            ai,
            this.exchange.recordSpeech
        )
        this.quests = new NpcQuestService({
            adventure,
            parties,
            workers: room.workerRequests,
            characters: actors,
            getCharacter: (id) => room.getCharacter(id),
            navigationFor: (actor) => room.navigationFor(actor),
            canIssue: (actor) =>
                this.ai()?.configured(actor.id) === true &&
                npcDialogueMode(actor.id) !== 'passive',
        })
        this.questDialogues = new RoomQuestDialogues({
            room,
            adventure,
            parties,
            quests: this.quests,
            exchanges: this.exchanges,
            whispers: this.whispers,
            actors,
        })
        this.snapshot = createRoomSocialSnapshot(
            this.exchanges,
            this.quests,
            this.questDialogues.turnIns,
            this.communication,
            this.npcSpeech.turns,
            this.whispers
        )
    }

    public handle(
        actor: GameCharacter,
        message: ClientMessage,
        now: number
    ): boolean {
        this.merchantVisits.observeCommand(actor.id, message.type)
        if (this.npcSpeech.handle(actor, message, now)) {
            return true
        }
        if (message.type === 'quest_turn_in_confirm') {
            this.questDialogues.confirm(
                actor,
                message.confirmationId,
                message.accept,
                now,
                message.rewardMode
            )
            return true
        }
        if (this.communication.handle(actor, message, now)) {
            return true
        }
        if (
            handleSocialSpeech(
                this.room,
                this.ai(),
                this.whispers,
                actor,
                message,
                now,
                (text) => this.notice(actor, text),
                (speech, targets) =>
                    this.merchantVisits.heardPublic(
                        actor,
                        speech.text,
                        now,
                        targets,
                        () =>
                            this.questDialogues.heardPublic(
                                actor,
                                speech,
                                targets
                            )
                    )
            )
        ) {
            return true
        }
        if (isExchange(message)) {
            const notice = handleExchange(this.exchanges, actor, message, now)
            if (notice !== undefined) {
                this.notice(actor, notice.text, notice.textMessage)
            }
            return true
        }
        return this.handleQuestCommand(actor, message, now)
    }

    private handleQuestCommand(
        actor: GameCharacter,
        message: ClientMessage,
        now: number
    ): boolean {
        if (!isNpcQuestClient(message)) {
            return false
        }
        const result = this.quests.handle(actor, message, now)
        this.room.publishEvents(result.events)
        if (!result.accepted) {
            this.notice(actor, result.error ?? 'Договор недоступен.')
        } else if (message.type === 'quest_inquire') {
            this.npcSpeech.inquire(actor, result.events, now)
        }
        return true
    }

    public isDecision(decision: AgentDecision): boolean {
        return isExchange(decision) || isNpcQuestDecision(decision)
    }

    public decide(
        actor: GameCharacter,
        decision: AgentDecision,
        now: number,
        context: NpcQuestDecisionContext = {}
    ): AgentDecisionResult {
        if (this.ai()?.canControl(actor.id, now) !== true) {
            return {
                accepted: false,
                error: 'Нет действующей аренды управления.',
                events: [],
            }
        }
        if (decision.type === 'quest_turn_in_request') {
            return this.questDialogues.turnIns.open(
                actor,
                decision.targetId,
                decision.instanceId,
                now,
                context
            )
        }
        if (isExchange(decision)) {
            return this.exchange.decide(actor, decision, now)
        }
        if (isNpcQuestDecision(decision)) {
            return this.quests.handleDecision(actor, decision, now, context)
        }
        return {
            accepted: false,
            error: 'Неизвестное общественное действие.',
            events: [],
        }
    }

    public workerActivity(id: string, now: number) {
        const actor = this.room.getCharacter(id)
        const { workerRequests } = this.room
        return actor === undefined
            ? undefined
            : workerActivity(actor, this.adventure, workerRequests, now)
    }

    public interactions(actor: GameCharacter) {
        return projectCharacterInteractions(
            actor,
            this.ai()?.configured(actor.id) === true
        )
    }

    public readonly snapshot: ReturnType<typeof createRoomSocialSnapshot>

    public conversation(issuerId: string, recipientId: string, now: number) {
        return this.questDialogues.conversation(issuerId, recipientId, now)
    }

    public questBoardEntries(actor: GameCharacter, now: number) {
        return this.questDialogues.turnIns.catalog.entries(actor, now)
    }

    public deliveredQuestQuestion(
        issuer: GameCharacter,
        recipientId: string,
        text: string,
        now: number
    ): void {
        this.questDialogues.deliveredQuestion(issuer, recipientId, text, now)
    }

    public update(now: number, actors: Iterable<GameCharacter>): void {
        this.citySafety.update(now, [...this.actors()])
        this.exchange.update(actors, now)
        this.merchantVisits.reconcile(now)
        this.quests.update(now)
        this.questDialogues.update(now)
    }

    public observe(events: GameEventPayload[]): void {
        for (const event of events) {
            if (event.kind === 'death' || event.kind === 'permadeath') {
                const id =
                    event.kind === 'death' ? event.targetId : event.actorId
                this.npcSpeech.turns.close(id)
                this.merchantVisits.cancelFor(id)
            }
        }
        this.quests.observe(events)
    }

    public reportNpcRequestStatus(
        requesterId: string,
        status: NpcRequestStatus
    ): void {
        this.communication.report(requesterId, status)
    }
    public stop(): void {
        this.society.stopVisit()
        this.merchantVisits.stop()
        this.exchanges.stop()
        this.quests.stop()
        this.questDialogues.stop()
    }

    private readonly notice = (
        actor: GameCharacter,
        text: string,
        textMessage = npcQuestMessage(text)
    ): void =>
        this.room.publishEvents([
            privateNoticeEvent(actor.id, text, textMessage),
        ])
}
