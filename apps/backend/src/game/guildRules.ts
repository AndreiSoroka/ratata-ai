import type {
    AuthoredPhrase,
    GuildQuestDefinition,
    GuildQuestId,
    QuestRewardMode,
    QuestRewardShare,
} from '@my-game-ratata/contracts'
import {
    CENTER_LOCATION_ID,
    guildQuestText,
    HOSTILE_TROPHY_ITEMS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import type { GuildRewardPromise } from './guildRewards'
import { resetMartyrStreak } from './martyr'
import { availableQuestDeliveryQuantity } from './questDelivery'

export function resetSubmitterMartyr(
    characters: ReadonlyMap<string, GameCharacter>,
    id: string
): void {
    const submitter = characters.get(id)
    if (submitter !== undefined) {
        resetMartyrStreak(submitter)
    }
}

export interface GuildJob {
    issuerId?: string
    issuerName?: string
    reward?: GuildRewardPromise
    closeDeathListener?: () => void
    cancelled?: boolean
    rewardNotice?: AuthoredPhrase
    acceptedBy: string
    completed: boolean
    definition: GuildQuestDefinition
    id: string
    rewardMode: QuestRewardMode
    rewardShares?: QuestRewardShare[]
    participants: Map<
        string,
        {
            nickname: string
            contribution: number
            eligible: boolean
            visited: Set<string>
        }
    >
    progress: number
    visited: Set<string>
}

export function addGuildParticipant(
    job: GuildJob | undefined,
    character: GameCharacter
): void {
    if (job === undefined || job.completed || job.cancelled === true) {
        return
    }
    const existing = job.participants.get(character.id)
    if (existing !== undefined) {
        existing.eligible = true
        return
    }
    job.participants.set(character.id, {
        nickname: character.nickname,
        contribution: 0,
        eligible: true,
        visited: new Set(),
    })
}

export function removeGuildParticipant(
    job: GuildJob | undefined,
    playerId: string
): void {
    if (job === undefined || job.completed || job.cancelled === true) {
        return
    }
    const participant = job.participants.get(playerId)
    if (participant !== undefined) {
        participant.eligible = false
    }
}

function trophyFor(archetype: 'slime' | 'skeleton') {
    const itemId = HOSTILE_TROPHY_ITEMS[archetype]
    if (itemId === undefined) {
        throw new Error(`Missing guild trophy for ${archetype}`)
    }
    return itemId
}

export const guildQuests: Array<GuildQuestDefinition & { id: GuildQuestId }> = [
    {
        id: 'slime_hunt',
        ...guildQuestText('slimeHunt'),
        requiredItemId: trophyFor('slime'),
        goal: 3,
        rewardGold: 30,
    },
    {
        id: 'skeleton_hunt',
        ...guildQuestText('skeletonHunt'),
        requiredItemId: trophyFor('skeleton'),
        goal: 2,
        rewardGold: 40,
    },
    {
        id: 'survey_frontier',
        ...guildQuestText('frontier'),
        goal: 3,
        rewardGold: 35,
    },
]

/** A delivery follows the current leader's free inventory until settlement. */
export function guildProgress(
    job: GuildJob,
    leader: GameCharacter | undefined
): number {
    const { requiredItemId, goal } = job.definition
    return requiredItemId === undefined ||
        job.completed ||
        job.cancelled === true
        ? job.progress
        : Math.min(goal, availableQuestDeliveryQuantity(leader, requiredItemId))
}

function canContribute(
    character: GameCharacter | undefined
): character is GameCharacter {
    return (
        character !== undefined &&
        character.connected &&
        character.alive &&
        !character.tags.has('offline') &&
        !character.tags.has('state.retired')
    )
}

export function rewardEligible(
    id: string,
    members: Set<string>,
    character: GameCharacter | undefined
): boolean {
    return (
        members.has(id) &&
        character !== undefined &&
        character.connected &&
        !character.tags.has('offline') &&
        !character.tags.has('state.retired')
    )
}

export function createGuildParticipants(
    members: Set<string>,
    characters: Map<string, GameCharacter>
): GuildJob['participants'] {
    const participants: GuildJob['participants'] = new Map()
    for (const id of members) {
        const character = characters.get(id)
        if (character !== undefined) {
            participants.set(id, {
                nickname: character.nickname,
                contribution: 0,
                eligible: true,
                visited: new Set(),
            })
        }
    }
    return participants
}

export function advanceExploration(
    job: GuildJob,
    members: Set<string>,
    characters: Map<string, GameCharacter>,
    scoutingLocationId?: (locationId: string) => string
): void {
    for (const [id, participant] of job.participants) {
        const character = characters.get(id)
        if (
            !participant.eligible ||
            !members.has(id) ||
            !canContribute(character)
        ) {
            continue
        }
        const locationId =
            scoutingLocationId?.(character.locationId) ?? character.locationId
        if (
            locationId === CENTER_LOCATION_ID ||
            participant.visited.has(locationId)
        ) {
            continue
        }
        participant.visited.add(locationId)
        participant.contribution += 1
        job.visited.add(locationId)
        job.progress = Math.min(job.definition.goal, job.visited.size)
    }
}
