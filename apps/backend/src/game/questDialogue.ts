import type {
    AgentDecision,
    NpcQuestDecision,
    QuestTurnInPromptSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    type NpcQuestDecisionContext,
    type NpcQuestResult,
    questResult,
} from './npcQuestTypes'
import { type QuestBoardCatalog, questBoardIssuerId } from './questBoardCatalog'
import { questConversationJobs } from './questConversation'
import {
    createTurnInPrompt,
    currentQuestContact,
    freshTurnInDialogue,
    type QuestContact,
    questContactAt,
    type QuestTurnInEnvironment,
    turnInContact,
    turnInPreviewAction,
} from './questTurnInRules'

export type QuestDialogueDecision = Extract<
    NpcQuestDecision,
    {
        type: 'quest_board_offer' | 'quest_turn_in_request' | 'quest_clarify'
    }
>
export type QuestClarify = Extract<
    QuestDialogueDecision,
    { type: 'quest_clarify' }
>
type Question = QuestContact & Pick<QuestClarify, 'targetId' | 'choices'>
type Prepared = string | (() => NpcQuestResult)

export function isQuestDialogueDecision(
    decision: AgentDecision | null
): decision is QuestDialogueDecision {
    return (
        decision?.type === 'quest_board_offer' ||
        decision?.type === 'quest_turn_in_request' ||
        decision?.type === 'quest_clarify'
    )
}

const questionKey = (playerId: string, issuerId: string) =>
    JSON.stringify([playerId, issuerId])

/** Resolve model-selected IDs from current server state both before and at execution. */
export class QuestDialogue {
    private readonly questions = new Map<string, Question>()

    public constructor(
        private readonly environment: QuestTurnInEnvironment,
        private readonly catalog: QuestBoardCatalog,
        private readonly store: (
            player: GameCharacter,
            issuer: GameCharacter,
            view: QuestTurnInPromptSnapshot,
            now: number,
            requestedAt: number
        ) => boolean
    ) {}

    public preview(
        issuer: GameCharacter,
        decision: QuestDialogueDecision,
        now: number,
        context: NpcQuestDecisionContext
    ): string | undefined {
        const action = this.prepare(issuer, decision, now, context)
        return typeof action === 'string' ? action : undefined
    }

    private prepare(
        issuer: GameCharacter,
        decision: QuestDialogueDecision,
        now: number,
        context: NpcQuestDecisionContext
    ): Prepared {
        const player = this.environment.getCharacter(decision.targetId)
        const requestedAt = context.freshDialogueAt
        if (
            player === undefined ||
            (context.introduction?.trim() ?? '') === '' ||
            requestedAt === undefined ||
            !freshTurnInDialogue(context, player.id, now) ||
            !turnInContact(this.environment, player, issuer, now)
        ) {
            return 'Нужна реплика в ответ на свежее обращение игрока рядом.'
        }
        switch (decision.type) {
            case 'quest_board_offer':
                return this.prepareOffer(issuer, player, decision, now)
            case 'quest_clarify':
                return this.currentChoices(
                    issuer,
                    player,
                    decision.choices,
                    now
                )
                    ? () => questResult(true)
                    : 'Эти поручения уже недоступны для обсуждения.'
            case 'quest_turn_in_request':
                return this.prepareTurnIn(
                    issuer,
                    player,
                    decision.instanceId,
                    now,
                    requestedAt
                )
        }
    }

    public decide(
        issuer: GameCharacter,
        decision: QuestDialogueDecision,
        now: number,
        context: NpcQuestDecisionContext
    ): NpcQuestResult {
        const action = this.prepare(issuer, decision, now, context)
        return typeof action === 'string'
            ? questResult(false, action)
            : action()
    }

    private prepareOffer(
        issuer: GameCharacter,
        player: GameCharacter,
        decision: Extract<QuestDialogueDecision, { type: 'quest_board_offer' }>,
        now: number
    ): Prepared {
        const order = this.catalog
            .offerable(player, now)
            .find(
                ({ entry }) =>
                    entry.id === decision.orderId &&
                    entry.revision === decision.revision
            )
        if (issuer.id !== questBoardIssuerId || order === undefined) {
            return 'Этот заказ изменился или уже недоступен.'
        }
        const { quests } = this.environment
        const current = quests.snapshot(player.id, now).questOffer
        const replacement = decision.replaceOffer
        if (replacement !== undefined) {
            if (
                current?.issuerId !== issuer.id ||
                current.id !== replacement.offerId ||
                current.revision !== replacement.revision
            ) {
                return 'Предложение изменилось или уже недоступно.'
            }
        } else if (
            current != null &&
            !quests.boardOffers.matches(player.id, issuer.id, order.entry.id)
        ) {
            return 'У игрока уже есть предложение. Для замены нужны его идентификатор и версия.'
        }
        return () => this.catalog.offer(issuer, player, order, now)
    }

    private prepareTurnIn(
        issuer: GameCharacter,
        player: GameCharacter,
        instanceId: string,
        now: number,
        requestedAt: number
    ): Prepared {
        const show = (view: QuestTurnInPromptSnapshot) =>
            this.store(player, issuer, view, now, requestedAt)
                ? questResult(true)
                : questResult(
                      false,
                      'Окно сдачи изменилось или уже недоступно.'
                  )
        const job = questConversationJobs(
            this.environment,
            issuer,
            player,
            now
        ).find((entry) => entry.instanceId === instanceId)
        if (job !== undefined) {
            const action = turnInPreviewAction(this.environment, player, job)
            return action === undefined
                ? 'Сейчас недоступны доклад и сдача этого поручения. Проверь этап и права лидера.'
                : () =>
                      show(
                          createTurnInPrompt(
                              this.environment,
                              issuer,
                              player.id,
                              job,
                              action,
                              now
                          )
                      )
        }
        const order =
            issuer.id === questBoardIssuerId
                ? this.catalog
                      .available(player, now)
                      .find(({ entry }) => entry.id === instanceId)
                : undefined
        return order !== undefined &&
            this.catalog.directPreviewable(player, order, now)
            ? () => show(this.catalog.directPrompt(issuer, order, now))
            : 'Этот заказ недоступен для прямой сдачи.'
    }

    /** A clarification becomes context only when the question actually reached this player. */
    public delivered(
        issuer: GameCharacter,
        playerId: string,
        decision: QuestClarify | undefined,
        now: number
    ): void {
        const key = questionKey(playerId, issuer.id)
        this.questions.delete(key)
        const player = this.environment.getCharacter(playerId)
        if (
            decision?.targetId === playerId &&
            player !== undefined &&
            turnInContact(this.environment, player, issuer, now) &&
            this.currentChoices(issuer, player, decision.choices, now)
        ) {
            this.questions.set(key, {
                ...questContactAt(issuer, player, now + 30_000),
                targetId: playerId,
                choices: structuredClone(decision.choices),
            })
        }
    }

    public clarification(issuerId: string, playerId: string, now: number) {
        const key = questionKey(playerId, issuerId)
        const question = this.questions.get(key)
        if (question === undefined) {
            return undefined
        }
        const player = this.environment.getCharacter(playerId)
        const issuer =
            player === undefined
                ? undefined
                : currentQuestContact(this.environment, player, question, now)
        if (
            issuer === undefined ||
            player === undefined ||
            !this.currentChoices(issuer, player, question.choices, now)
        ) {
            this.questions.delete(key)
            return undefined
        }
        return {
            choices: structuredClone(question.choices),
            expiresAt: question.expiresAt,
        }
    }

    private currentChoices(
        issuer: GameCharacter,
        player: GameCharacter,
        choices: QuestClarify['choices'],
        now: number
    ): boolean {
        const jobs = questConversationJobs(
            this.environment,
            issuer,
            player,
            now
        )
        const orders =
            issuer.id === questBoardIssuerId
                ? this.catalog.offerable(player, now)
                : []
        return choices.every(
            ({ id, revision }) =>
                jobs.some(
                    (job) => job.instanceId === id && job.revision === revision
                ) ||
                orders.some(
                    ({ entry }) =>
                        entry.id === id && entry.revision === revision
                )
        )
    }

    public update(now: number): void {
        for (const [key, question] of this.questions) {
            const player = this.environment.getCharacter(question.targetId)
            if (
                player === undefined ||
                currentQuestContact(this.environment, player, question, now) ===
                    undefined
            ) {
                this.questions.delete(key)
            }
        }
    }

    public stop(): void {
        this.questions.clear()
    }
}
