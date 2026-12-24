import {
    type AdventureClientMessage,
    type AdventureSnapshot,
    authoredMessage,
    type FurnaceSnapshot,
    type OvenSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { adventureQuest, adventureShop } from './adventureContent'
import { adventureMarketView } from './adventureMarketView'
import { adventureRecipes, type AdventureResources } from './adventureResources'
import type { PlayerAdventure } from './adventureState'
import {
    type AdventureActionResult,
    type AdventureTrading,
    repairSnapshot,
} from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import type { CityWorldState } from './cityWorldState'
import { knowsHerbalism } from './herbalism'
import { observeHerbResource } from './herbObservation'
import { materialSnapshot } from './materialInventory'
import type { NavigationService } from './navigation'
import { trophyDialogue, trophyProgress } from './trophyQuest'
import type { WorldObjects } from './worldObjects'

interface AdventureSnapshotContext {
    playerId: string
    canSubmitStory: boolean
    state: PlayerAdventure
    locationId: string
    actor: GameCharacter | undefined
    economy: CityEconomyService
    trading: AdventureTrading
    resources: AdventureResources
    worldObjects: WorldObjects
    furnaceStatus: (id: string) => FurnaceSnapshot
    ovenStatus: (id: string, viewer: GameCharacter | undefined) => OvenSnapshot
    cities: CityWorldState
    now: number
    realNow: number
}

export function adventureSnapshot(
    context: AdventureSnapshotContext
): AdventureSnapshot {
    const {
        playerId,
        state,
        locationId,
        actor,
        economy,
        resources,
        cities,
        now,
    } = context
    const player = actor?.id === playerId ? actor : undefined
    const identified = player !== undefined && knowsHerbalism(player)
    const progress = trophyProgress(state, player, context.canSubmitStory)

    const workshop =
        state.dialogue === null
            ? undefined
            : economy.customerOrders.workshopSnapshot(
                  playerId,
                  state.dialogue.npcId,
                  now
              )
    const cityState = cities.snapshot(locationId)
    const market = adventureMarketView(
        context,
        trophyDialogue(state.dialogue, progress),
        player,
        identified
    )
    // resources.snapshot already detached the nodes, including their positions.
    const { resourceNodes, ...crafting } = resourceView(
        resources,
        player,
        locationId,
        identified
    )
    const adventure = structuredClone({
        ...(cityState === undefined ? {} : { cityState }),
        craftOrders: economy.customerOrders.snapshot(playerId),
        ...(workshop === undefined ? {} : { workshop }),
        ...market,
        ...(actor === undefined ? {} : { repairs: repairSnapshot(actor) }),
        worldObjects: worldObjectView(context, player),
        farmPlots: resources.snapshotFarms(locationId, now),
        gold: state.gold,
        ...(state.lastQuestRewardReceiptId === undefined
            ? {}
            : { lastQuestRewardReceiptId: state.lastQuestRewardReceiptId }),
        ...crafting,
        notice: state.notice,
        ...(state.noticeMessage === undefined
            ? {}
            : { noticeMessage: state.noticeMessage }),
        noticeId: state.noticeId,
        quest: storyQuestSnapshot(state, progress, cities),
        shop: adventureShop.map((offer) => ({
            ...offer,
            price:
                market.market?.rows.find((row) => row.itemId === offer.itemId)
                    ?.buyPrice ?? offer.price,
        })),
        trophies: progress.trophies,
        wardRestored: state.wardRestored,
    })
    return { ...adventure, resourceNodes }
}

function worldObjectView(
    {
        worldObjects,
        locationId,
        furnaceStatus,
        ovenStatus,
    }: AdventureSnapshotContext,
    player: GameCharacter | undefined
): NonNullable<AdventureSnapshot['worldObjects']> {
    return worldObjects.snapshot(
        locationId,
        ({ kind, id }) => {
            if (kind === 'furnace') {
                return { furnace: furnaceStatus(id) }
            }
            if (kind === 'oven') {
                return { oven: ovenStatus(id, player) }
            }
            return {}
        },
        player
    )
}

function resourceView(
    resources: AdventureResources,
    player: GameCharacter | undefined,
    locationId: string,
    identified: boolean
): Pick<AdventureSnapshot, 'materials' | 'recipes' | 'resourceNodes'> {
    const materials = materialSnapshot(player)
    if (!identified) {
        materials.herbs = 0
    }
    return {
        materials,
        recipes: identified
            ? adventureRecipes
            : adventureRecipes.filter(({ id }) => id !== 'food'),
        resourceNodes: resources
            .snapshot(locationId)
            .filter((node) => node.herbKind === undefined || node.remaining > 0)
            .map((node) => observeHerbResource(node, identified)),
    }
}

export function resolvedAdventureAction(
    service: AdventureService,
    state: PlayerAdventure,
    actor: GameCharacter,
    message: AdventureClientMessage,
    characters: GameCharacter[],
    navigation: NavigationService | undefined,
    now: number
): AdventureActionResult {
    if (message.type === 'interact') {
        return service.interactResult(
            actor,
            message.targetId,
            characters,
            navigation,
            now,
            message.service
        )
    }
    const fingerprint = () =>
        JSON.stringify({
            inventory: actor.inventory,
            equipment: actor.equipment,
            energy: actor.energy,
            gold: state.gold,
            dialogue: state.dialogue,
            resources: service.resourceSnapshot(actor.locationId),
            farms: service.farmSnapshot(actor.locationId, now),
            quest: state.questStatus,
            ward: state.wardRestored,
        })
    const before = fingerprint()
    const noticeId = state.noticeId
    const events = service.handle(actor, message, characters, navigation, now)
    const accepted =
        before !== fingerprint() ||
        events.some((event) => event.kind !== 'notice')
    const farmSowing =
        accepted && message.type === 'farm_action' && message.action === 'sow'
            ? service.pendingFarmSow(actor)
            : undefined
    return {
        accepted,
        error: accepted ? null : (state.notice ?? 'Действие не выполнено.'),
        ...(!accepted &&
        state.noticeId !== noticeId &&
        state.noticeMessage !== undefined
            ? { errorMessage: state.noticeMessage }
            : {}),
        events,
        ...(farmSowing === undefined ? {} : { farmSowing }),
    }
}

function storyQuestSnapshot(
    state: PlayerAdventure,
    progress: import('./adventureContent').AdventureProgress,
    cities: CityWorldState
): import('@my-game-ratata/contracts').AdventureQuestSnapshot {
    const definition = cities.byQuest(adventureQuest.id)
    return {
        ...adventureQuest,
        ...(definition === undefined
            ? {}
            : {
                  description: definition.description,
                  descriptionMessage: authoredMessage('story.cityDescription'),
                  accepted: state.questAccepted === true,
                  ...(state.questCancelledReason === undefined
                      ? {}
                      : {
                            notice: state.questCancelledReason,
                            ...(state.questCancelledReasonMessage === undefined
                                ? {}
                                : {
                                      noticeMessage:
                                          state.questCancelledReasonMessage,
                                  }),
                        }),
              }),
        ...(state.questRewardMode === null
            ? {}
            : { rewardMode: state.questRewardMode }),
        ...(state.questRewardShares === null
            ? {}
            : { rewardShares: state.questRewardShares }),
        kills: state.kills,
        status: progress.questStatus,
    }
}
