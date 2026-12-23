import type { Vector2 } from '@my-game-ratata/contracts'

import { cartCanCross, cartFits, cartRoadArrival } from './cartMovement'
import type { GameCharacter } from './character'
import { isRoad } from './navigation'
import type { LocationState } from './worldLocationState'

export function transferSurfaceCart(
    character: GameCharacter,
    current: LocationState,
    next: LocationState,
    direction: Vector2,
    position: Vector2
): boolean {
    const cart = character.cart
    if (cart === undefined) {
        return true
    }
    if (
        !cartCanCross(character) ||
        !isRoad(current.navigation, character.position) ||
        !isRoad(current.navigation, cart.position) ||
        !cartFits(current.navigation, cart.position, cart.facing)
    ) {
        return false
    }
    const arrival = cartRoadArrival(next.navigation, position, direction)
    if (arrival === undefined || !next.inventory.carts.register(cart)) {
        return false
    }
    current.inventory.carts.remove(cart)
    cart.position = arrival.position
    cart.facing = arrival.facing
    cart.locationId = next.description.id
    return true
}
