import type { StealthActionProfile } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellationActivity'
import { clearMovementInputHistory } from './movementInputHistory'

/** Called on the first noisy phase of a validated action, before its rewards.
 * Keeping the gait never suppresses hearing or physical sight. */
export function revealOnNoise(
    actor: GameCharacter,
    protection?: StealthActionProfile
): void {
    if (
        actor.movement.mode !== 'sneaking' ||
        (protection !== undefined && hasStar(actor, `shadow.${protection}`))
    ) {
        return
    }
    clearMovementInputHistory(actor)
    actor.movement.mode = 'walking'
}
