import {
    authoredMessage,
    authoredRussian,
    type GuildQuestSnapshot,
    guildQuestText,
    workerQuestMessages,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

export const bellQuestTerms = {
    id: 'hearts-for-the-border-bell',
    title: authoredRussian('story.title'),
    titleMessage: authoredMessage('story.title'),
    description: authoredRussian('story.cityDescription'),
    descriptionMessage: authoredMessage('story.cityDescription'),
    rewardGold: 40,
}

export function workRequestFixture(
    overrides: Partial<WorkRequestSnapshot> = {}
): WorkRequestSnapshot {
    return {
        id: 'work-request-1',
        cityId: 'map-2-2',
        clerkId: 'npc_friendly_girl_1',
        workerId: 'npc_farmer_1',
        workerName: 'Фермер Агафья',
        locationId: 'map-2-1',
        locationName: 'Северные предместья',
        enemyName: 'Скелет',
        requiredTrophyItemId: 'bone',
        proofAccepted: false,
        stage: 'waiting',
        reason: null,
        ...overrides,
    }
}

export function guildQuestFixture(overrides: Partial<GuildQuestSnapshot> = {}): GuildQuestSnapshot {
    const request = overrides.workRequest
    return {
        id: request?.id ?? 'slime_hunt',
        instanceId: 'guild-contract-1',
        ...(request
            ? {
                  title: 'Помощь работнику',
                  description: 'Принесите трофей распорядителю.',
                  ...workerQuestMessages(request, 'guild'),
                  goal: 1,
                  progress: 0,
              }
            : {
                  ...guildQuestText('slimeHunt'),
                  requiredItemId: 'slime_heart' as const,
                  goal: 3,
                  progress: 2,
              }),
        rewardGold: 30,
        rewardMode: 'party_equal',
        status: 'active',
        participants: [],
        ...overrides,
    }
}

export function slimeHuntTerms() {
    const issuerId = 'npc_friendly_girl_1'
    return {
        ...guildQuestText('slimeHunt'),
        issuerId,
        issuerName: 'Мира',
        objectives: [
            {
                kind: 'deliver' as const,
                itemId: 'slime_heart' as const,
                quantity: 3,
                recipientId: issuerId,
            },
        ],
        objectiveLabels: [],
        rewardGold: 30,
        rewardItems: [],
    }
}
