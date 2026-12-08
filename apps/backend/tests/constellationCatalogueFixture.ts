import { ASTRAL_SATIETY_STAR } from '@my-game-ratata/contracts'

import { constellationCatalogFor } from '../src/game/constellationNodes'
import { undeadExpansionStars } from '../src/game/constellationUndead'

// Historical core counts predate the expanded Undead, Artisan and Ash stars.
const expansionIds = new Set(undeadExpansionStars.map(({ id }) => id))

export const catalogueWithoutUndeadExpansion = constellationCatalogFor(
    'human'
).filter(
    ({ id, constellationId }) =>
        constellationId !== 'artisan' &&
        !expansionIds.has(id) &&
        id !== ASTRAL_SATIETY_STAR &&
        !id.startsWith('prayer_grave.skeleton_heal')
)
