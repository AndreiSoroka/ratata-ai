import type {
    AbilityId,
    ConstellationId,
    ConstellationNodeSnapshot,
    StealthActionProfile,
} from '@my-game-ratata/contracts'

export interface ConstellationStar {
    acquisition: 'root' | 'random' | 'learned' | 'event'
    minimumLevel: number
    stealthProfile?: StealthActionProfile
    id: string
    constellationId: ConstellationId
    name: string
    description: string
    parents: string[]
    evidence: string[]
    kind: NonNullable<ConstellationNodeSnapshot['kind']>
    effectType: 'active' | 'passive'
    effects?: string[]
    /** Ordered authored mechanical results; disclosed according to earned insight. */
    results?: string[]
    /** Ability required before this enhancement can be discovered. */
    ability?: AbilityId
    /** Standalone hotbar action represented by an active node. */
    activationAbilityId?: AbilityId
}

export function star(
    path: ConstellationId,
    suffix: string,
    name: string,
    description: string,
    parents: string[] = ['root'],
    evidence: string[] = [],
    ability?: AbilityId
): ConstellationStar {
    return {
        acquisition: 'random',
        minimumLevel: 1,
        id: `${path}.${suffix}`,
        constellationId: path,
        name,
        description,
        parents: parents.map((id) => (id.includes('.') ? id : `${path}.${id}`)),
        evidence,
        kind: 'passive',
        effectType: 'passive',
        ...(ability === undefined ? {} : { ability }),
    }
}
