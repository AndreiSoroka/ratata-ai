import {
    ARTISAN_BRANCH_NAMES,
    artisanBranchForStar,
    type ConstellationId,
    createMasteryLevels,
    type HeroClass,
    MASTERY_NAMES,
    STEALTH_ACTION_RULES,
    type StealthActionProfile,
} from '@my-game-ratata/contracts'

import { fullConstellationCatalog, minimumConstellationLevel } from '../api/constellationRules'
import {
    artisanBuildRank,
    constellationBuildLevels,
    constellationStarPlan,
} from './constellationMasteryPlan'

export interface ConstellationLevelRequirement {
    id: ConstellationId
    stealthProfile?: StealthActionProfile
    name: string
    required: number
    current: number
    satisfied: boolean
}

/** Explicit level gates are separate from how many random openings the desired build costs. */
export function constellationRequirementProgress(
    nodeId: string,
    activeIds: ReadonlySet<string> = new Set(),
    heroClass?: HeroClass
): ConstellationLevelRequirement[] | undefined {
    const node = fullConstellationCatalog.find((entry) => entry.id === nodeId)
    if (!node) return undefined
    const branch = artisanBranchForStar(nodeId)
    if (branch !== undefined) {
        const required = minimumConstellationLevel(nodeId, heroClass)
        const current = artisanBuildRank(activeIds, branch)
        return [
            {
                id: 'artisan',
                name: ARTISAN_BRANCH_NAMES[branch],
                required,
                current,
                satisfied: current >= required,
            },
        ]
    }
    const minimum = createMasteryLevels()
    for (const id of constellationStarPlan(nodeId, heroClass).ids) {
        const ancestor = fullConstellationCatalog.find((entry) => entry.id === id)!
        minimum[ancestor.constellationId] = Math.max(
            minimum[ancestor.constellationId],
            minimumConstellationLevel(id, heroClass)
        )
    }
    const current = constellationBuildLevels(activeIds, heroClass)
    const requirements: ConstellationLevelRequirement[] = (
        Object.entries(minimum) as Array<[ConstellationId, number]>
    )
        .filter(([id, level]) => level > 0 || id === node.constellationId)
        .map(([id, required]) => ({
            id,
            name: MASTERY_NAMES[id],
            required,
            current: current[id],
            satisfied: current[id] >= required,
        }))
    if (node.stealthProfile) {
        const paths: readonly ConstellationId[] = STEALTH_ACTION_RULES.profiles[node.stealthProfile]
        const id = paths.reduce((best, path) => (current[path] > current[best] ? path : best))
        const required = STEALTH_ACTION_RULES.profileLevel
        requirements.push({
            id,
            stealthProfile: node.stealthProfile,
            name: MASTERY_NAMES[id],
            required,
            current: current[id],
            satisfied: current[id] >= required,
        })
    }
    return requirements
}
