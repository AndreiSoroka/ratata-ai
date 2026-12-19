import {
    HOSTILE_TROPHY_ITEMS,
    type NpcQuestSnapshot,
} from '@my-game-ratata/contracts'

import type { BoardQuest } from './questBoardCatalog'

export interface QuestOverlap {
    quest: NpcQuestSnapshot
    kind: 'trophy'
}

export function offerOverlap(
    order: BoardQuest,
    active: NpcQuestSnapshot[]
): QuestOverlap | undefined {
    const trophies = Object.values(HOSTILE_TROPHY_ITEMS)
    const offered = order.objectives
        .filter((goal) => goal.kind === 'deliver')
        .map((goal) => goal.itemId)
        .filter((id) => trophies.includes(id))
    const quest = active.find(
        (job) =>
            (job.status === 'active' || job.status === 'ready') &&
            job.objectives.some(
                (goal) =>
                    goal.kind === 'deliver' && offered.includes(goal.itemId)
            )
    )
    return quest === undefined ? undefined : { quest, kind: 'trophy' }
}
