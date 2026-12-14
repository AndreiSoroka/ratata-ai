import type { AbilityId, PrayerActionId, PrayerMode } from './abilities'
import {
    type ExactHealthSnapshot,
    healthNeedsRestoration,
    healthPercent,
    type PercentHealthSnapshot,
} from './health'

export type ResourceSnapshot =
    ExactHealthSnapshot | (PercentHealthSnapshot & { hasCapacity: boolean })

export interface CharacterResourcesSnapshot {
    energy: ResourceSnapshot
    mana: ResourceSnapshot
    /** Owner only. Omitted for undead and training targets. */
    satiety?: number
}

export type ResourceCheck = 'ready' | 'mana' | 'energy'

/** Private affordability hints; commands always validate the current server state. */
export interface CharacterResourceChecks {
    /** Owner-only check for spending HP to heal another skeleton. */
    ashHealHpAvailable?: boolean
    /** Owner-only affordability for the optional second target of Ash healing. */
    ashSecondHeal?: boolean
    abilities: Record<Exclude<AbilityId, PrayerActionId>, ResourceCheck>
    prayers: Record<PrayerActionId, Record<PrayerMode, ResourceCheck>>
    dash: ResourceCheck
    sow: ResourceCheck
    farmRestore?: ResourceCheck
    sowEnergyCost?: number
    sowDurationMs?: number
    plantEnergyCost?: number
    steal: ResourceCheck
}

export function resourceFillPercent(resource: ResourceSnapshot): number {
    return healthPercent(resource)
}

export function resourceNeedsRestoration(resource: ResourceSnapshot): boolean {
    return (
        (resource.kind === 'exact' || resource.hasCapacity) &&
        healthNeedsRestoration(resource)
    )
}
