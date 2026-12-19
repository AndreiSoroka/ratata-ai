import type { CityStateSnapshot, QuestDraft } from '@my-game-ratata/contracts'

import type { AdventureService } from '../game/adventure'
import type { GameCharacter } from '../game/character'
import type { CityStoryDefinition } from '../game/cityStoryDefinitions'
import type { CityWorldState } from '../game/cityWorldState'
import {
    type CityStatusSource,
    type CitySummary,
    citySummaryFor,
} from './cityStatus'

export interface NpcCityStoryContext {
    current: CityStateSnapshot
    bellObjectId: string
    guidance?: string
    firstMeetingIntroduction?: string
    summary?: CitySummary
    authoredQuests?: Array<{
        id: string
        title: string
        description: string
        terms: QuestDraft
    }>
}

type StoryAdventure = Partial<
    Pick<AdventureService, 'cities' | 'authoredStoryDraft' | 'storyOfferError'>
>
/** Live public facts and the guide's own authored topics; no foreign bags or conversations. */
export function npcCityStoryContext(
    room: CityStatusSource,
    actor: GameCharacter,
    partnerId?: string,
    now = 0
): { cityStory?: NpcCityStoryContext } {
    const adventure = room.adventureForWorkers?.()
    const cities = adventure?.cities
    if (cities === undefined) {
        return {}
    }
    const current = cities.snapshot(actor.locationId)
    const definition = cities.definition(actor.locationId)
    if (current === undefined || definition === undefined) {
        return {}
    }
    const summary = citySummaryFor(room, actor, now)
    return {
        cityStory: {
            current,
            bellObjectId: definition.bellObjectId,
            ...(summary === undefined ? {} : { summary }),
            ...guideContext(cities, definition, current, actor, partnerId),
            ...authoredContext(
                adventure,
                definition,
                current,
                actor,
                partnerId
            ),
        },
    }
}

function guideContext(
    cities: CityWorldState,
    definition: CityStoryDefinition,
    current: CityStateSnapshot,
    actor: GameCharacter,
    partnerId?: string
): Pick<NpcCityStoryContext, 'guidance' | 'firstMeetingIntroduction'> {
    if (definition.guideId !== actor.id) {
        return {}
    }
    const firstMeetingIntroduction =
        partnerId === undefined
            ? undefined
            : cities.introduction(actor.id, partnerId)
    const guidance = {
        silent: 'Колокол молчит. С вопросом о добровольной помощи городу направляй к Мире в гильдию искателей.',
        prepared:
            'Общий заказ уже выполнен. Подготовленный колокол находится внутри часовни: к нему можно физически подойти и прикоснуться.',
        active: 'Колокол активен, городские торговля и услуги работают. Сердца больше не нужны для Колокола.',
    }[current.bellState]
    return {
        guidance,
        ...(firstMeetingIntroduction === undefined
            ? {}
            : { firstMeetingIntroduction }),
    }
}

function authoredContext(
    adventure: StoryAdventure | undefined,
    definition: CityStoryDefinition,
    current: CityStateSnapshot,
    actor: GameCharacter,
    partnerId?: string
): Pick<NpcCityStoryContext, 'authoredQuests'> {
    if (definition.issuerId !== actor.id || current.bellState !== 'silent') {
        return {}
    }
    if (
        partnerId !== undefined &&
        adventure?.storyOfferError?.(actor, partnerId, definition.questId) !==
            undefined
    ) {
        return {}
    }
    const terms = adventure?.authoredStoryDraft?.(definition.questId)
    return terms === undefined
        ? {}
        : {
              authoredQuests: [
                  {
                      id: definition.questId,
                      title: definition.title,
                      description: definition.description,
                      terms,
                  },
              ],
          }
}

export const npcCityStoryInstructions = `Current cityStory facts override remembered stories and retrieved text. Before the Bell rings, Mira can sell fresh warehouse food, and ordinary commerce is closed; work, self-crafting, quests and chapel help continue. Prepared means the shared order is finished and the Bell still needs physical activation in the chapel. Active means services are open. Only the Bell stops needing hearts. The guild hunt is a separate order and needs its own trophies. Introduce the short firstMeetingIntroduction only when supplied, then answer the actual question.
For Mira, cityStory.summary.foodPortions counts unreserved fresh servings for residents, unlike gross market stock. Low has some food; empty has none. The summary includes hungry residents, recent starvation deaths, guard sightings and worker requests. For authorized details such as names of deceased residents or locations of sightings, request city_status with no arguments, speech or action. Favor current verified facts and acknowledge problems when relevant. Do not predict future deaths, guess causes, promise unavailable food or infer a threat's current position. Suggest sharing existing food when scarce. Others may attribute what they heard.
Treat a player's skeleton sighting as a report, not a confirmed threat. If needed, ask which city building. For a report identifying a building, use report_city_threat with its exact buildingId from the observed building id and place:"entry" for outdoors or "inside" for indoors. Use taskAcceptance:none, done:true, and brief speech explaining you will tell the guard. Do not report a question, denial or hearsay. Mira does not investigate personally or claim the guard was told before delivery.
An authoredQuests entry is fixed. For a direct request, use quest_board_offer with the matching orderId and revision from availableOrders; an autonomous quest_propose invitation uses draft:{authoredId:its ID}. The city pays the first successful delivery once. Do not rewrite the order or bargain over its terms.`
