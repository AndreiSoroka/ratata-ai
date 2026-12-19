import {
    authoredMessage,
    type GuildQuestDefinition,
    type QuestBoardEntry,
    type QuestObjective,
} from '@my-game-ratata/contracts'

import { novogorodStory as cityStory } from './cityStoryDefinitions'

export const questBoardIssuerId = cityStory.issuerId

export interface BoardQuest {
    entry: QuestBoardEntry
    objectives: QuestObjective[]
    guild?: GuildQuestDefinition
}

export function guildObjectives(
    definition: GuildQuestDefinition,
    issuerId: string
): QuestObjective[] {
    const { requiredItemId, goal, workRequest } = definition
    if (requiredItemId !== undefined) {
        return [
            {
                kind: 'deliver',
                itemId: requiredItemId,
                quantity: goal,
                recipientId: issuerId,
            },
        ]
    }
    return workRequest === undefined || workRequest.proofAccepted
        ? []
        : [
              {
                  kind: 'deliver',
                  itemId: workRequest.requiredTrophyItemId,
                  quantity: 1,
                  recipientId: workRequest.clerkId,
              },
          ]
}

export function boardRequirements(
    objectives: QuestObjective[]
): Pick<QuestBoardEntry, 'requiredItems'> {
    const requiredItems = objectives
        .filter((o) => o.kind === 'deliver')
        .map(({ itemId, quantity }) => ({ itemId, quantity }))
    return requiredItems.length === 0 ? {} : { requiredItems }
}

export function guildQuest(definition: GuildQuestDefinition): BoardQuest {
    const objectives = guildObjectives(definition, questBoardIssuerId)
    const { titleMessage, descriptionMessage, workRequest } = definition
    return {
        entry: {
            ...boardRequirements(objectives),
            id: definition.id,
            revision: 1,
            source: workRequest === undefined ? 'guild' : 'worker',
            title: definition.title,
            description: definition.description,
            ...(titleMessage === undefined ? {} : { titleMessage }),
            ...(descriptionMessage === undefined ? {} : { descriptionMessage }),
            rewardGold: definition.rewardGold,
            status: 'available',
        },
        objectives,
        guild: definition,
    }
}

export function bellQuest(): BoardQuest {
    const objectives: QuestObjective[] = [
        {
            kind: 'deliver',
            itemId: cityStory.requiredItemId,
            quantity: cityStory.quantity,
            recipientId: questBoardIssuerId,
        },
    ]
    return {
        entry: {
            ...boardRequirements(objectives),
            id: cityStory.questId,
            revision: 1,
            source: 'story',
            title: cityStory.title,
            description: cityStory.description,
            titleMessage: authoredMessage('story.title'),
            descriptionMessage: authoredMessage('story.cityDescription'),
            rewardGold: cityStory.rewardGold,
            status: 'available',
        },
        objectives,
    }
}
