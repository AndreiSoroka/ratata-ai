import type {
    AdventureSnapshot,
    GameEventPayload,
    WorldObjectBounds,
} from '@my-game-ratata/contracts'
import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'

import { createAdventureChoice } from './adventureChoice'
import {
    type AdventureCommandServices,
    createAdventureCommandServices,
} from './adventureCommands'
import { observeAdventureEvents } from './adventureDeaths'
import { createAdventureForest } from './adventureForest'
import { createAdventureInteractions } from './adventureInteractionServices'
import { createAdventureRequests } from './adventureRequestServices'
import type { AdventureResources } from './adventureResources'
import { createAdventureSessions } from './adventureSessions'
import { type PlayerAdventure } from './adventureState'
import { type AdventureBroadcast, adventureSnapshot } from './adventureViews'
import {
    createAdventureWalletActions,
    getAdventureState,
} from './adventureWallet'
import {
    type AdventureServiceOptions,
    createAdventureEnvironment,
} from './adventureWorld'
import type { GameCharacter } from './character'
import { CityEconomyService } from './cityEconomy'
import { CityFarmSupply } from './cityFarmSupply'
import { observeCityIntroductions } from './citySpeechObservation'
import { CityStoryQuests } from './cityStoryQuests'
import { CityWorldState } from './cityWorldState'
import type { NavigationService } from './navigation'
import { QuestFunding } from './questFunding'
import type { WorkerProductionCheck } from './workerRequestData'
import { createWorkerDelivery } from './workerSupplies'
import type { WorldObjects } from './worldObjects'

export class AdventureService {
    public readonly questFunding = new QuestFunding()
    private readonly players = new Map<string, PlayerAdventure>()
    private readonly observedDeaths = new WeakMap<GameCharacter, number>()
    private resources: AdventureResources
    private worldObjects: WorldObjects
    private worldDataInitialized = false
    public readonly cities = new CityWorldState()
    private readonly cityStories = new CityStoryQuests(
        this.cities,
        this.players,
        this.questFunding,
        (...args) => this.grantQuestGoldOnce(...args),
        (id) => this.stateFor(id)
    )
    private readonly now: () => number
    public readonly realNow: () => number
    public readonly economy: CityEconomyService
    public readonly farmSupply: CityFarmSupply
    private readonly commandServices: AdventureCommandServices
    private workPermission: WorkerProductionCheck = () => true
    public readonly workIsAllowed: WorkerProductionCheck = (...args) =>
        this.workPermission(...args)
    private questRewardMembers = (id: string): readonly string[] => [id]
    private canSubmitStory: (id: string) => boolean = () => true

    public setWorkPermission(check: WorkerProductionCheck): void {
        this.workPermission = check
    }

    public setQuestRewardMembers(resolve: typeof this.questRewardMembers) {
        this.questRewardMembers = resolve
    }

    public setStorySubmissionPermission(check: typeof this.canSubmitStory) {
        this.canSubmitStory = check
    }

    public constructor(private readonly options: AdventureServiceOptions = {}) {
        ;[this.resources, this.worldObjects] = createAdventureEnvironment(
            options,
            () => this.economy,
            this.cities
        )
        this.now = options.now ?? Date.now
        this.realNow = options.realNow ?? Date.now
        this.economy = new CityEconomyService(
            this.now(),
            undefined,
            this.questFunding,
            this.realNow
        )
        this.farmSupply = new CityFarmSupply(this.economy, this.farmSnapshot)
        this.commandServices = createAdventureCommandServices({
            economy: this.economy,
            farmSupply: this.farmSupply,
            objects: () => this.worldObjects,
            stateFor: (id) => this.stateFor(id),
            tradeRefusal: (actor) => this.cities.tradeRefusal(actor.locationId),
            debugMerchant: options.debugMerchant,
            realNow: this.realNow,
            ovenRandom: options.ovenRandom,
            navigationForLocation: options.navigationForLocation,
        })
        ;({ oven: this.oven, furnace: this.furnace } = this.commandServices)
    }

    public get plotEnvironment() {
        return { objects: this.worldObjects, farms: this.resources.farms }
    }

    public readonly furnace
    public readonly oven

    public update(
        now: number,
        navigationForLocation: (id: string) => NavigationService,
        characters: Iterable<GameCharacter>,
        occupants: (id: string) => readonly WorldObjectBounds[] = () => []
    ): void {
        this.resources.update(now, navigationForLocation, characters, occupants)
        this.economy.update(now)
        this.furnace.update(now, navigationForLocation)
        this.oven.update(now, navigationForLocation)
    }

    private readonly forest = createAdventureForest(
        () => this.resources,
        (actor) => this.stateFor(actor.id),
        this.workIsAllowed,
        (events) => this.farmSupply.observe(events)
    )
    public readonly resourceSnapshot = this.forest.resourceSnapshot
    public get slimeForage() {
        return this.resources.slimeForage
    }
    public readonly selectResourceSnapshot = this.forest.selectResourceSnapshot
    public readonly inspectGather = this.forest.inspectGather
    public readonly previewPlant = this.forest.previewPlant
    public readonly workAvailableAt = this.forest.workAvailableAt
    public readonly reportWorkProblem = this.forest.reportWorkProblem

    public readonly deliverWorkerSupplies = createWorkerDelivery(
        () => this.economy,
        this.workIsAllowed
    )

    private readonly sessions = createAdventureSessions(
        this.players,
        (actor, objectId, navigation) =>
            this.worldObjects.canReadQuestBoard(
                actor,
                objectId,
                navigation,
                this.now()
            )
    )
    public readonly reconcileConversations = this.sessions.reconcile
    public readonly closeConversations = this.sessions.close
    public readonly hasCompletedQuest = this.sessions.hasCompletedQuest

    public readonly farmSnapshot = this.forest.farmSnapshot
    public readonly pendingFarmSow = this.forest.pendingFarmSow
    public readonly advanceFarmSowing = this.forest.advanceFarmSowing

    public canReadQuestBoard(
        actor: GameCharacter,
        objectId: string,
        navigation: NavigationService,
        now: number
    ): boolean {
        return this.worldObjects.canReadQuestBoard(
            actor,
            objectId,
            navigation,
            now
        )
    }

    public snapshot(
        playerId: string,
        locationId: string = CENTER_LOCATION_ID,
        actor?: GameCharacter,
        now = this.now(),
        broadcast?: AdventureBroadcast
    ): AdventureSnapshot {
        return adventureSnapshot({
            playerId,
            canSubmitStory: this.canSubmitStory(playerId),
            state: this.stateFor(playerId),
            locationId,
            actor,
            economy: this.economy,
            trading: this.commandServices.trading,
            resources: this.resources,
            broadcast,
            worldObjects: this.worldObjects,
            furnaceStatus: (id) => this.furnace.snapshot(id),
            ovenStatus: (id, viewer) => this.oven.snapshot(id, viewer, now),
            now,
            realNow: this.realNow(),
            cities: this.cities,
        })
    }

    private readonly walletActions = createAdventureWalletActions(this.players)
    public readonly grantGoldOnce = this.walletActions.grantGoldOnce
    public readonly grantQuestGoldOnce = this.walletActions.grantQuestGoldOnce
    public readonly trySpendGold = this.walletActions.trySpendGold
    public readonly drainGold = this.walletActions.drainGold
    public readonly creditLootGold = this.walletActions.creditLootGold
    public readonly walletFor = (actorId: string): PlayerAdventure =>
        this.stateFor(actorId)

    private readonly requests = createAdventureRequests({
        service: this,
        services: () => this.commandServices,
        resources: () => this.resources,
        objects: () => this.worldObjects,
        stateFor: (id) => this.stateFor(id),
        now: () => this.now(),
        permission: this.workIsAllowed,
    })
    public readonly handle = this.requests.handle
    public readonly handleResult = this.requests.handleResult

    private readonly interactions = createAdventureInteractions({
        service: this,
        stateFor: (id) => this.stateFor(id),
        trading: () => this.commandServices.trading,
        cities: this.cities,
        now: () => this.now(),
    })
    public readonly interact = this.interactions.interactEvents
    public readonly interactResult = this.interactions.interact
    public readonly trade = this.interactions.trade
    public readonly refreshTradeAccess = this.interactions.refresh

    public readonly choose = createAdventureChoice({
        service: this,
        stateFor: (id) => this.stateFor(id),
        now: () => this.now(),
        members: (id) => this.questRewardMembers(id),
        cityStory: this.cityStories,
        award: (request) => this.grantQuestGoldOnce(request),
    })

    public observe(
        events: GameEventPayload[],
        findCharacter: (id: string) => GameCharacter | undefined,
        navigationFor?: (actor: GameCharacter) => NavigationService
    ): GameEventPayload[] {
        observeCityIntroductions(
            this.cities,
            events,
            findCharacter,
            navigationFor,
            this.now()
        )
        return observeAdventureEvents(
            events,
            findCharacter,
            this.observedDeaths,
            (id) => this.stateFor(id),
            (id) => {
                this.economy.customerOrders.retire(id, this.now())
                this.players.delete(id)
                this.commandServices.trading.forget(id)
                this.farmSupply.forget(id)
                this.economy.forgetActor(id, this.now())
                this.worldObjects.forgetActor(id)
            }
        )
    }

    private readonly stateFor = (playerId: string): PlayerAdventure => {
        const state = getAdventureState(this.players, playerId)
        this.cityStories.synchronize(state)
        return state
    }

    public initializeWorldData(
        options: Partial<AdventureServiceOptions>
    ): void {
        if (this.worldDataInitialized || this.players.size > 0) {
            throw new Error('World adventure data is already in use')
        }
        ;[this.resources, this.worldObjects] = createAdventureEnvironment(
            { ...this.options, ...options },
            () => this.economy,
            this.cities
        )
        this.worldDataInitialized = true
    }

    public initializeCities(options: {
        seed: string
        initialBellState?: import('@my-game-ratata/contracts').CityBellState
    }): void {
        if (this.players.size > 0) {
            throw new Error('City state is already in use')
        }
        this.cityStories.initialize(options.seed, options.initialBellState)
    }

    public readonly authoredStoryDraft = (questId: string) =>
        this.cityStories.draft(questId)
    public readonly storyOfferError = this.cityStories.available
    public readonly redeemStoryOffer = (
        issuer: GameCharacter,
        actor: GameCharacter,
        questId: string,
        rewardMode: import('@my-game-ratata/contracts').QuestRewardMode
    ) =>
        this.cityStories.redeem(
            issuer,
            actor,
            questId,
            rewardMode,
            this.questRewardMembers(actor.id)
        )
    public readonly acceptStoryOffer = this.cityStories.acceptById
}
