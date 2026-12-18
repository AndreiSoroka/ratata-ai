import type {
    AbilityId,
    AshRiteId,
    AttackAbilityId,
    PrayerActionId,
    PrayerIntent,
    PrayerTargeting,
} from './abilities'
import type { GatherOperation } from './adventure'
import type { FurnaceActivitySnapshot } from './furnace'
import type { Vector2 } from './index'

export type CharacterRelationship = 'self' | 'friendly' | 'hostile'
export const PERSONAL_HOSTILITY_RANGE = 48

export type CharacterAutoAction =
    | {
          kind: 'attack'
          targetId?: string
          target?: import('./graves').WorldCombatTarget
          once?: never
      }
    | { kind: 'attack'; targetId: string; target?: never; once: true }
    | {
          kind: 'attack'
          targetId?: never
          target: import('./graves').WorldCombatTarget
          once: true
      }
    | {
          kind: 'ability'
          abilityId: Exclude<AbilityId, PrayerActionId | AshRiteId>
          targetId?: string
          target?: import('./graves').WorldCombatTarget
          once?: never
      }
    | {
          kind: 'ability'
          abilityId: AttackAbilityId
          targetId: string
          target?: never
          once: true
      }
    | {
          kind: 'ability'
          abilityId: Exclude<AttackAbilityId, 'sniper_shot'>
          targetId?: never
          target: import('./graves').WorldCombatTarget
          once: true
      }
    | { kind: 'prayer'; abilityId?: PrayerActionId; intent: PrayerIntent }
    | {
          kind: 'prayer'
          abilityId: PrayerActionId
          targeting: PrayerTargeting
      }
    | {
          kind: 'gather'
          nodeId: string
          operation?: GatherOperation
      }
    | { kind: 'plant_tree'; position: Vector2 }

export type AutoActionWaiting =
    'cooldown' | 'resources' | 'range' | 'action' | 'target' | null

export interface CharacterRoutePoint {
    number: number
    position: Vector2
}

export interface CharacterRouteSnapshot {
    locationId: string
    points: CharacterRoutePoint[]
    waiting: 'blocked' | null
    /** Authoritative no-progress time left; pauses follow server control locks. */
    remainingFailureMs?: number
}

export interface CharacterControlSnapshot {
    mode: 'none' | 'follow' | 'attack' | 'action' | 'route'
    targetId: string | null
    action?: CharacterAutoAction
    waiting?: AutoActionWaiting
    furnace?: FurnaceActivitySnapshot
    route?: CharacterRouteSnapshot
}

export type CharacterControlCommand =
    | { type: 'auto_action'; action: CharacterAutoAction | null }
    | { type: 'set_prayer_focus'; targetId: string | null; target?: never }
    | {
          type: 'set_prayer_focus'
          target: import('./graves').WorldCombatTarget
          targetId?: never
      }
    | { type: 'auto_attack'; targetId: string | null }
    | { type: 'weak_auto_attack' }
    | { type: 'follow'; targetId: string | null }
    | { type: 'cancel_control' }
