import { BAKER_NPC_ID } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import {
    HEALING_PAIR_STAR,
    herbPracticeThresholds,
} from './constellationHerbalism'
import { syncAbilityConstellations } from './constellations'
import { grantStartingCookPractice } from './cookingPractice'
import { grantStartingFarmPractice } from './farmingPractice'
import { grantHerbalism } from './herbalism'

/** Authored starting capabilities, applied once by the character spawns. */
export function initializeNpcProgression(actor: GameCharacter): void {
    const { constellations, masteries } = actor.progression
    constellations.opened.add('life.root')
    if (actor.id === 'npc_princess_1') {
        actor.abilities.known.add('pray_road')
        actor.progression.patron = 'road'
        masteries.prayer_road.level = 1
        constellations.opened.add('prayer_road.walk')
    }
    if (actor.id === 'npc_veteran_1') {
        actor.abilities.known.add('shot')
        masteries.blade.level = 1
        masteries.arrow.level = 1
        constellations.opened.add('blade.root')
    }
    if (actor.id === 'npc_lumberjack_1') {
        grantHerbalism(actor)
        actor.progression.herbPractice.healing = herbPracticeThresholds[0]
        constellations.opened.add(HEALING_PAIR_STAR)
    }
    if (actor.id === 'npc_farmer_1') {
        grantStartingFarmPractice(actor)
    }
    if (actor.id === BAKER_NPC_ID) {
        grantStartingCookPractice(actor)
    }
    syncAbilityConstellations(actor)
}
