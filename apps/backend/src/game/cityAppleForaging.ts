import {
    type AdventureResourceNode,
    canAcceptInventoryItem,
    CENTER_LOCATION_ID,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    canDeliverCityApples,
    cityFoodDropOff,
    deliverCityApples,
} from './cityFoodDelivery'
import {
    canForage,
    CityFoodShortage,
    residentForager,
} from './cityFoodShortage'
import {
    type AppleTree,
    keepWalking,
    pickForagedApple,
    shakeForCity,
    stopWalk,
    type Walk,
    walkTo,
    walkToTree,
} from './cityForagingRoute'
import { standingAppleTree } from './harvestLifecycle'
import { distance } from './math'
import { resourceReachable } from './resourcePlacement'
import type { GameRoom } from './room'
import { ScenarioLedger } from './scenarioLedger'

const retryMs = 1000
const applesPerTrip = 2
const apple = { itemId: 'food', instanceId: '' } as const
const working = new WeakSet<GameCharacter>()
const foragingByRoom = new WeakMap<GameRoom, CityAppleForaging>()

export function isForagingForCity(actor: GameCharacter): boolean {
    return working.has(actor)
}

export function cityForagingFor(room: GameRoom): CityAppleForaging {
    let foraging = foragingByRoom.get(room)
    if (foraging === undefined) {
        foraging = new CityAppleForaging(room)
        foragingByRoom.set(room, foraging)
    }
    return foraging
}

interface Trip {
    ledger: ScenarioLedger
    picked: number
    treeId?: string
    drop?: string
    walk?: Walk
    returning?: true
}

/** Ordinary movement, gathering and inventory commands during a town food shortage. */
class CityAppleForaging {
    private readonly shortage = new CityFoodShortage()
    private readonly trips = new WeakMap<GameCharacter, Trip>()
    private readonly nextAttempt = new WeakMap<GameCharacter, number>()
    private readonly treeAssignments = new Map<string, number>()
    private readonly skippedTrees = new WeakMap<GameCharacter, string>()

    public constructor(private readonly room: GameRoom) {}

    public update(actors: Iterable<GameCharacter>, now: number): void {
        const { economy } = this.room.adventureForWorkers()
        const portions = economy.residentFoodPortions(CENTER_LOCATION_ID)
        this.shortage.update(actors, portions, now, this.room.realNow())
    }

    public interrupt(actor: GameCharacter): void {
        working.delete(actor)
        const trip = this.trips.get(actor)
        if (trip === undefined) {
            return
        }
        stopWalk(actor, trip)
        this.releaseTree(trip)
        if (
            !residentForager(actor) ||
            (trip.drop === undefined && trip.picked === 0)
        ) {
            this.trips.delete(actor)
        } else {
            trip.ledger.reconcile(actor.inventory)
        }
    }

    public advance(actor: GameCharacter, now: number): boolean {
        working.delete(actor)
        const trip = this.availableTrip(actor, now)
        if (trip === undefined) {
            return false
        }
        const ownsTick = this.advanceTrip(actor, trip, now)
        if (ownsTick) {
            working.add(actor)
        }
        return ownsTick
    }

    private availableTrip(actor: GameCharacter, now: number): Trip | undefined {
        if (!canForage(actor)) {
            this.interrupt(actor)
            return
        }
        if ((this.nextAttempt.get(actor) ?? 0) > now) {
            return
        }
        const trip = this.trips.get(actor)
        if (trip === undefined && !this.canStart(actor, now)) {
            return
        }
        if (
            this.room.findVisibleTarget(actor, 240, now) !== undefined ||
            actor.stunUntil > now
        ) {
            if (trip?.treeId !== undefined) {
                this.skippedTrees.set(actor, trip.treeId)
            }
            this.interrupt(actor)
            this.nextAttempt.set(actor, now + retryMs)
            return
        }
        if (trip !== undefined) {
            return trip
        }
        const started = {
            ledger: new ScenarioLedger(actor.inventory),
            picked: 0,
        }
        this.trips.set(actor, started)
        return started
    }

    private canStart(actor: GameCharacter, now: number): boolean {
        return (
            this.shortage.active &&
            canAcceptInventoryItem(actor.inventory, apple) &&
            !actor.isActionLocked(now)
        )
    }

    private advanceTrip(
        actor: GameCharacter,
        trip: Trip,
        now: number
    ): boolean {
        trip.ledger.reconcile(actor.inventory)
        if (actor.isActionLocked(now)) {
            return true
        }
        if (trip.drop !== undefined && this.pickUp(actor, trip, now)) {
            return true
        }
        if (
            trip.returning ||
            !this.shortage.active ||
            trip.picked >= applesPerTrip ||
            !canAcceptInventoryItem(actor.inventory, apple)
        ) {
            return this.deliver(actor, trip, now)
        }
        if (this.gather(actor, trip, now)) {
            return true
        }
        return this.deliver(actor, trip, now)
    }

    private gather(actor: GameCharacter, trip: Trip, now: number): boolean {
        const service = this.room.adventureForWorkers()
        const navigation = this.room.navigationFor(actor)
        const candidates = service
            .resourceSnapshot(actor.locationId)
            .filter(availableTree)
        const target = candidates.find(({ id }) => id === trip.treeId)
        if (target !== undefined) {
            if (resourceReachable(actor, target.bounds, navigation)) {
                const drop = shakeForCity(actor, target.id, this.room, now)
                if (drop !== undefined) {
                    trip.drop = drop
                    delete trip.walk
                    return true
                }
                this.nextAttempt.set(actor, now + retryMs)
            } else if (keepWalking(actor, trip.walk, now)) {
                return true
            } else {
                this.skippedTrees.set(actor, target.id)
            }
        }
        stopWalk(actor, trip)
        this.releaseTree(trip)
        if ((this.nextAttempt.get(actor) ?? 0) > now) {
            return false
        }
        const skipped = this.skippedTrees.get(actor)
        this.skippedTrees.delete(actor)
        for (const tree of candidates
            .filter(({ id }) => id !== skipped)
            .sort(
                (a, b) => this.treeCost(actor, a) - this.treeCost(actor, b)
            )) {
            if (
                resourceReachable(actor, tree.bounds, navigation) ||
                walkToTree(actor, tree, navigation, trip, now)
            ) {
                trip.treeId = tree.id
                this.treeAssignments.set(
                    tree.id,
                    (this.treeAssignments.get(tree.id) ?? 0) + 1
                )
                return true
            }
        }
        return false
    }

    private pickUp(actor: GameCharacter, trip: Trip, now: number): boolean {
        const drop = trip.drop
        if (drop === undefined) {
            return false
        }
        const result = pickForagedApple(actor, this.room, drop, trip, now)
        if (result === 'walking') {
            return true
        }
        if (result === 'picked') {
            trip.picked += 1
        }
        delete trip.drop
        stopWalk(actor, trip)
        return false
    }

    private deliver(actor: GameCharacter, trip: Trip, now: number): boolean {
        this.releaseTree(trip)
        if (!trip.returning) {
            stopWalk(actor, trip)
            trip.returning = true
        }
        if (
            actor.inventory.some(
                (item) =>
                    item.itemId === 'food' && trip.ledger.quantity(item) > 0
            )
        ) {
            const navigation = this.room.navigationFor(actor)
            const point = cityFoodDropOff(navigation)
            if (canDeliverCityApples(actor, navigation)) {
                deliverCityApples(
                    actor,
                    trip.ledger,
                    navigation,
                    this.room.adventureForWorkers().economy,
                    now,
                    this.room.realNow()
                )
            } else if (
                point !== undefined &&
                walkTo(actor, point, navigation, trip, now)
            ) {
                return true
            } else if (point !== undefined) {
                stopWalk(actor, trip)
                this.nextAttempt.set(actor, now + retryMs)
                return false
            }
        }
        stopWalk(actor, trip)
        this.trips.delete(actor)
        this.nextAttempt.set(actor, now + retryMs)
        return false
    }

    private treeCost(
        actor: GameCharacter,
        tree: AdventureResourceNode
    ): number {
        return (
            distance(actor.position, tree.position) +
            160 * (this.treeAssignments.get(tree.id) ?? 0)
        )
    }

    private releaseTree(trip: Trip): void {
        const id = trip.treeId
        if (id === undefined) {
            return
        }
        const assigned = this.treeAssignments.get(id) ?? 0
        if (assigned <= 1) {
            this.treeAssignments.delete(id)
        } else {
            this.treeAssignments.set(id, assigned - 1)
        }
        delete trip.treeId
    }
}

function availableTree(node: AdventureResourceNode): node is AppleTree {
    return (
        node.bounds !== undefined &&
        standingAppleTree(node) &&
        (node.appleHarvest?.quantity ?? 0) > 0
    )
}
