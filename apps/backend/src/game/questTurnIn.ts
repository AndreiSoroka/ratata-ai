import {
    DEFAULT_QUEST_REWARD_MODE,
    type QuestRewardMode,
    type QuestTurnInPromptSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { NpcQuestResult } from './npcQuests'
import { QuestBoardCatalog } from './questBoardCatalog'
import { questConversationJobs } from './questConversation'
import { QuestDialogue } from './questDialogue'
import { executeQuestTurnIn } from './questTurnInExecution'
import {
    currentQuestContact,
    type QuestContact,
    questContactAt,
    type QuestTurnInEnvironment,
    turnInPreviewAction,
    turnInReadiness,
} from './questTurnInRules'
import { parkCart } from './worldCart'

interface Pending extends QuestContact {
    requestedAt: number
    view: QuestTurnInPromptSnapshot
}

const result = (
    accepted: boolean,
    error: string | null = null
): NpcQuestResult => ({ accepted, error, events: [] })

export class QuestTurnInService {
    private readonly pending = new Map<string, Pending>()
    private readonly completed = new Map<string, string>()
    public readonly catalog: QuestBoardCatalog
    public readonly dialogue: QuestDialogue

    public constructor(private readonly environment: QuestTurnInEnvironment) {
        this.catalog = new QuestBoardCatalog(environment)
        this.dialogue = new QuestDialogue(
            environment,
            this.catalog,
            (...args) => this.store(...args)
        )
    }

    public snapshot(
        player: GameCharacter,
        now: number
    ): QuestTurnInPromptSnapshot | null {
        const pending = this.pending.get(player.id)
        if (pending === undefined) {
            return null
        }
        const issuer = currentQuestContact(
            this.environment,
            player,
            pending,
            now
        )
        const readiness =
            issuer === undefined
                ? undefined
                : this.readiness(player, issuer, pending.view, now)
        if (readiness === undefined) {
            this.pending.delete(player.id)
            return null
        }
        return { ...structuredClone(pending.view), ...readiness }
    }

    public confirm(
        player: GameCharacter,
        confirmationId: string,
        accept: boolean,
        now: number,
        rewardMode?: QuestRewardMode
    ): NpcQuestResult {
        const previous = this.completed.get(confirmationId)
        if (previous !== undefined) {
            return result(
                previous === player.id,
                previous === player.id ? null : 'Подтверждение вам недоступно.'
            )
        }
        const view = this.snapshot(player, now)
        if (view?.id !== confirmationId) {
            return result(
                false,
                'Окно сдачи устарело. Поговорите с заказчиком снова.'
            )
        }
        if (view.preAcceptance !== true && rewardMode !== undefined) {
            return result(false, 'Распределение награды уже закреплено.')
        }
        if (!accept) {
            this.pending.delete(player.id)
            return result(true)
        }
        if (view.canConfirm !== true) {
            const pending = this.pending.get(player.id)
            if (pending !== undefined) {
                pending.view.id =
                    this.environment.adventure.questFunding.newId(
                        'quest-confirm'
                    )
            }
            const error =
                this.environment.localeFor(player.id) === 'en'
                    ? 'The hand-in requirements changed. Review the quest again.'
                    : 'Условия сдачи изменились. Проверьте поручение ещё раз.'
            return result(false, error)
        }
        this.pending.delete(player.id)
        const outcome = this.submit(player, view, now, rewardMode)
        if (outcome.accepted) {
            parkCart(player)
            this.completed.set(confirmationId, player.id)
        }
        return outcome
    }

    private submit(
        player: GameCharacter,
        view: QuestTurnInPromptSnapshot,
        now: number,
        rewardMode?: QuestRewardMode
    ): NpcQuestResult {
        const issuer = this.environment.getCharacter(view.issuerId)
        if (issuer === undefined) {
            return result(false, 'Заказчик недоступен.')
        }
        return view.preAcceptance === true
            ? this.submitBoardOrder(
                  player,
                  issuer,
                  view,
                  rewardMode ?? DEFAULT_QUEST_REWARD_MODE,
                  now
              )
            : executeQuestTurnIn(this.environment, player, issuer, view, now)
    }

    public update(now: number): void {
        this.dialogue.update(now)
        for (const [playerId, pending] of this.pending) {
            const player = this.environment.getCharacter(playerId)
            if (
                player === undefined ||
                currentQuestContact(this.environment, player, pending, now) ===
                    undefined
            ) {
                this.pending.delete(playerId)
            }
        }
    }

    public stop(): void {
        this.pending.clear()
        this.dialogue.stop()
        this.completed.clear()
    }

    private boardOrder(
        player: GameCharacter,
        view: QuestTurnInPromptSnapshot,
        now: number
    ) {
        const { instanceId: id, revision } = view
        return this.catalog
            .available(player, now)
            .find(({ entry }) => entry.id === id && entry.revision === revision)
    }

    private submitBoardOrder(
        player: GameCharacter,
        issuer: GameCharacter,
        view: QuestTurnInPromptSnapshot,
        mode: QuestRewardMode,
        now: number
    ): NpcQuestResult {
        const board = this.boardOrder(player, view, now)
        return board === undefined
            ? result(false, 'Этот заказ уже недоступен.')
            : this.catalog.redeem(issuer, player, board, mode, now)
    }

    private readiness(
        player: GameCharacter,
        issuer: GameCharacter,
        view: QuestTurnInPromptSnapshot,
        now: number
    ) {
        if (view.preAcceptance === true) {
            const board = this.boardOrder(player, view, now)
            return board !== undefined &&
                this.catalog.directPreviewable(player, board, now)
                ? turnInReadiness(this.environment, player, view)
                : undefined
        }
        const job = questConversationJobs(
            this.environment,
            issuer,
            player,
            now
        ).find((entry) => entry.instanceId === view.instanceId)
        return job?.revision === view.revision &&
            turnInPreviewAction(this.environment, player, job) === view.action
            ? turnInReadiness(this.environment, player, view, job)
            : undefined
    }

    private store(
        player: GameCharacter,
        issuer: GameCharacter,
        view: QuestTurnInPromptSnapshot,
        now: number,
        requestedAt: number
    ): boolean {
        const current = this.snapshot(player, now)
        const pending = this.pending.get(player.id)
        if (
            pending !== undefined &&
            (pending.requestedAt > requestedAt ||
                (pending.requestedAt === requestedAt &&
                    pending.view.instanceId !== view.instanceId))
        ) {
            return false
        }
        if (
            current?.instanceId === view.instanceId &&
            current.issuerId === view.issuerId &&
            current.revision === view.revision
        ) {
            this.pending.set(player.id, {
                ...questContactAt(issuer, player, view.expiresAt),
                requestedAt,
                view: { ...view, id: current.id },
            })
            return true
        }
        const exchange = this.environment.exchanges.snapshot(player.id)
        if (
            exchange !== null &&
            ['invited', 'active'].includes(exchange.status)
        ) {
            const cancelled = this.environment.exchanges.handle(
                player,
                { type: 'exchange_cancel', exchangeId: exchange.id },
                now
            )
            if (!cancelled.accepted) {
                return false
            }
        }
        this.pending.set(player.id, {
            ...questContactAt(issuer, player, view.expiresAt),
            requestedAt,
            view,
        })
        return true
    }
}
