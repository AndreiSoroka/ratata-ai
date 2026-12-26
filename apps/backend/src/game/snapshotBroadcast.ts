import type { WorldSnapshot } from '@my-game-ratata/contracts'

import {
    type AdventureBroadcast,
    prepareAdventureBroadcast,
} from './adventureViews'
import type { GameCharacter } from './character'
import type { PlotBroadcast } from './constructionSite'
import type { NonOwnerSnapshots } from './queries'
import { charactersInLocation } from './roomQueries'
import type { SnapshotContext } from './roomSnapshot'
import type { LocationState } from './worldLocations'

interface LocationInputs extends PlotBroadcast {
    actors: Map<string, GameCharacter>
    items: WorldSnapshot['items']
    adventure: AdventureBroadcast | undefined
}

/** Raw inputs only. Never reuse a projected view or retain this across ticks. */
export interface SnapshotBroadcast {
    characters: NonOwnerSnapshots
    locations: Map<string, LocationInputs>
}

export function locationInputs(
    context: SnapshotContext,
    locationId: string,
    location: LocationState,
    broadcast?: SnapshotBroadcast
): LocationInputs {
    const cached = broadcast?.locations.get(locationId)
    if (cached !== undefined) {
        return cached
    }
    const inputs: LocationInputs = {
        actors: charactersInLocation(context.characters, locationId),
        items: location.inventory.snapshotItems(),
        adventure: undefined,
    }
    if (broadcast !== undefined) {
        const resourceNodes = context.adventure.resourceSnapshot(locationId)
        inputs.adventure = prepareAdventureBroadcast(resourceNodes)
        broadcast.locations.set(locationId, inputs)
    }
    return inputs
}
