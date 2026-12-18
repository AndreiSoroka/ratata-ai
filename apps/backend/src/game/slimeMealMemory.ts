import type { GameCharacter } from './character'
import type { PartyService } from './parties'

interface SlimeAllyMeal {
    victimId: string
    victimName: string
    eatenAt: number
}

const allyMeals = new WeakMap<GameCharacter, SlimeAllyMeal[]>()
const kaplyaId = 'npc_magic_slime_1'

export function rememberSlimeAllyMeal(
    actor: GameCharacter,
    victim: GameCharacter,
    now: number
): void {
    if (actor.id === kaplyaId) {
        const history = allyMeals.get(actor) ?? []
        history.push({
            victimId: victim.id,
            victimName: victim.nickname,
            eatenAt: now,
        })
        allyMeals.set(actor, history.slice(-8))
    }
}

export function eatenSlimeAllies(actor: GameCharacter) {
    return (allyMeals.get(actor) ?? []).map(({ victimName, eatenAt }) => ({
        victimName,
        eatenAt,
    }))
}

export function lastEatenSlimeAlly(
    actor: GameCharacter,
    matches?: (name: string) => boolean
): SlimeAllyMeal | undefined {
    const history = allyMeals.get(actor)
    return matches === undefined
        ? history?.at(-1)
        : history
              ?.slice()
              .reverse()
              .find(({ victimName }) => matches(victimName))
}

export function isKaplyaAlly(
    victim: GameCharacter,
    characters: ReadonlyMap<string, GameCharacter>,
    parties: PartyService
): boolean {
    const kaplya = characters.get(kaplyaId)
    if (kaplya === undefined || kaplya === victim) {
        return false
    }
    const leaderId = kaplya.soul.companion?.leaderId
    return (
        victim.soul.companion?.leaderId === kaplya.id ||
        parties.sameParty(kaplya.id, victim.id) ||
        (leaderId != null &&
            (leaderId === victim.id ||
                victim.soul.companion?.leaderId === leaderId ||
                parties.sameParty(leaderId, victim.id)))
    )
}
