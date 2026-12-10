import { type Actor, vec } from 'excalibur'

/** Remodeling can move an installed fixture without changing its identity or state. */
export function positionFixture(actor: Actor | undefined, x: number, y: number, z: number): void {
    if (!actor || (actor.pos.x === x && actor.pos.y === y && actor.z === z)) return
    actor.pos = vec(x, y)
    actor.z = z
}
