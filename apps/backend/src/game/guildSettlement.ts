import {
    authoredPhrase,
    type QuestRewardRequest,
    type QuestRewardResult,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    guildRewardAssets,
    type GuildRewardEnvironment,
    guildRewardUnchanged,
} from './guildRewards'
import {
    type GuildJob,
    guildProgress,
    resetSubmitterMartyr,
    rewardEligible,
} from './guildRules'
import {
    checkWorkerTurnIn,
    type GuildNotice,
    refreshWorkerJob,
    type WorkerGuildGateway,
} from './guildWorkerRequests'
import { selectDelivery } from './questDelivery'
import { planQuestReward, type QuestGoldAwarder } from './questRewards'

export interface GuildSettlement {
    job: GuildJob
    key: string
    submitterId: string
    members: Set<string>
    characters: Map<string, GameCharacter>
    award: QuestGoldAwarder
    now: number
    rewards?: GuildRewardEnvironment | undefined
    workers?: WorkerGuildGateway | undefined
}

function rewardAvailable(input: GuildSettlement): boolean {
    const { job, characters, submitterId, rewards } = input
    if (job.reward === undefined) {
        return true
    }
    return (
        characters.has(submitterId) &&
        rewards !== undefined &&
        guildRewardUnchanged(job.reward) &&
        rewards.funding.reservations.valid(job.id)
    )
}

function payout(
    input: GuildSettlement,
    request: QuestRewardRequest
): QuestRewardResult {
    const { job, characters, rewards, workers, key, award } = input
    const promise = job.reward
    const submitter = characters.get(input.submitterId)
    const { requiredItemId, goal } = job.definition
    if (requiredItemId !== undefined) {
        if (submitter === undefined || promise !== undefined) {
            return { ok: false, shares: [] }
        }
        const items = selectDelivery(submitter, requiredItemId, goal)
        return items === undefined
            ? { ok: false, shares: [] }
            : award(request, { trophies: { from: submitter.inventory, items } })
    }
    const shares = planQuestReward(request, promise !== undefined)
    if (shares === undefined) {
        return { ok: false, shares: [] }
    }
    const outcome: { result: QuestRewardResult } = {
        result: { ok: false, shares: [] },
    }
    const settle = () => {
        outcome.result = award(
            request,
            promise !== undefined &&
                submitter !== undefined &&
                rewards !== undefined
                ? {
                      assets: guildRewardAssets(
                          promise,
                          job.id,
                          shares,
                          submitter,
                          rewards.walletFor
                      ),
                  }
                : undefined
        )
        return outcome.result.ok
    }
    const paid =
        job.definition.workRequest === undefined
            ? settle()
            : workers?.settle?.(job.definition.id, key, settle) === true
    return paid ? outcome.result : { ok: false, shares: [] }
}

export function settleGuildJob(input: GuildSettlement): GuildNotice | null {
    const { job, workers, key, now, characters, members, submitterId } = input
    if (
        !refreshWorkerJob(workers, job, key) ||
        guildProgress(job, characters.get(submitterId)) < job.definition.goal
    ) {
        return authoredPhrase('guild.notice.notReady')
    }
    const error = checkWorkerTurnIn(workers, job, key, now)
    if (error !== null) {
        return error
    }
    if (!rewardAvailable(input)) {
        return authoredPhrase('guild.quest.rewardMissing')
    }
    const result = payout(input, {
        receiptId: job.id,
        totalGold: job.definition.rewardGold,
        mode: job.rewardMode,
        submitterId,
        memberIds: [...members].filter((id) =>
            rewardEligible(id, members, characters.get(id))
        ),
    })
    if (!result.ok) {
        return authoredPhrase('guild.notice.paymentFailed')
    }
    job.rewardShares = result.shares
    resetSubmitterMartyr(characters, submitterId)
    job.progress = job.definition.goal
    job.completed = true
    if (job.definition.workRequest !== undefined) {
        job.definition = {
            ...job.definition,
            workRequest: { ...job.definition.workRequest, stage: 'completed' },
        }
    }
    return null
}
