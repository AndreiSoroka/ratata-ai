import type {
    CharacterSnapshot,
    SnapshotCollectionPatch,
    SnapshotPatch,
} from '@my-game-ratata/contracts'

export function characterChangesOnly(
    patch: SnapshotPatch | undefined
): boolean {
    if (patch === undefined) {
        return true
    }
    const collection = patch.collections?.['characters']
    return (
        collection !== undefined &&
        onlyKey(patch, 'collections') &&
        onlyKey(patch.collections, 'characters') &&
        onlyKey(collection, 'changed')
    )
}

function onlyKey(value: object | undefined, key: string): boolean {
    return (
        value !== undefined &&
        Object.hasOwn(value, key) &&
        Object.keys(value).length === 1
    )
}

export function delayableChange(
    change: SnapshotPatch,
    before: CharacterSnapshot,
    elapsed: number,
    moving: boolean
): boolean {
    if (!onlyKey(change, 'patch') || change.patch === undefined) {
        return false
    }
    return Object.entries(change.patch).every(([field, patch]) => {
        switch (field) {
            case 'position':
            case 'velocity':
                return moving && coordinateChange(patch)
            case 'cooldowns':
                return countdown(patch, before.cooldowns, elapsed, [
                    'attackMsLeft',
                ])
            case 'movement':
                return countdown(patch, before.movement, elapsed, [
                    'dashCooldownMsLeft',
                    'roadPrayerDashDiscountMsLeft',
                ])
            case 'theft':
                return countdown(patch, before.theft, elapsed, [
                    'cooldownMsLeft',
                    'wantedMsLeft',
                ])
            case 'abilities':
                return abilityCountdown(patch, before, elapsed)
            case 'progression':
                return deityCountdown(patch, before, elapsed)
            default:
                return false
        }
    })
}

function coordinateChange(patch: SnapshotPatch): boolean {
    return (
        onlyKey(patch, 'set') &&
        Object.keys(patch.set ?? {}).every((key) => key === 'x' || key === 'y')
    )
}

function abilityCountdown(
    patch: SnapshotPatch,
    before: CharacterSnapshot,
    elapsed: number
): boolean {
    return (
        onlyKey(patch, 'patch') &&
        onlyKey(patch.patch, 'cooldowns') &&
        countdown(
            patch.patch?.['cooldowns'],
            before.abilities?.cooldowns,
            elapsed
        )
    )
}

/** An unchanged absolute deadline is the only suppressible transition. Zero always publishes. */
function countdown(
    change: SnapshotPatch | undefined,
    before: object | undefined,
    elapsed: number,
    fields?: string[]
): boolean {
    if (before === undefined || !onlyKey(change, 'set')) {
        return false
    }
    return Object.entries(change?.set ?? {}).every(([field, value]) => {
        const prior = (before as Record<string, unknown>)[field]
        return (
            (fields === undefined || fields.includes(field)) &&
            typeof prior === 'number' &&
            typeof value === 'number' &&
            value > 0 &&
            prior - elapsed === value
        )
    })
}

function deityCountdown(
    patch: SnapshotPatch,
    before: CharacterSnapshot,
    elapsed: number
): boolean {
    if (patch.set !== undefined || patch.unset !== undefined) {
        return false
    }
    if (
        patch.patch !== undefined &&
        (!onlyKey(patch.patch, 'deity') ||
            !countdown(
                patch.patch['deity'],
                before.progression?.deity,
                elapsed,
                ['changesInMs']
            ))
    ) {
        return false
    }
    if (patch.collections === undefined) {
        return true
    }
    return (
        onlyKey(patch.collections, 'otherDeities') &&
        otherDeitiesCountdown(
            patch.collections['otherDeities'],
            before,
            elapsed
        )
    )
}

function otherDeitiesCountdown(
    collection: SnapshotCollectionPatch | undefined,
    before: CharacterSnapshot,
    elapsed: number
): boolean {
    return (
        onlyKey(collection, 'changed') &&
        collection?.changed?.every(({ id, patch }) =>
            countdown(
                patch,
                before.progression?.otherDeities?.find(
                    (deity) => deity.id === id
                ),
                elapsed,
                ['changesInMs']
            )
        ) === true
    )
}
