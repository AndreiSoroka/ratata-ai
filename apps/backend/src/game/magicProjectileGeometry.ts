import type { Vector2 } from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import { visibleTarget } from './autoActionTargets'
import type { GameCharacter } from './character'
import type { MagicProjectile, ProjectileFlight } from './magicProjectiles'
import { distance, moveToward, normalize } from './math'
import { firstSolidImpact } from './tileRay'

export function fireAimAtCharacter(
    actor: GameCharacter,
    id: string,
    range: number,
    context: AbilityContext,
    origin = actor.position
): Vector2 | undefined {
    const target =
        id === actor.id
            ? actor
            : context.characters.find((candidate) => candidate.id === id)
    return visibleTarget(actor, target, context) && target.alive
        ? moveToward(origin, target.position, range)
        : undefined
}

/** Recheck a moving focus once, keeping the original aim if sight was lost. */
export function refreshFireAim(
    projectile: MagicProjectile,
    context: AbilityContext
): void {
    if (
        projectile.abilityId === 'ash_exhaustion' ||
        projectile.focus === undefined
    ) {
        return
    }
    const { actor, focus, position } = projectile
    const aim = fireAimAtCharacter(
        actor,
        focus.targetId,
        focus.range,
        context,
        position
    )
    if (aim === undefined) {
        return
    }
    projectile.direction = normalize({
        x: aim.x - position.x,
        y: aim.y - position.y,
    })
    projectile.range = distance(position, aim)
    const action = actor.combat.action
    if (action?.id === projectile.id && action.geometry.kind === 'circle') {
        action.geometry.center = aim
    }
}

export function clearFlightDistance(
    projectile: ProjectileFlight,
    length: number,
    navigation: AbilityContext['navigation']
): number {
    const impact = firstSolidImpact(
        navigation.grid,
        projectile.position,
        positionAlong(projectile, length)
    )
    return impact === undefined
        ? length
        : Math.max(0, impact.fraction * length - 0.000001)
}

export function firstContactDistance(
    projectile: ProjectileFlight,
    length: number,
    context: AbilityContext
): { distance: number; target: GameCharacter } | undefined {
    const { actor, position, direction, locationId } = projectile
    const hitRadius = context.navigation.grid.tileWidth / 3
    let first: { distance: number; target: GameCharacter } | undefined
    if (projectile.range === 0) {
        return undefined
    }
    for (const target of context.characters) {
        if (target === actor || !availableTarget(target, locationId)) {
            continue
        }
        const x = target.position.x - position.x
        const y = target.position.y - position.y
        const projection = x * direction.x + y * direction.y
        const radial =
            hitRadius * hitRadius - (x * x + y * y - projection * projection)
        if (radial < 0 || projection + Math.sqrt(radial) < 0) {
            continue
        }
        const contact = Math.max(0, projection - Math.sqrt(radial))
        if (
            contact <= length &&
            (first === undefined || contact < first.distance) &&
            context.navigation.hasLineOfSight(
                positionAlong(projectile, contact),
                target.position
            )
        ) {
            first = { distance: contact, target }
        }
    }
    return first
}

export function positionAlong(
    { position, direction }: ProjectileFlight,
    length: number
): Vector2 {
    return {
        x: position.x + direction.x * length,
        y: position.y + direction.y * length,
    }
}

export function availableTarget(
    target: GameCharacter,
    locationId: string
): boolean {
    return (
        target.locationId === locationId &&
        target.alive &&
        !target.tags.has('state.retired') &&
        !target.tags.has('offline')
    )
}
