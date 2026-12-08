import { ARTISAN_STARS, type FarmAction } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { FARMING_STARS, farmPracticeThresholds } from './constellationFarming'
import { canReceiveMastery } from './skillProgression'

const thresholdsByStar = new Map(Object.entries(farmPracticeThresholds))
const maximumPractice = farmPracticeThresholds[FARMING_STARS.fullSheaf]

/** Record a committed sow or harvest for its executor. */
export function recordFarmPractice(
    actor: GameCharacter,
    action: FarmAction
): void {
    if (!canReceiveMastery(actor, undefined)) {
        return
    }
    const practice = (actor.progression.farmPractice ??= {
        sow: 0,
        harvest: 0,
    })
    if (practice[action] < maximumPractice) {
        practice[action] += 1
        openFarmStars(actor)
    }
}

export function grantStartingFarmPractice(actor: GameCharacter): void {
    const experienced = farmPracticeThresholds[FARMING_STARS.fullSheaf]
    actor.progression.farmPractice ??= {
        sow: experienced,
        harvest: experienced,
    }
    openFarmStars(actor)
}

export function hasFarmPracticeForStar(
    actor: GameCharacter,
    star: string
): boolean {
    const required = thresholdsByStar.get(star)
    return required === undefined || pairedPractice(actor) >= required
}

function openFarmStars(actor: GameCharacter): void {
    const practiced = pairedPractice(actor)
    const { opened } = actor.progression.constellations
    if (practiced >= farmPracticeThresholds[FARMING_STARS.thriftySowing]) {
        opened.add(ARTISAN_STARS.root)
    }
    for (const [star, required] of thresholdsByStar) {
        if (practiced >= required) {
            opened.add(star)
        }
    }
}

function pairedPractice(actor: GameCharacter): number {
    const practice = actor.progression.farmPractice
    return practice === undefined ? 0 : Math.min(practice.sow, practice.harvest)
}
