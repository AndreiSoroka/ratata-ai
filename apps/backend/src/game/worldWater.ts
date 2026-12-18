import {
    type AuthoredPhrase,
    authoredPhrase,
    type GameEventPayload,
    WATER_SATIETY,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { restoreSatiety } from './characterHunger'
import { resetMartyrStreak } from './martyr'
import { setAuthoredNotice, setNotice } from './notices'
import { tryPondPoison } from './pondPoison'
import { restoreEnergy } from './resourcePractice'
import { revealOnNoise } from './stealth'
import { recordWaterDrink, waterFullnessUntil } from './waterFullness'
import { parkCart } from './worldCart'
import type { WorldObjectDefinition } from './worldObjectData'
import { withWorldSound } from './worldSound'

function waterSource(object: WorldObjectDefinition) {
    return (
        object.waterSource ??
        (object.interactionAreas === undefined ? 'clean' : 'pond')
    )
}

export function isPond(object: WorldObjectDefinition): boolean {
    return object.kind === 'water' && waterSource(object) === 'pond'
}

export class WorldWater {
    public onPondDrink?: (
        actor: GameCharacter,
        pondId: string,
        now: number
    ) => void
    private readonly drinkAllowedAt = new Map<string, number>()

    public constructor(private readonly random: () => number) {}

    public forgetActor(actorId: string): void {
        this.drinkAllowedAt.delete(actorId)
    }

    public drink(
        actor: GameCharacter,
        state: PlayerAdventure,
        object: WorldObjectDefinition,
        now: number
    ): GameEventPayload[] {
        if (waterFullnessUntil(actor, now) !== undefined) {
            setAuthoredNotice(state, 'world.drinkStillFull')
            return []
        }
        if (now < (this.drinkAllowedAt.get(actor.id) ?? 0)) {
            setAuthoredNotice(state, 'world.drinkWait')
            return []
        }
        const events = drinkWater(actor, state, object, now, this.random)
        this.drinkAllowedAt.set(actor.id, now + 5_000)
        if (isPond(object)) {
            this.onPondDrink?.(actor, object.id, now)
        }
        return events
    }
}

function drinkWater(
    actor: GameCharacter,
    state: PlayerAdventure,
    object: WorldObjectDefinition,
    now: number,
    random: () => number
): GameEventPayload[] {
    parkCart(actor)
    revealOnNoise(actor)
    const source = waterSource(object)
    const amount = { spring: 75, clean: 65, pond: object.pondLife ? 30 : 40 }[
        source
    ]
    const { restored, events } = restoreEnergy(actor, amount, now)
    const fed = restoreSatiety(actor, WATER_SATIETY)
    if (restored > 0 || fed) {
        resetMartyrStreak(actor)
    }
    const recovered = authoredPhrase(
        restored > 0
            ? 'world.drinkRestore'
            : fed
              ? 'world.drinkSatiety'
              : 'world.drinkFull'
    )
    const warnings: AuthoredPhrase[] = []
    if (
        source === 'pond' &&
        tryPondPoison(actor, object.pondLife === true, now, random)
    ) {
        warnings.push(authoredPhrase('world.drinkPoison'))
    }
    if (recordWaterDrink(actor, now)) {
        warnings.push(authoredPhrase('world.drinkOverfilled'))
    }
    setNotice(
        state,
        [recovered, ...warnings].map(({ text }) => text).join(' '),
        warnings.length === 0
            ? recovered.textMessage
            : {
                  ...recovered.textMessage,
                  following: warnings.map(({ textMessage }) => textMessage),
              }
    )
    return [
        ...events,
        withWorldSound(
            { kind: 'water_drink', actorId: actor.id, ...recovered },
            'drink',
            actor.locationId,
            actor.position,
            { sourceActorId: actor.id }
        ),
    ]
}
