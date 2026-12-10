import {
    ARTISAN_BRANCH_STARS,
    ARTISAN_MINING_FINAL_STARS,
    ARTISAN_MINING_RULES,
    type ArtisanBranch,
    type ConstellationId,
    createMasteryLevels,
    type HeroClass,
    masteryTotalExperience,
} from '@my-game-ratata/contracts'

import {
    costsConstellationOpening,
    fullConstellationCatalog,
    minimumConstellationLevel,
} from '../api/constellationRules'

const nodes = new Map(fullConstellationCatalog.map((node) => [node.id, node]))

/** Spell knowledge is a real requirement, without adding presentation edges to the sky. */
export function constellationBuildParents(id: string): string[] {
    const node = nodes.get(id)
    if (!node) return []
    const action =
        node.ability === undefined
            ? undefined
            : fullConstellationCatalog.find(
                  (candidate) =>
                      candidate.id !== id && candidate.activationAbilityId === node.ability
              )
    return [...new Set([...node.parents, ...(action ? [action.id] : [])])]
}

export function constellationBuildLevels(activeIds: ReadonlySet<string>, heroClass?: HeroClass) {
    const levels = createMasteryLevels()
    for (const id of activeIds) {
        const node = nodes.get(id)
        if (node && costsConstellationOpening(node, heroClass)) levels[node.constellationId] += 1
    }
    for (const id of activeIds) {
        const node = nodes.get(id)
        if (node)
            levels[node.constellationId] = Math.max(
                levels[node.constellationId],
                minimumConstellationLevel(id, heroClass)
            )
    }
    const artisanTotal =
        masteryTotalExperience(artisanBuildRank(activeIds, 'wood')) +
        masteryTotalExperience(artisanBuildRank(activeIds, 'stone'))
    while (masteryTotalExperience(levels.artisan + 1) <= artisanTotal) levels.artisan += 1
    return levels
}

export function artisanBuildRank(activeIds: ReadonlySet<string>, branch: ArtisanBranch): number {
    if (branch === 'stone' && ARTISAN_MINING_FINAL_STARS.every((id) => activeIds.has(id))) {
        return ARTISAN_MINING_RULES.finalChoiceLevel + 1
    }
    return ARTISAN_BRANCH_STARS[branch].reduce(
        (rank, id) => (activeIds.has(id) ? Math.max(rank, minimumConstellationLevel(id)) : rank),
        0
    )
}

export function constellationStarPlan(id: string, heroClass?: HeroClass) {
    const ancestors = new Set<string>()
    const visit = (current: string) => {
        if (ancestors.has(current) || !nodes.has(current)) return
        ancestors.add(current)
        for (const parent of constellationBuildParents(current)) visit(parent)
    }
    visit(id)
    return { ids: ancestors, levels: constellationBuildLevels(ancestors, heroClass) }
}

export function paidConstellationStars(
    activeIds: ReadonlySet<string>,
    path: ConstellationId,
    heroClass?: HeroClass
): number {
    return fullConstellationCatalog.filter(
        (node) =>
            activeIds.has(node.id) &&
            node.constellationId === path &&
            costsConstellationOpening(node, heroClass)
    ).length
}
