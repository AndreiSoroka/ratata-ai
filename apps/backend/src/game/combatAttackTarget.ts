import { type AttackAbilityId, isArrowAbility } from '@my-game-ratata/contracts'

import type { AttackContext } from './combat'
import { isLegalAttackTarget } from './combat'
import { canAimProjectileAt } from './combatArchery'
import { isInZones } from './combatGeometry'
import { legalGraveTarget } from './graveCombat'
import { distance } from './math'
import { NPC_OBSERVATION_RADIUS } from './queries'

export function prepareTarget(
    context: AttackContext,
    id?: AttackAbilityId
): boolean {
    const ranged = isArrowAbility(id) || id === 'spark'
    if (context.target !== undefined) {
        return prepareGraveTarget(context, context.target.id, id)
    }
    if (context.targetId === undefined) {
        return true
    }
    const target = context.targets.find(
        (candidate) => candidate.id === context.targetId
    )
    if (
        target === undefined ||
        !(ranged
            ? canAimProjectileAt(context, target)
            : isLegalAttackTarget(context.actor, target, context))
    ) {
        return false
    }
    context.actor.updateFacing({
        x: target.position.x - context.actor.position.x,
        y: target.position.y - context.actor.position.y,
    })
    return true
}

function prepareGraveTarget(
    { actor, graves, targetId, navigation }: AttackContext,
    graveId: string,
    id?: AttackAbilityId
): boolean {
    const grave = graves?.get(graveId)
    if (
        targetId !== undefined ||
        id === 'sniper_shot' ||
        !legalGraveTarget(actor, grave, navigation) ||
        ((id === 'shot' || id === 'spark') &&
            distance(actor.position, grave.position) > NPC_OBSERVATION_RADIUS)
    ) {
        return false
    }
    actor.updateFacing({
        x: grave.position.x - actor.position.x,
        y: grave.position.y - actor.position.y,
    })
    return true
}

export function targetWithinZones(context: AttackContext): boolean {
    if (context.target !== undefined) {
        const grave = context.graves?.get(context.target.id)
        return (
            grave !== undefined && isInZones(grave, context.actor.attackZones)
        )
    }
    if (context.targetId === undefined) {
        return true
    }
    const target = context.targets.find(
        (candidate) => candidate.id === context.targetId
    )
    return target !== undefined && isInZones(target, context.actor.attackZones)
}
