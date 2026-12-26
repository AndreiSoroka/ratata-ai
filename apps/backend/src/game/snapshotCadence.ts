import type {
    CharacterSnapshot,
    SnapshotPatch,
    WorldSnapshot,
} from '@my-game-ratata/contracts'

import { characterChangesOnly, delayableChange } from './snapshotCadencePatch'
import { hasMovementAxis } from './stopCorrection'

export type SnapshotSuppression = 'idle' | 'motion'

const idleIntervalMs = 250
const motionIntervalMs = 100

/** Classify the entire authorized view against the last accepted frame, never a skipped one. */
export function suppressSnapshot(
    base: WorldSnapshot,
    next: WorldSnapshot,
    patch: SnapshotPatch | undefined,
    playerId: string | undefined
): SnapshotSuppression | undefined {
    if (
        playerId === undefined ||
        !withinIdleInterval(base, next) ||
        (next.magicEffects?.length ?? 0) > 0 ||
        next.characters.some(inAction) ||
        !characterChangesOnly(patch)
    ) {
        return
    }
    const changes = patch?.collections?.['characters']?.changed
    const changed =
        changes === undefined
            ? undefined
            : new Map(changes.map(({ id, patch }) => [id, patch]))
    return classifyActors(base, next, playerId, changed)
}

function withinIdleInterval(base: WorldSnapshot, next: WorldSnapshot): boolean {
    const elapsed = next.serverTime - base.serverTime
    return (
        next.tick > base.tick &&
        elapsed > 0 &&
        elapsed < idleIntervalMs &&
        (base.stepMs ?? 0) > 0 &&
        (next.stepMs ?? 0) > 0
    )
}

function classifyActors(
    base: WorldSnapshot,
    next: WorldSnapshot,
    playerId: string,
    changed: ReadonlyMap<string | number, SnapshotPatch> | undefined
): SnapshotSuppression | undefined {
    const elapsed = next.serverTime - base.serverTime
    let walking = false
    for (const [index, actor] of next.characters.entries()) {
        const previous = base.characters[index]
        if (previous?.id !== actor.id || timerWasReset(previous, actor)) {
            return
        }
        const moving = hasMovementAxis(actor.velocity)
        if (moving) {
            if (
                actor.id === playerId ||
                !straightStep(base, next, previous, actor)
            ) {
                return
            }
            walking = true
        }
        const change = changed?.get(actor.id)
        if (
            change !== undefined &&
            !delayableChange(change, previous, elapsed, moving)
        ) {
            return
        }
    }
    return walking ? 'motion' : 'idle'
}

function inAction(actor: CharacterSnapshot): boolean {
    return (
        actor.animation.action === 'attack' ||
        actor.animation.action === 'damaged' ||
        actor.attackZones.length > 0 ||
        actor.combat?.action != null ||
        actor.combat?.defensiveStance === true ||
        actor.cooldowns.stunMsLeft > 0 ||
        actor.movement?.dashing === true ||
        casting(actor.abilities)
    )
}

function casting(abilities: CharacterSnapshot['abilities']): boolean {
    return (
        abilities !== undefined &&
        (abilities.casting != null ||
            abilities.magicChannel !== undefined ||
            abilities.ashCasting !== undefined)
    )
}

function straightStep(
    base: WorldSnapshot,
    next: WorldSnapshot,
    previous: CharacterSnapshot,
    actor: CharacterSnapshot
): boolean {
    const elapsed = next.serverTime - base.serverTime
    const stepMs = base.stepMs
    if (
        next.tick !== base.tick + 1 ||
        elapsed >= motionIntervalMs ||
        elapsed !== next.stepMs ||
        stepMs === undefined ||
        !actor.alive ||
        actor.animation.action !== 'walk' ||
        actor.movement?.mode !== 'walking' ||
        actor.movement.continuationUntil !== undefined
    ) {
        return false
    }
    // Velocity measures actual displacement over the latest step, whose duration can vary.
    return (['x', 'y'] as const).every((axis) => {
        const speed = previous.velocity[axis] / stepMs
        const current = actor.velocity[axis] / elapsed
        const displacement = actor.position[axis] - previous.position[axis]
        return (
            Math.abs(speed - current) <= 1e-8 &&
            Math.abs(displacement - speed * elapsed) <= 1e-7
        )
    })
}

/** A timer reset to its last published value produces no patch but moves the deadline. */
function timerWasReset(
    before: CharacterSnapshot,
    after: CharacterSnapshot
): boolean {
    return (
        repeated(before.cooldowns.attackMsLeft, after.cooldowns.attackMsLeft) ||
        movementReset(before.movement, after.movement) ||
        repeated(before.theft?.cooldownMsLeft, after.theft?.cooldownMsLeft) ||
        repeated(before.theft?.wantedMsLeft, after.theft?.wantedMsLeft) ||
        abilityReset(before, after) ||
        deityReset(before.progression, after.progression)
    )
}

function movementReset(
    before: CharacterSnapshot['movement'],
    after: CharacterSnapshot['movement']
): boolean {
    return (
        repeated(before?.dashCooldownMsLeft, after?.dashCooldownMsLeft) ||
        repeated(
            before?.roadPrayerDashDiscountMsLeft,
            after?.roadPrayerDashDiscountMsLeft
        )
    )
}

function repeated(
    previous: number | null | undefined,
    current: number | null | undefined
): boolean {
    return previous != null && previous > 0 && current === previous
}

function abilityReset(
    before: CharacterSnapshot,
    after: CharacterSnapshot
): boolean {
    const previous: Record<string, number | undefined> | undefined =
        before.abilities?.cooldowns
    const current: Record<string, number | undefined> | undefined =
        after.abilities?.cooldowns
    for (const id in previous) {
        if (repeated(previous[id], current?.[id])) {
            return true
        }
    }
    return false
}

function deityReset(
    before: CharacterSnapshot['progression'],
    after: CharacterSnapshot['progression']
): boolean {
    return (
        repeated(before?.deity.changesInMs, after?.deity.changesInMs) ||
        before?.otherDeities?.some((deity, index) =>
            repeated(
                deity.changesInMs,
                after?.otherDeities?.[index]?.changesInMs
            )
        ) === true
    )
}
