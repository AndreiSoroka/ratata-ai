import type { AbilityId, DamageKind } from './abilities'
import type { ProjectilePath } from './combatAim'
import type { ItemId, Vector2 } from './index'

export type CombatHitQuality =
    'miss' | 'weak' | 'normal' | 'strong' | 'critical'

/** Audible range in world pixels for each short world effect. */
export const WORLD_SOUND_RADII = {
    chestOpen: 160,
    pickup: 120,
    drop: 160,
    equip_cloth: 80,
    equip_metal: 120,
    attack: 240,
    hit: 240,
    drink: 120,
    chop: 240,
    mine: 240,
    harvest: 120,
    bell: 640,
    doorOpen: 160,
    doorClose: 160,
    doorKnock: 160,
    dungeonFall: 80,
    dungeonCollapse: 96,
    dungeonSecretOpen: 96,
} as const

export type WorldSoundEffect = keyof typeof WORLD_SOUND_RADII

export interface WorldAudioCue {
    id: string
    effect: WorldSoundEffect
    locationId: string
    position: Vector2
    obstructed?: true
}

export const COMBAT_SOUND_RADII = {
    swing: WORLD_SOUND_RADII.attack,
    projectile: 192,
    cast: 128,
} as const

/** Anonymous, coarse audio only. No action, actor or position identifiers. */
export interface HeardAction {
    id: string
    effect: 'attack' | 'magicCast' | 'prayerWhisper' | 'sparkFlight'
    locationId: string
    side: -1 | 0 | 1
    faint: boolean
}

export type GameEventKind =
    | 'heard_action'
    | 'bell_activate'
    | 'door_interact'
    | 'resource_gather'
    | 'tree_chop'
    | 'apple_shake'
    | 'stone_mine'
    | 'tree_plant'
    | 'heal'
    | 'absorb'
    | 'cast'
    | 'status'
    | 'parry'
    | 'miss'
    | 'attack'
    | 'dash'
    | 'chat'
    | 'npc_request_status'
    | 'chest_open'
    | 'water_drink'
    | 'barrel_search'
    | 'farm_sow'
    | 'farm_harvest'
    | 'farm_restore'
    | 'damage'
    | 'world_damage'
    | 'dungeon_fall'
    | 'dungeon_collapse'
    | 'dungeon_secret_open'
    | 'dungeon_spikes'
    | 'grave_ruined'
    | 'grave_purified'
    | 'grave_purification_progress'
    | 'grave_restored'
    | 'death'
    | 'item_drop'
    | 'item_discard'
    | 'item_eat'
    | 'item_equip'
    | 'equipment_change'
    | 'item_pickup'
    | 'item_stash'
    | 'join'
    | 'leave'
    | 'respawn'
    | 'notice'
    | 'permadeath'
    | 'revive'
    | 'level_up'
    | 'skill_up'

export interface GameEventPayload {
    /** A server-projected world sound for this listener. */
    audioCue?: WorldAudioCue
    heardAction?: HeardAction
    actionId?: string
    locationId?: string
    attackOrigin?: import('./combat').AttackOrigin
    delivery?: import('./combat').AttackDelivery
    attackGeometry?: import('./combat').AttackGeometry
    objectId?: string
    nodeId?: string
    worldItemId?: string
    itemInstanceId?: string
    /** Server time of a dungeon spike strike. */
    activatedAt?: number
    /** Tree artwork at the moment the chop was accepted. */
    treeChop?: {
        profile: import('./trees').TreeProfile
        propId?: string
        logLength?: 'long' | 'short'
    }
    /** Stone deposit artwork at the moment the strike was accepted. */
    stoneMine?: { propId?: string; empty?: true }
    eventId?: string
    position?: import('./index').Vector2
    /** Server-authored status earned by a successful private worker inspection. */
    workerActivity?: import('./workerRequests').WorkerActivitySnapshot
    requestStatus?: import('./social').NpcRequestStatus
    noticeKind?: 'dash_rejected' | 'prayer_unanswered'
    speakerName?: string
    channel?: import('./social').SpeechChannel
    hitQuality?: CombatHitQuality
    /** Server-authored projectile path when the launch direction is fixed. */
    projectile?: ProjectilePath
    /** New utterance receipt; repeated text receives a new value. */
    speechId?: number
    /** Live NPC speech projected only to an authorized listener. */
    voice?: 'dialogue' | 'ambient'
    /** Language of the original utterance when known. */
    language?: import('./locales').GameLocale
    abilityId?: AbilityId
    damageKind?: DamageKind
    critical?: boolean
    statusId?:
        'stun' | 'barrier' | 'reviving' | 'defensive_stance' | 'ash_exhaustion'
    expiresAt?: number
    /** Fixed authoritative action duration, including phase-dependent rituals. */
    durationMs?: number
    phase?: 'started' | 'completed' | 'interrupted'
    /** A successful standalone devotional action, with no ongoing cast. */
    castMode?: 'devotion'

    /** Authoritative recipient filter; stripped before sending over a socket. */
    audienceIds?: string[]
    amount?: number
    actorId?: string
    chestId?: string
    plotId?: string
    itemId?: ItemId
    kind: GameEventKind
    targetId?: string
    target?: import('./graves').WorldCombatTarget
    text?: string
    textMessage?: import('./locales').LocalizedMessage
}
