import {
    type AdventureClientMessage,
    type AdventureDialogue,
    type AdventureSnapshot,
    authoredMessage,
    type FurnaceSnapshot,
    HERBALIST_MERCHANT_ID,
    type MarketSnapshot,
    type OvenSnapshot,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import {
    adventureQuest,
    adventureShop,
    npcMarketItemAllowed,
} from './adventureContent'
import { adventureRecipes, type AdventureResources } from './adventureResources'
import type { PlayerAdventure } from './adventureState'
import {
    type AdventureActionResult,
    type AdventureTrading,
    repairSnapshot,
} from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityEconomyService } from './cityEconomy'
import { marketSellableQuantity } from './cityFoodStock'
import type { CityWorldState } from './cityWorldState'
import { knowsHerbalism } from './herbalism'
import { observeHerbResource } from './herbObservation'
import { countInventoryItem } from './inventory'
import { materialSnapshot } from './materialInventory'
import type { NavigationService } from './navigation'
import { trophyDialogue, trophyProgress } from './trophyQuest'
import type { WorldObjects } from './worldObjects'

interface AdventureSnapshotContext {
    playerId: string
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
        trading,
        resources,
        cities,
        now,
    } = context
    const player = actor?.id === playerId ? actor : undefined
    const identified = player !== undefined && knowsHerbalism(player)
    const progress = trophyProgress(state, player)

    const workshop =
        state.dialogue === null
            ? undefined
            : economy.customerOrders.workshopSnapshot(
                  playerId,
                  state.dialogue.npcId,
                  now
              )
    const cityState = cities.snapshot(locationId)
    const market = trading.snapshot(locationId, state.dialogue?.npcId, now)
    return structuredClone({
        ...(cityState === undefined ? {} : { cityState }),
        craftOrders: economy.customerOrders.snapshot(playerId),
        ...(workshop === undefined ? {} : { workshop }),
        ...marketView(
            market,
            state.dialogue,
            player,
            identified,
            context.realNow
        ),
        ...(actor === undefined ? {} : { repairs: repairSnapshot(actor) }),
        dialogue: trophyDialogue(state.dialogue, progress),
        worldObjects: worldObjectView(context, player),
        farmPlots: resources.snapshotFarms(locationId, now),
        gold: state.gold,
        ...(state.lastQuestRewardReceiptId === undefined
            ? {}
            : { lastQuestRewardReceiptId: state.lastQuestRewardReceiptId }),
        ...resourceView(resources, player, locationId, identified),
        notice: state.notice,
        ...(state.noticeMessage === undefined
            ? {}
            : { noticeMessage: state.noticeMessage }),
        noticeId: state.noticeId,
        quest: storyQuestSnapshot(state, progress, cities),
        shop: adventureShop.map((offer) => ({
            ...offer,
            price:
                market?.rows.find((row) => row.itemId === offer.itemId)
                    ?.buyPrice ?? offer.price,
        })),
        trophies: progress.trophies,
        wardRestored: state.wardRestored,
    })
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
    return worldObjects.snapshot(locationId, ({ kind, id }) => {
        if (kind === 'furnace') {
            return { furnace: furnaceStatus(id) }
        }
        if (kind === 'oven') {
            return { oven: ovenStatus(id, player) }
        }
        return {}
    })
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

function marketView(
    snapshot: MarketSnapshot | undefined,
    dialogue: AdventureDialogue | null,
    player: GameCharacter | undefined,
    identified: boolean,
    realNow: number
): Pick<AdventureSnapshot, 'market' | 'marketInventory' | 'cityDemand'> {
    if (snapshot === undefined || snapshot.source === 'debug') {
        return snapshot === undefined ? {} : { market: snapshot }
    }
    const merchantId = dialogue?.npcId
    const visibleRows = snapshot.rows.filter(
        ({ itemId }) => identified || itemId !== 'herbs'
    )
    const rows = visibleRows.filter(({ itemId }) =>
        npcMarketItemAllowed(merchantId, itemId)
    )
    const demandView =
        dialogue?.choices.some(({ id }) => id === 'city_report') === true
            ? { cityDemand: { ...snapshot, rows: visibleRows } }
            : {}
    const market = {
        ...snapshot,
        rows:
            merchantId === HERBALIST_MERCHANT_ID
                ? rows.map((row) => ({ ...row, buyPrice: null }))
                : rows,
    }
    if (player === undefined || dialogue?.canTrade !== true) {
        return { market, ...demandView }
    }
    return {
        market,
        ...demandView,
        marketInventory: Object.fromEntries(
            rows.map(({ itemId }) => [
                itemId,
                {
                    owned: countInventoryItem(player.inventory, itemId),
                    sellable: marketSellableQuantity(
                        player.inventory,
                        itemId,
                        realNow
                    ),
                },
            ])
        ),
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
