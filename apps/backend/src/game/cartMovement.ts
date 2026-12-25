import {
    CART_HITCH_DISTANCE,
    type CharacterFacing,
    type Vector2,
} from '@my-game-ratata/contracts'

import { cartFits, cartTranslationFits } from './cartCollision'
import { cartStepSize, type CartTrail, nextTowStep } from './cartTrail'
import type { GameCharacter } from './character'
import { distance, moveToward, resolveFacing } from './math'
import {
    isRoad,
    type NavigationService,
    type TileCoordinate,
} from './navigation'
import { distanceToTravelZone, travelZoneEntryFraction } from './travelZone'
import type { WorldCart } from './worldCart'

export { cartFits } from './cartCollision'

const rollingEnergyPerSecond = 6
const resumeEnergy = 6
const epsilon = 1e-7

const trails = new WeakMap<GameCharacter, CartTrail>()

export function cartSpeedMultiplier(
    character: GameCharacter,
    navigation: NavigationService
): number {
    const cart = character.cart
    return cart === undefined
        ? 1
        : isRoad(navigation, cart.position)
          ? 0.7
          : 0.5
}

/** The cart rolls through the carrier's resolved trail, including turns. */
export function towCart(
    actor: GameCharacter,
    cart: WorldCart,
    navigation: NavigationService,
    destination: Vector2,
    speed: number,
    now: number,
    permitsStep?: (from: Vector2, to: Vector2) => boolean
): Vector2 {
    const trail = cartTrail(actor, cart)
    if (trail.exhausted && actor.energy < resumeEnergy) {
        return actor.position
    }
    if (speed <= 0 || distance(actor.position, destination) <= epsilon) {
        return actor.position
    }
    trail.exhausted = false
    const energyPerPixel = rollingEnergyPerSecond / speed
    const target = moveToward(
        actor.position,
        destination,
        actor.energy / energyPerPixel
    )
    const steps = Math.max(
        1,
        Math.ceil(distance(actor.position, target) / cartStepSize(navigation))
    )
    const delta = {
        x: (target.x - actor.position.x) / steps,
        y: (target.y - actor.position.y) / steps,
    }
    let carrier = actor.position
    for (let index = 0; index < steps; index++) {
        const step = nextTowStep(navigation, trail, carrier, delta, (next) => {
            const traveled = distance(carrier, next)
            return (
                traveled > epsilon &&
                traveled * energyPerPixel <= actor.energy + epsilon &&
                !entersDungeon(navigation, carrier, next) &&
                permitsStep?.(carrier, next) !== false
            )
        })
        if (step === undefined) {
            break
        }
        actor.spendEnergy(distance(carrier, step.carrier) * energyPerPixel, now)
        trail.points = step.points
        trail.length = step.length
        trail.recovery = step.recovery
        cart.position = step.position
        cart.facing = step.facing
        carrier = step.carrier
    }
    trail.exhausted = actor.energy <= epsilon
    return carrier
}

function cartTrail(actor: GameCharacter, cart: WorldCart): CartTrail {
    const previous = trails.get(actor)
    if (
        previous?.cart === cart &&
        previous.attachmentRevision === cart.attachmentRevision &&
        previous.points[0] === cart.position &&
        previous.points.at(-1) === actor.position
    ) {
        return previous
    }
    const trail = {
        cart,
        attachmentRevision: cart.attachmentRevision,
        points: [cart.position, actor.position],
        length: distance(cart.position, actor.position),
        exhausted: actor.energy <= epsilon,
        recovery: undefined,
    }
    trails.set(actor, trail)
    return trail
}

export function cartCanCross(actor: GameCharacter): boolean {
    const trail = trails.get(actor)
    const exhausted =
        trail?.cart === actor.cart &&
        trail?.attachmentRevision === actor.cart?.attachmentRevision &&
        trail?.exhausted === true
    return (
        actor.energy > epsilon && (!exhausted || actor.energy >= resumeEnergy)
    )
}

export function cartRoadArrival(
    navigation: NavigationService,
    carrier: Vector2,
    direction: Vector2
): { position: Vector2; facing: CharacterFacing } | undefined {
    const { tileWidth, tileHeight } = navigation.grid
    const tileSize = direction.x !== 0 ? tileWidth : tileHeight
    const facing = resolveFacing(direction, 'right')
    const position = {
        x: carrier.x - CART_HITCH_DISTANCE * direction.x,
        y: carrier.y - CART_HITCH_DISTANCE * direction.y,
    }
    const entrance = {
        x: carrier.x - tileSize * 2 * direction.x,
        y: carrier.y - tileSize * 2 * direction.y,
    }
    const middle = {
        x: carrier.x - tileSize * direction.x,
        y: carrier.y - tileSize * direction.y,
    }
    if (
        [entrance, middle, carrier, position].every((point) =>
            isRoad(navigation, point)
        ) &&
        cartTranslationFits(navigation, entrance, position, facing) &&
        distance(
            navigation.moveWithCollision(entrance, {
                x: carrier.x - entrance.x,
                y: carrier.y - entrance.y,
            }),
            carrier
        ) <= epsilon
    ) {
        return { position, facing }
    }
    return undefined
}

function entersDungeon(
    navigation: NavigationService,
    from: Vector2,
    to: Vector2
) {
    return (
        navigation.grid.dungeonPassages?.some(
            (passage) =>
                travelZoneEntryFraction(from, to, passage) !== undefined
        ) === true
    )
}

export function canTowThroughTile(
    navigation: NavigationService,
    tile: TileCoordinate
): boolean {
    const point = navigation.tileToWorld(tile)
    return (
        cartFits(navigation, point, 'right') &&
        cartFits(navigation, point, 'down') &&
        !(navigation.grid.dungeonPassages ?? []).some(
            (passage) =>
                distanceToTravelZone(point, passage) <= cartStepSize(navigation)
        )
    )
}
