import {
    PRAYER_SCHOOL_DEFINITIONS,
    type PrayerActionId,
    prayerSchoolId,
    resolveResurrectionParameters,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { activeConstellationStars } from './constellations'
import { deityMood, withAmuletChance } from './deities'

export function characterResurrectionParameters(
    actor: GameCharacter,
    abilityId: PrayerActionId,
    now: number
) {
    const deityId = PRAYER_SCHOOL_DEFINITIONS[prayerSchoolId(abilityId)].deityId
    const parameters = resolveResurrectionParameters(
        abilityId,
        activeConstellationStars(actor),
        deityMood(deityId, now)
    )
    return {
        ...parameters,
        successChance: withAmuletChance(
            actor,
            deityId,
            parameters.successChance
        ),
    }
}
