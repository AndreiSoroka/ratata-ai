import type {
    PrayerActionId,
    PrayerCostSnapshot,
    PrayerMode,
} from './abilities'
import type { WorldCombatTarget, WorldGraveSnapshot } from './graves'
import type { CharacterSnapshot } from './index'
import type { PartyMemberSnapshot } from './party'
import type { DeityPrayerProfile } from './prayer'

export interface PrayerPreviewOptions {
    abilityId?: PrayerActionId
    triage?: boolean
    automatic?: boolean
    preferredGrave?: WorldCombatTarget
    partyMembers?: ReadonlyArray<Pick<PartyMemberSnapshot, 'id' | 'hpPercent'>>
    canReach?: (target: CharacterSnapshot) => boolean
    canAid?: (target: CharacterSnapshot) => boolean
    graves?: readonly WorldGraveSnapshot[]
    canReachGrave?: (target: WorldGraveSnapshot) => boolean
}
export interface PreviewContext {
    player: CharacterSnapshot
    abilityId: PrayerActionId
    parameters: PrayerParametersSnapshot
    all: CharacterSnapshot[]
    profile: DeityPrayerProfile
    options: PrayerPreviewOptions
}

export interface PreviewTarget {
    id: string
    mode: Exclude<PrayerMode, 'devotion'>
}

export interface PrayerParametersSnapshot {
    radius: number
    durationMs: number
    manaCost: number
    area: boolean
    harm: boolean
    targetLimit?: number
    wardRank?: number
    hasAuras?: boolean
    aurasSuppressed?: boolean
    energyRecoveryRadius?: number
    satietyProtection?: 'self' | 'song'
    cost?: PrayerCostSnapshot
    ashRevival?: { radius: number; durationMs: number }
}
