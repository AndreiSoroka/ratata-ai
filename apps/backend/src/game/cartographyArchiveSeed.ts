import { createHash } from 'node:crypto'

import {
    CARTOGRAPHER_ID,
    CENTER_LOCATION_ID,
    NPC_NAMES,
} from '@my-game-ratata/contracts'

import { emptyCartographyMap, type MapDocument } from './cartographyDocument'
import type { WorldMaps } from './worldMaps'

export const cartographerName = NPC_NAMES[CARTOGRAPHER_ID][0]

export function starterCartographyDocument(world: WorldMaps): MapDocument {
    const center =
        world.surfaceLocations.find(({ id }) => id === CENTER_LOCATION_ID) ??
        world.surfaceLocations.find(({ biome }) => biome === 'city')
    const locations =
        center === undefined
            ? []
            : [
                  center,
                  ...world.surfaceLocations
                      .filter(
                          ({ column, row }) =>
                              Math.abs(column - center.column) +
                                  Math.abs(row - center.row) ===
                              1
                      )
                      .map((location) => ({
                          location,
                          rank: createHash('sha256')
                              .update(
                                  `${world.seed}:cartography-archive:${location.id}`
                              )
                              .digest('hex'),
                      }))
                      .sort((a, b) => a.rank.localeCompare(b.rank))
                      .slice(0, 2)
                      .map(({ location }) => location),
              ]
    const areas = locations.flatMap(({ id, name, column, row }) => {
        const surface = world.cartographySurface(id)
        return surface === undefined
            ? []
            : [{ id, name, column, row, drawing: surface.drawing }]
    })
    return {
        ...emptyCartographyMap(
            world.epoch,
            'surface',
            'surface',
            world.regionName,
            cartographerName
        ),
        areas,
        coverage: areas.length,
    }
}
