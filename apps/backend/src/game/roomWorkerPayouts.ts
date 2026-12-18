import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { findStandingApproach } from './characterSpacing'
import { isNpcIdle } from './idleNpcSpacing'
import { canContactGuild } from './roomWorkerRequests'
import { canPerformSkillAction } from './skillProgression'
import { canConverseWithNpc, speechAvailable } from './socialSpeech'
import { createSpeechEvent } from './speechReceipts'
import {
    readyWorkerPayouts,
    settleWorkerPayout,
    type WorkerPayoutContext,
} from './workerPayout'

const visitTimeoutMs = 90_000
const retryDelayMs = 2_000
const maxRetryDelayMs = 30_000
const routeDelayMs = 250
const payoutReach = 48

interface Visit {
    player: GameCharacter
    requestId: string
    clerkDeath: number
    playerDeath: number
    deadline: number
    tryAt: number
    retryDelay: number
    advanced: boolean
    path?: Vector2[]
}

/** The visit owns its path only. The worker service and guild own eligibility and payment. */
export class RoomWorkerPayouts {
    private readonly visits = new Map<GameCharacter, Visit>()
    private readonly retries = new Map<string, { at: number; delay: number }>()

    public constructor(private readonly context: WorkerPayoutContext) {}

    public controls(actor: GameCharacter): boolean {
        return this.visits.has(actor)
    }

    public advance(clerk: GameCharacter, now: number): boolean {
        let visit = this.visits.get(clerk)
        if (
            !this.context.room.workerRequests.hasReadyPayout(clerk.id) ||
            !this.available(clerk, visit, now)
        ) {
            this.finish(clerk)
            return false
        }
        const pending = readyWorkerPayouts(this.context, clerk, now)
        if (
            visit !== undefined &&
            !pending.some(
                (item) =>
                    item.player === visit?.player &&
                    item.requestId === visit.requestId
            )
        ) {
            this.finish(clerk)
            visit = undefined
        }
        if (visit === undefined) {
            const next = pending.find(
                ({ requestId }) => (this.retries.get(requestId)?.at ?? 0) <= now
            )
            if (next === undefined) {
                return false
            }
            visit = {
                ...next,
                clerkDeath: clerk.deathSequence,
                playerDeath: next.player.deathSequence,
                deadline: now + visitTimeoutMs,
                retryDelay:
                    this.retries.get(next.requestId)?.delay ?? retryDelayMs,
                tryAt: now,
                advanced: true,
            }
            this.retries.delete(next.requestId)
            this.visits.set(clerk, visit)
        }
        visit.advanced = true
        if (now >= visit.deadline) {
            this.defer(clerk, visit, now)
            return false
        }
        if (now >= visit.tryAt) {
            this.approach(clerk, visit, now)
        }
        return true
    }

    private available(
        clerk: GameCharacter,
        visit: Visit | undefined,
        now: number
    ): boolean {
        if (
            clerk.soul.controlSource !== 'script' ||
            !canPerformSkillAction(clerk, now) ||
            !speechAvailable(clerk) ||
            clerk.soul.companion?.leaderId != null
        ) {
            return false
        }
        if (visit === undefined) {
            return isNpcIdle(clerk, now)
        }
        return (
            clerk.deathSequence === visit.clerkDeath &&
            visit.player.deathSequence === visit.playerDeath &&
            clerk.locationId === visit.player.locationId &&
            (!clerk.hasPath() || clerk.path === visit.path)
        )
    }

    private approach(clerk: GameCharacter, visit: Visit, now: number): void {
        const { room } = this.context
        const { player, requestId } = visit
        visit.tryAt = now + routeDelayMs
        if (
            canContactGuild(player, clerk, room) &&
            canConverseWithNpc(
                clerk,
                player,
                room.navigationFor(clerk),
                now,
                payoutReach
            )
        ) {
            this.clearPath(clerk, visit)
            if (
                settleWorkerPayout(this.context, clerk, player, requestId, now)
            ) {
                this.finish(clerk)
                this.announce(clerk, player)
            } else {
                // A returning worker may still be catching up with a moving clerk.
                visit.tryAt = now + retryDelayMs
            }
            return
        }
        const step = findStandingApproach(
            clerk,
            player,
            room,
            payoutReach - 8,
            clerk.path === visit.path
        )
        if (step.kind === 'approaching') {
            clerk.setPath(step.path)
            if (clerk.path === step.path) {
                visit.path = step.path
            }
        } else if (step.kind !== 'followingPath') {
            this.defer(clerk, visit, now)
        }
    }

    private announce(clerk: GameCharacter, player: GameCharacter): void {
        const { room } = this.context
        const locale = room.localeFor(player.id)
        const text =
            locale === 'ru'
                ? 'Место работы проверено. Поручение выполнено, награда выплачена. Спасибо за помощь!'
                : 'The worksite has been checked. The job is complete and the reward has been paid. Thank you for your help!'
        room.publishEvents([
            {
                ...createSpeechEvent(clerk, text, {
                    targetId: player.id,
                    audienceIds: [player.id],
                }),
                language: locale,
                channel: 'say',
            },
        ])
    }

    private defer(clerk: GameCharacter, visit: Visit, now: number): void {
        this.retries.set(visit.requestId, {
            at: now + visit.retryDelay,
            delay: Math.min(maxRetryDelayMs, 2 * visit.retryDelay),
        })
        this.finish(clerk)
    }

    private clearPath(clerk: GameCharacter, visit: Visit): void {
        if (clerk.path === visit.path) {
            clerk.clearPath()
        }
        delete visit.path
    }

    private finish(clerk: GameCharacter): void {
        const visit = this.visits.get(clerk)
        if (visit !== undefined) {
            this.clearPath(clerk, visit)
            this.visits.delete(clerk)
        }
    }

    /** Called after all controller priorities ran, before world movement. */
    public reconcile(now: number): void {
        for (const [clerk, visit] of this.visits) {
            if (!visit.advanced) {
                this.finish(clerk)
            }
            visit.advanced = false
        }
        for (const [id, { at }] of this.retries) {
            if (now >= at + maxRetryDelayMs) {
                this.retries.delete(id)
            }
        }
    }

    public stop(): void {
        for (const clerk of this.visits.keys()) {
            this.finish(clerk)
        }
        this.retries.clear()
    }
}
