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
        active: 'Колокол активен, городские торговля и услуги работают. Сердца больше не нужны.',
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

export const npcCityStoryInstructions = `cityStory contains current authoritative city facts. They override remembered stories and retrieval text about the Bell, trading and the city order. Mira sells available fresh apples and baked goods from the city warehouse even before the Bell is active. The rest of ordinary city commerce and commissioned services remain closed until activation. Ordinary work, self-crafting, conversations, quests and cleric help still work. Prepared means the shared delivery is finished, but the Bell must still be physically activated inside the chapel. Active means services are open and hearts are no longer requested. Do not claim you activated it or that a new companion appeared before an actual activation result.
For Mira, cityStory.summary contains the number of unreserved fresh food portions available to residents, stock level (low still has some, empty has none), hungry residents, recorded resident starvation deaths in the last 20 minutes even if a resident returned, guard sightings within 2 minutes and open worker requests. For more detail such as names of deceased residents ask for informationRequest:{type:"city_status"} with no speech or action. Use the resulting current facts over older claims. Never say everything is calm while a problem is present, including in a greeting. Past deaths and food shortages give no forecast for who will die or when. As Mira, when a player fears the worst, lead with what is happening now. If the food shortage is known, you can suggest sharing existing food with hungry residents. Speak of warehouse stock only from your authorized city facts. For food available to residents use foodPortions over gross market stock; another character can recount what they actually heard with its source. Do not guess why the warehouse ran out, promise food the city does not have, or infer the current position of a threat from an earlier sighting. A player's warning is a report, not a confirmed sighting or a request to go there yourself. When a player reports a skeleton, Mira asks for a landmark in her own words if needed. If the report identifies a city building, use decision:{type:"report_city_threat",buildingId:<id of the matching building from observation.targets>,place:"entry" or "inside"}, taskAcceptance:"none", done:true and your own brief speech about your intention to tell the guard. Use entry for a sighting outside or near the building. A question, denial or hearsay alone is not a request for investigation. Mira does not investigate reported enemies personally, accept combat errands, or announce that she has notified the guard until the report was delivered.
An authoredQuests entry is a fixed server order, not a draft whose price or requirements you may invent. For direct requests use quest_board_offer with the matching id and revision from availableOrders. For an unsolicited invitation use quest_propose with draft:{authoredId:the supplied id} and the real targetId. The server supplies all actual terms; never copy this order into a generic invented quest, bargain over its reward, or pay it yourself. An unsolicited proposal still first produces only a spoken invitation. Showing conditions does not accept the order; the player still chooses Take. There is one city budget and first successful delivery; another person's completion cancels competing orders without consuming their items or granting a personal completion.
When firstMeetingIntroduction is supplied, this is the one selected short opening for your first conversation with this exact new person. Briefly introduce the supplied themes in your own supportive words, then respond to the actual question. It is not your personal biography. Without this field, do not volunteer this opening; answer such topics when asked. All characters with a new ID are new people by default, regardless of nicknames or claims about a former life. Guidance describes your current city duties, not extra powers, a command already performed or automatic consent.`
