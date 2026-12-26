import {
    type AdventureClientMessage,
    type AdventureResourceNode,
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

/** Only shared during the synchronous publication of one location. */
export interface AdventureBroadcast {
    resourceNodes: AdventureSnapshot['resourceNodes']
    herbs: Array<{ index: number; node: AdventureResourceNode }>
    farmPlots?: AdventureSnapshot['farmPlots']
    worldObjects?: NonNullable<AdventureSnapshot['worldObjects']>
}

/** Keep common trees and rocks in order. Only living herbs require a per-viewer check. */
export function prepareAdventureBroadcast(
    nodes: AdventureResourceNode[]
): AdventureBroadcast {
    const resourceNodes: AdventureResourceNode[] = []
    const herbs: AdventureBroadcast['herbs'] = []
    for (const node of nodes) {
        if (node.herbKind !== undefined) {
            if (node.remaining <= 0) {
                continue
            }
            herbs.push({ index: resourceNodes.length, node })
        }
        resourceNodes.push(node)
    }
    return { resourceNodes, herbs }
}

interface AdventureSnapshotContext {
    playerId: string
    canSubmitStory: boolean
    state: PlayerAdventure
    locationId: string
    actor: GameCharacter | undefined
    economy: CityEconomyService
    trading: AdventureTrading
    resources: AdventureResources
    broadcast: AdventureBroadcast | undefined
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
    const { playerId, state, locationId, actor, economy, cities, now } = context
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
    const { resourceNodes, worldObjects, farmPlots, crafting } = locationView(
        context,
        player,
        identified
    )
    const adventure = structuredClone({
        ...(cityState === undefined ? {} : { cityState }),
        craftOrders: economy.customerOrders.snapshot(playerId),
        ...(workshop === undefined ? {} : { workshop }),
        ...market,
        ...(actor === undefined ? {} : { repairs: repairSnapshot(actor) }),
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
    return { ...adventure, resourceNodes, worldObjects, farmPlots }
}

/** These collections are already detached. Clone only the remaining player state. */
function locationView(
    context: AdventureSnapshotContext,
    player: GameCharacter | undefined,
    identified: boolean
) {
    const { broadcast, resources, locationId, now } = context
    const { resourceNodes, ...crafting } = resourceView(
        broadcast ?? prepareAdventureBroadcast(resources.snapshot(locationId)),
        player,
        identified
    )
    const worldObjects = context.worldObjects.snapshot(locationId, {
        viewer: player,
        furnaceStatus: context.furnaceStatus,
        ovenStatus: context.ovenStatus,
        broadcast,
    })
    const farmPlots =
        broadcast?.farmPlots ?? resources.snapshotFarms(locationId, now)
    if (broadcast !== undefined) {
        broadcast.farmPlots = farmPlots
    }
    return { crafting, resourceNodes, worldObjects, farmPlots }
}

function resourceView(
    { resourceNodes, herbs }: AdventureBroadcast,
    player: GameCharacter | undefined,
    identified: boolean
): Pick<AdventureSnapshot, 'materials' | 'recipes' | 'resourceNodes'> {
    const materials = materialSnapshot(player)
    if (!identified) {
        materials.herbs = 0
        if (herbs.length > 0) {
            resourceNodes = resourceNodes.slice()
            for (const { index, node } of herbs) {
                resourceNodes[index] = observeHerbResource(node, identified)
            }
        }
    }
    return {
        materials,
        recipes: identified
            ? adventureRecipes
            : adventureRecipes.filter(({ id }) => id !== 'food'),
        resourceNodes,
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
