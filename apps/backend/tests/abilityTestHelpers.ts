import type {
    CharacterControllerKind,
    CreatureType,
    HeroClass,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from '../src/game/abilityContext'
import { GameCharacter } from '../src/game/character'
import { createItemInstance } from '../src/game/inventory'
import { magicCombatFor } from '../src/game/magicState'
import { NavigationService } from '../src/game/navigation'
let serial = 0
export function abilityHero(
    heroClass: HeroClass = 'cleric',
    creatureType: CreatureType = 'humanoid',
    controllerKind: CharacterControllerKind = 'network_player'
): GameCharacter {
    const actor = new GameCharacter({
        id: `ability-${String(++serial)}`,
        nickname: 'Ability',
        archetype: creatureType === 'undead' ? 'skeleton' : 'human',
        creatureType,
        heroClass,
        controllerKind,
        faction: 'peaceful',
        spawnPosition: { x: 100, y: 100 },
    })
    if (heroClass === 'ranger') {
        equipTestBow(actor)
    }
    return actor
}

/** Unmodified shot profiles use a real old bow with a finite stock of arrows. */
export function equipTestBow(actor: GameCharacter) {
    actor.equipment.weapon = createItemInstance('old_bow')
    actor.inventory.push(createItemInstance('wooden_arrow', 20))
}
export function abilityContext(
    characters: GameCharacter[],
    now = 1000,
    random = () => 0
): AbilityContext {
    return {
        characters,
        now,
        random,
        navigation: new NavigationService({
            id: 'map-2-2',
            width: 32,
            height: 32,
            tileWidth: 16,
            tileHeight: 16,
            solid: Array<boolean>(1024).fill(false),
            solidLayerNames: [],
        }),
    }
}

export function resolveTestSpells(
    actor: GameCharacter,
    context: AbilityContext,
    now = context.now + 1000
) {
    return (
        magicCombatFor(actor)?.advance(now, () => ({ ...context, now })) ?? []
    )
}
