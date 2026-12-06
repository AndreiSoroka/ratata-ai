import { ashTargetCastInProgress } from './abilityState'
import type { GameCharacter } from './character'
import { canWalkDuringPrayer } from './combatMovement'
import { equipmentChangeFor } from './equipmentChange'
import { ownsFieldWorkSwingLock } from './fieldWorkRecovery'
import { activeMagicChannel, magicAttackWindingUp } from './magicState'

interface SkillActionOptions {
    interruptWalkingPrayer?: boolean
    allowMagicChannel?: boolean
}

export function canPerformSkillAction(
    actor: GameCharacter,
    now: number,
    options?: SkillActionOptions
): boolean {
    return (
        actorAvailable(actor, now) && abilityAllowsAction(actor, now, options)
    )
}

/** Describes an ongoing strike without authorizing another action. */
export function blockedOnlyByFieldWorkSwing(
    actor: GameCharacter,
    startedAt: number,
    now: number
): boolean {
    return (
        ownsFieldWorkSwingLock(actor, startedAt, now) &&
        actorAvailable(actor, now) &&
        abilityAllowsAction(
            actor,
            now,
            undefined,
            equipmentChangeFor(actor) !== undefined
        )
    )
}

function actorAvailable(actor: GameCharacter, now: number): boolean {
    return (
        actor.trainingTarget === undefined &&
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.stunUntil <= now &&
        actor.combat.readyAt <= now &&
        !actor.combat.defensiveStance
    )
}

function abilityAllowsAction(
    actor: GameCharacter,
    now: number,
    options?: SkillActionOptions,
    actionLocked = actor.isActionLocked(now)
): boolean {
    return (
        !magicAttackWindingUp(actor) &&
        !ashTargetCastInProgress(actor) &&
        (options?.allowMagicChannel === true ||
            activeMagicChannel(actor, now) === undefined) &&
        ((actor.abilities.casting === null && !actionLocked) ||
            (options?.interruptWalkingPrayer === true &&
                canWalkDuringPrayer(actor)))
    )
}
