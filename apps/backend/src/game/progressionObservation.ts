import {
    ARTISAN_STARS,
    constellationIds,
    formatMasteryExperience,
    MASTERY_NAMES,
    masteryThreshold,
    masteryTotalExperience,
    prayerAbilityIds,
    type ProgressionSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { constellationPathAvailable } from './constellationNodes'
import { hasStar } from './constellations'
import { snapshotConstellations } from './constellationSnapshot'
import { snapshotDeity, snapshotOtherDeities } from './deities'
import { readCachedConstellationLayout } from './personalConstellationSky'
import { prayerPurificationChance } from './prayerProbability'
import { characterResurrectionParameters } from './resurrection'
import { canUseResurrection, captureMasteryFactors } from './skillProgression'

export function snapshotProgression(
    actor: GameCharacter,
    now: number,
    includePrivate = true
): ProgressionSnapshot {
    const factors = captureMasteryFactors(actor)
    const deity = snapshotDeity(actor, now)
    const resurrectionUnlocked = canUseResurrection(actor)
    const debugMasteries = includePrivate
        ? actor.progression.debugAwardedMasteries
        : undefined
    if (
        includePrivate &&
        deity.id === 'hearth' &&
        deity.successChance !== null &&
        deity.mood !== null &&
        actor.abilities.known.has('pray')
    ) {
        deity.hearthPrayerChances = {
            purificationPerStep: prayerPurificationChance(deity.successChance),
            resurrection: resurrectionUnlocked
                ? characterResurrectionParameters(actor, 'pray', now)
                      .successChance
                : null,
        }
    }
    return {
        masteries: constellationIds
            .filter(
                (id) =>
                    (constellationPathAvailable(id, actor.archetype) ||
                        debugMasteries?.has(id) === true) &&
                    (id !== 'artisan' || hasStar(actor, ARTISAN_STARS.root))
            )
            .map((id) => {
                const mastery = actor.progression.masteries[id]
                return {
                    id,
                    name: MASTERY_NAMES[id],
                    level: mastery.level,
                    experience: formatMasteryExperience(mastery.experience),
                    experienceToNext: formatMasteryExperience(
                        masteryThreshold(mastery.level)
                    ),
                    totalExperience: formatMasteryExperience(
                        masteryTotalExperience(mastery.level) +
                            mastery.experience
                    ),
                    pendingOpenings:
                        id === 'artisan'
                            ? 0
                            : actor.progression.constellations.credits[id],
                    conflictMultiplier: id === 'slime' ? 1 : factors[id],
                }
            }),
        deity,
        ...(includePrivate
            ? {
                  otherDeities: snapshotOtherDeities(actor, now),
                  ...(readCachedConstellationLayout(actor) === undefined
                      ? {}
                      : { constellations: snapshotConstellations(actor) }),
              }
            : {}),
        magicChaptersRead: actor.progression.magicChaptersRead,
        magicChaptersTotal: 3,
        resurrectionUnlocked,
        resurrectionSchools: prayerAbilityIds.filter((id) =>
            canUseResurrection(actor, id)
        ),
    }
}

/** Public capabilities exclude theft practice, exact XP and earned perception. */
export function publicProgression(
    progression: ProgressionSnapshot
): ProgressionSnapshot {
    const description = { ...progression }
    const deity = { ...progression.deity }
    delete description.constellations
    delete description.otherDeities
    delete deity.hearthPrayerChances
    delete deity.omenMessage
    return {
        ...description,
        deity: {
            ...deity,
            omen: 'Знамения доступны только самому персонажу.',
            perception: 'vague',
            mood: null,
            successChance: null,
            changesInMs: null,
        },
        masteries: progression.masteries
            .filter(
                ({ id }) =>
                    id !== 'theft' && id !== 'fat_zombie' && id !== 'slime'
            )
            .map((mastery) => ({
                ...mastery,
                experience: '0',
                experienceToNext: '0',
                totalExperience: '0',
                pendingOpenings: 0,
                conflictMultiplier: 1,
            })),
    }
}
