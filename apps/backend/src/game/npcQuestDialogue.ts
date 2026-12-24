import {
    authoredPhrase,
    type GameEventPayload,
    npcNameMessage,
    npcQuestMessage,
    workerEnemyMessage,
    type WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import type { NpcQuestService } from './npcQuests'
import { workerActivity } from './workerActivity'
import type { WorkerRequestService } from './workerRequests'

interface DialogueQuests {
    quests: NpcQuestService
    workers: WorkerRequestService
    find: (id: string) => GameCharacter | undefined
}
const sources = new WeakMap<AdventureService, DialogueQuests>()
const prefix = 'worker-contract:'

export function workerRequestsAtClerk(
    adventure: AdventureService,
    actor: GameCharacter,
    clerkId: string
): WorkRequestSnapshot[] {
    if (actor.controllerKind !== 'network_player') {
        return []
    }
    return (
        sources
            .get(adventure)
            ?.workers.list(actor.locationId)
            .filter((request) => request.clerkId === clerkId) ?? []
    )
}

export function configureNpcQuestDialogue(
    adventure: AdventureService,
    quests: NpcQuestService,
    workers: WorkerRequestService,
    find: DialogueQuests['find']
): void {
    sources.set(adventure, { quests, workers, find })
}

/** The clerk and guild board read the same incidents; dialogue never clones one. */
export function extendNpcQuestDialogue(
    adventure: AdventureService,
    actor: GameCharacter,
    state: PlayerAdventure,
    now: number,
    availableRequests?: WorkRequestSnapshot[]
): void {
    const source = sources.get(adventure)
    const dialogue = state.dialogue
    if (source === undefined || dialogue === null) {
        return
    }
    const requests =
        availableRequests ??
        workerRequestsAtClerk(adventure, actor, dialogue.npcId)
    const choices = requests.map((request) => {
        const reason =
            request.reason === null
                ? workerEnemyMessage(request)
                : npcQuestMessage(request.reason)
        const label = authoredPhrase(
            'dialogue.workerRequest',
            { reason: request.reason ?? request.enemyName },
            {
                worker: npcNameMessage(request.workerId, request.workerName),
                ...(reason === undefined ? {} : { reason }),
            }
        )
        return {
            id: `${prefix}${request.id}`,
            label: label.text,
            labelMessage: label.textMessage,
        }
    })
    dialogue.choices = [
        ...dialogue.choices.filter((choice) => !choice.id.startsWith(prefix)),
        ...choices,
    ]
    const npc = source.find(dialogue.npcId)
    const activity =
        npc === undefined
            ? undefined
            : workerActivity(npc, adventure, source.workers, now)
    if (activity !== undefined) {
        const textMessage = npcQuestMessage(activity.text)
        dialogue.workerActivity = {
            ...activity,
            ...(textMessage === undefined ? {} : { textMessage }),
        }
    }
}

export function chooseNpcQuestDialogue(
    adventure: AdventureService,
    actor: GameCharacter,
    state: PlayerAdventure,
    choiceId: string,
    now: number
): GameEventPayload[] | undefined {
    if (!choiceId.startsWith(prefix)) {
        return undefined
    }
    const source = sources.get(adventure)
    const issuer = source?.find(state.dialogue?.npcId ?? '')
    if (
        source === undefined ||
        issuer === undefined ||
        state.dialogue?.choices.some((choice) => choice.id === choiceId) !==
            true
    ) {
        return [
            {
                kind: 'notice',
                actorId: actor.id,
                audienceIds: [actor.id],
                ...authoredPhrase('quest.workerRequestUnavailable'),
            },
        ]
    }
    const result = source.quests.workerPropose(
        issuer,
        actor.id,
        choiceId.slice(prefix.length),
        now
    )
    if (result.accepted) {
        state.dialogue = null
    }
    return result.error === null
        ? result.events
        : [
              ...result.events,
              {
                  kind: 'notice',
                  actorId: actor.id,
                  audienceIds: [actor.id],
                  text: result.error,
              },
          ]
}
