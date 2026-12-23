import type {
    CharacterResourceChecks,
    ResourceCheck,
} from '@my-game-ratata/contracts'

/** Repeated affordability hints share a status in the model prompt only. */
export function packResourceChecks(input: CharacterResourceChecks | undefined) {
    if (input === undefined) {
        return undefined
    }
    const { abilities, prayers, ...checks } = input
    const abilitiesByStatus: Partial<Record<ResourceCheck, string[]>> = {}
    for (const [id, status] of Object.entries(abilities)) {
        const group = (abilitiesByStatus[status] ??= [])
        group.push(id)
    }
    const modes = Object.values(prayers)
    const first = modes[0]
    const same = modes.every(
        (row) => JSON.stringify(row) === JSON.stringify(first)
    )
    return {
        ...checks,
        abilitiesByStatus,
        prayers: same ? { ids: Object.keys(prayers), modes: first } : prayers,
    }
}
