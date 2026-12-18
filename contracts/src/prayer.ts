import {
    ABILITY_DEFINITIONS,
    type DamageKind,
    isMotherPrayer,
    type PrayerAbilityId,
    type PrayerActionId,
    type PrayerIntent,
    type PrayerMode,
    prayerSchoolId,
    type PrayerTargeting,
} from './abilities'
import {
    type CreatureType,
    creatureTypes,
    livingCreatureTypes,
} from './creatures'
import { GRAVE_PURIFY_MANA_COST } from './graves'
import { REVIVE_MANA_COST } from './life'
import type { DeityId } from './progression'

export type PrayerAuraEffectId =
    | 'weakened'
    | 'slowed'
    | 'feared'
    | 'prayer-protection'
    | 'prayer-blessing'
    | 'prayer-vulnerability'
    | 'road-prayer-recovery'
    | 'road-prayer-satiety'

export const ROAD_PRAYER_RULES = {
    energyRegenMultiplier: 5,
    dashDiscount: 10,
    dashDiscountDurationMs: 8_000,
    bardAreaMultiplier: 2,
} as const

export interface MotherPrayerCandidate {
    kind: Exclude<PrayerMode, 'devotion'>
    id: string
}

/** Callers supply eligible candidates in their support and distance order. */
export function chooseMotherPrayerPriority(
    candidates: readonly MotherPrayerCandidate[],
    targeting: PrayerTargeting,
    options: { canHarm: boolean; automatic: boolean }
): PrayerIntent {
    const preferred = candidates.find((candidate) =>
        candidate.kind === 'purify_grave'
            ? candidate.id === targeting.preferredGrave?.id
            : isPrayerHelp(candidate) &&
              candidate.id === targeting.preferredTargetId
    )
    const target =
        preferred ??
        candidates.find(isPrayerHelp) ??
        (options.canHarm
            ? candidates.find(({ kind }) => kind === 'harm')
            : undefined) ??
        candidates.find(({ kind }) => kind === 'purify_grave') ??
        (options.automatic
            ? undefined
            : candidates.find(({ kind }) => kind === 'ward'))
    return target === undefined ? { mode: 'devotion' } : priorityIntent(target)
}

function isPrayerHelp({ kind }: MotherPrayerCandidate): boolean {
    return kind === 'restore' || kind === 'revive'
}

function priorityIntent({ kind, id }: MotherPrayerCandidate): PrayerIntent {
    if (kind === 'purify_grave') {
        return { mode: kind, target: { kind: 'grave', id } }
    }
    return kind === 'harm' ? { mode: kind } : { mode: kind, targetId: id }
}

type OtherPrayerMode = 'revive' | 'restore' | 'harm'

/** Use the same priority for the server and the preview's visible candidates. */
export function chooseOtherPrayerPriority<T extends { id: string }>(
    nearby: readonly T[],
    self: T,
    preferredTargetId: string | undefined,
    eligible: (target: T, mode: OtherPrayerMode, preferred: boolean) => boolean
): PrayerIntent {
    const preferred =
        preferredTargetId === self.id
            ? self
            : nearby.find(({ id }) => id === preferredTargetId)
    if (preferred !== undefined) {
        for (const mode of ['revive', 'restore', 'harm'] as const) {
            if (eligible(preferred, mode, true)) {
                return { mode, targetId: preferred.id }
            }
        }
    }
    for (const mode of ['revive', 'restore'] as const) {
        const target = nearby.find((candidate) =>
            eligible(candidate, mode, false)
        )
        if (target !== undefined) {
            return { mode, targetId: target.id }
        }
    }
    if (eligible(self, 'restore', false)) {
        return { mode: 'restore', targetId: self.id }
    }
    const enemy = nearby.find((candidate) => eligible(candidate, 'harm', false))
    return enemy === undefined
        ? { mode: 'devotion' }
        : { mode: 'harm', targetId: enemy.id }
}

export function prayerManaCost(
    mode: PrayerMode,
    abilityId: PrayerActionId = 'pray'
): number {
    if (mode === 'devotion') {
        return 0
    }
    return mode === 'purify_grave'
        ? GRAVE_PURIFY_MANA_COST
        : mode === 'revive' && !isMotherPrayer(abilityId)
          ? REVIVE_MANA_COST
          : ABILITY_DEFINITIONS.pray.mana
}
export interface DeityPrayerProfile {
    resource: 'hp' | 'energy' | 'mana'
    restoreTypes: readonly CreatureType[]
    reviveTypes: readonly CreatureType[]
    harmTypes: readonly CreatureType[]
    damageKind: DamageKind
}
const organic = livingCreatureTypes
export const DEITY_PRAYER_PROFILES: Record<DeityId, DeityPrayerProfile> = {
    hearth: {
        resource: 'hp',
        restoreTypes: organic,
        reviveTypes: organic,
        harmTypes: ['undead'],
        damageKind: 'holy',
    },
    road: {
        resource: 'energy',
        restoreTypes: creatureTypes,
        reviveTypes: [],
        harmTypes: [],
        damageKind: 'holy',
    },
    lantern: {
        resource: 'mana',
        restoreTypes: creatureTypes,
        reviveTypes: [],
        harmTypes: [],
        damageKind: 'holy',
    },
    grave: {
        resource: 'hp',
        restoreTypes: ['undead'],
        reviveTypes: ['undead'],
        harmTypes: organic,
        damageKind: 'unholy',
    },
}

export interface PrayerSchoolDefinition {
    deityId: DeityId
    constellationId: import('./development').ConstellationId
    canPurify: boolean
}
export const PRAYER_SCHOOL_DEFINITIONS: Record<
    PrayerAbilityId,
    PrayerSchoolDefinition
> = {
    pray: {
        deityId: 'hearth',
        constellationId: 'prayer',
        canPurify: true,
    },
    pray_road: {
        deityId: 'road',
        constellationId: 'prayer_road',
        canPurify: false,
    },
    pray_lantern: {
        deityId: 'lantern',
        constellationId: 'prayer_lantern',
        canPurify: false,
    },
    pray_grave: {
        deityId: 'grave',
        constellationId: 'prayer_grave',
        canPurify: false,
    },
}
export function prayerAbilityForDeity(deityId: DeityId): PrayerAbilityId {
    return {
        hearth: 'pray',
        road: 'pray_road',
        lantern: 'pray_lantern',
        grave: 'pray_grave',
    }[deityId] as PrayerAbilityId
}
export const PRAYER_SCHOOL_PROFILES: Record<
    PrayerAbilityId,
    DeityPrayerProfile
> = {
    pray: DEITY_PRAYER_PROFILES.hearth,
    pray_road: DEITY_PRAYER_PROFILES.road,
    pray_lantern: DEITY_PRAYER_PROFILES.lantern,
    pray_grave: { ...DEITY_PRAYER_PROFILES.grave, harmTypes: [] },
}
export function profileForPrayer(
    abilityId: PrayerActionId
): DeityPrayerProfile {
    return PRAYER_SCHOOL_PROFILES[prayerSchoolId(abilityId)]
}
