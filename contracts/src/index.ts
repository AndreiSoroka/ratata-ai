export type * from './admin'
export type * from './adminCharacters'
export type * from './adminTurns'
export * from './backgrounds'
import type {
    CharacterInventorySnapshot,
    EquipmentChangeSnapshot,
} from './inventoryTypes'
export type * from './inventoryTypes'
import type {
    AbilityClientMessage,
    BasicAttackKind,
    CharacterAbilitiesSnapshot,
} from './abilities'
export * from './abilities'
export * from './combat'
import type { AttackZone } from './combat'
export * from './ash'
export * from './combatAim'
export * from './development'
export * from './discipline'
export * from './mastery'
export * from './prayer'
export * from './prayerPreview'
export * from './questRewards'
export * from './questTrophies'
export * from './resurrection'
export * from './stealthTheftBonuses'
export * from './workerRequests'
import type { PlantTreePreviewCommand } from './planting'
export * from './planting'
import type {
    CharacterControlCommand,
    CharacterControlSnapshot,
    CharacterRelationship,
} from './control'
import type {
    CharacterArchetype,
    CreatureType,
    SlimeEatClientMessage,
} from './creatures'
export * from './control'
import type { AutomationCommand } from './scenarios'
export * from './creatures'
export * from './scenarioApi'
import type { CartClientMessage } from './carts'
export * from './carts'
import type { ChestClientMessage } from './chests'
export * from './chests'
export type * from './cityState'
export * from './craftOrders'
export * from './economy'
export * from './farmSupply'
export { HERB_ITEM_IDS, HERB_KINDS, type HerbKind, isHerbItemId } from './herbs'
export * from './inventory'
export { canAcceptInventoryItem } from './inventoryCapacity'
export * from './portableLights'
export * from './workshopMaterials'
import type {
    EquipmentActionKind,
    EquipmentSlotId,
    InventoryActionKind,
} from './inventory'
import type { CharacterTheftSnapshot, TheftClientMessage } from './theft'
export * from './theft'
import type {
    CharacterMovementSnapshot,
    MoveInputClientMessage,
    MovementClientMessage,
    MoveToClientMessage,
} from './movement'
export * from './events'
export * from './movement'
import type { PartyClientMessage } from './party'
export type * from './party'
import type { CompanionClientMessage, SoulSnapshot } from './soul'
export * from './soul'
import type {
    ProgressionClientMessage,
    ProgressionSnapshot,
} from './progression'
export type * from './motionProbe'
export * from './progression'
export * from './snapshots'
export type * from './viewport'
export * from './world'
import type { CharacterLifeSnapshot, HeroClass } from './life'
export * from './life'
import type { UsePortalCommand } from './magic'
export * from './magic'
import type { AdventureClientMessage } from './adventure'
export * from './adventure'
export * from './cartography'
export * from './cityPlots'
export * from './construction'
export * from './cooking'
export * from './environment'
export * from './farming'
export * from './farms'
export * from './furnace'
export * from './graves'
export { overlaps } from './mapTilePlacement'
export * from './plotArt'
import type { HealthSnapshot } from './health'
export * from './health'
import type {
    CharacterResourceChecks,
    CharacterResourcesSnapshot,
} from './resources'
export * from './exchange'
export * from './identity'
import type { JoinClientMessage } from './identity'
export * from './authoredText'
export * from './locales'
export * from './materials'
export * from './npcNames'
export * from './npcQuests'
export * from './npcQuestText'
export * from './pursuit'
export * from './resources'
import type { CharacterFoodEffectsSnapshot } from './satiety'
export * from './satiety'
export * from './service'
export * from './social'
export * from './training'
export * from './trees'
export * from './worldMapLabels'
export * from './worldSignText'
import type { ExchangeClientMessage } from './exchange'
import type { NpcQuestClientMessage } from './npcQuests'
import type { CharacterInteractions, WhisperClientMessage } from './social'

export interface Vector2 {
    x: number
    y: number
}

export type CharacterFacing = 'up' | 'down' | 'left' | 'right'

export type CharacterControllerKind = 'network_player' | 'mob1' | 'scripted'

export type CharacterFactionId = 'monsters' | 'peaceful' | 'wildlife'

export const characterVisualIds = [
    'fat_zombie',
    'female_mage',
    'female_player',
    'male_mage',
    'male_player_2',
    'necromancer',
    'player',
    'skeleton',
    'skeleton_mace',
    'skeleton_swordless',
    'slime',
    'wolf',
    'hare',
    'zombie',
    'training_dummy',
    'zombie_mage',
] as const

export type CharacterVisualId = (typeof characterVisualIds)[number]

export type CharacterReputation = Partial<Record<CharacterFactionId, number>>

export type CharacterAnimationAction =
    'idle' | 'walk' | 'attack' | 'damaged' | 'death'

export interface CharacterCooldownsSnapshot {
    attackMsLeft: number
    respawnMsLeft: number
    stunMsLeft: number
}

export interface CharacterAnimationSnapshot {
    /** Server-authored action phases; absent on looping or legacy animations. */
    durationMs?: number
    hitAt?: number
    movementAt?: number
    action: CharacterAnimationAction
    pose?: 'prepare'
    startedAt: number
}

export interface CharacterStatsSnapshot {
    attackCooldownMs: number
    critChance: number
    dodgeChance: number
    maxDamage: number
    minDamage: number
    moveSpeed: number
}

export interface CharacterSnapshot
    extends CharacterInventorySnapshot, CharacterFoodEffectsSnapshot {
    /** The owner's authoritative equipment progress. */
    equipmentChange?: EquipmentChangeSnapshot
    workerActivity?: import('./workerRequests').WorkerActivitySnapshot
    interactions?: CharacterInteractions
    /** The observer knows the rite and may attempt to bind this skeleton. */
    ashTameable?: true
    trainingTarget?: { areaId: string }
    connected?: boolean
    relationship?: CharacterRelationship
    personalHostile?: boolean
    control?: CharacterControlSnapshot
    combat?: import('./combat').CharacterCombatSnapshot
    basicAttackKind?: BasicAttackKind
    abilities?: CharacterAbilitiesSnapshot
    creatureType: CreatureType
    theft?: CharacterTheftSnapshot
    movement?: CharacterMovementSnapshot
    /** Active prayer aura effects are visible only to this character. */
    prayerAuraEffects?: ReadonlyArray<import('./prayer').PrayerAuraEffectId>
    /** The victim alone sees the rank and authoritative deadline. */
    ashExhaustion?: {
        rank: import('./ash').AshExhaustionRank
        expiresAt: number
    }
    /** The owner can choose a meal on the proving grounds. */
    canStartSlimeMeal?: true
    feeding?: { kind: 'herb' | 'corpse' | 'apple'; msLeft: number }
    soul?: SoulSnapshot
    progression?: ProgressionSnapshot
    heroClass?: HeroClass | null
    level?: number
    xp?: number
    xpToNext?: number
    life?: CharacterLifeSnapshot
    alive: boolean
    animation: CharacterAnimationSnapshot
    archetype: CharacterArchetype
    attackZones: AttackZone[]
    controllerKind: CharacterControllerKind
    cooldowns: CharacterCooldownsSnapshot
    facing: CharacterFacing
    faction: CharacterFactionId
    health: HealthSnapshot
    id: string
    nickname: string
    path: Vector2[]
    position: Vector2
    reputation: CharacterReputation
    resources: CharacterResourcesSnapshot
    resourceChecks?: CharacterResourceChecks
    /** Internal raw snapshots may contain stats; observer projections remove them. */
    stats?: CharacterStatsSnapshot
    characterSheet?: import('./development').CharacterSheetSnapshot
    tags: string[]
    velocity: Vector2
    visualId: CharacterVisualId
}

export interface AttackClientMessage {
    type: 'attack'
    targetId?: string
    target?: import('./graves').WorldCombatTarget
}

export interface PickupItemClientMessage {
    type: 'pickup_item'
    worldItemId?: string
}

export interface InventoryActionClientMessage {
    slot?: EquipmentSlotId
    action: InventoryActionKind
    itemInstanceId: string
    type: 'inventory_action'
}

export interface EquipmentActionClientMessage {
    action: EquipmentActionKind
    slot: EquipmentSlotId
    type: 'equipment_action'
}

export interface CancelEquipmentClientMessage {
    type: 'cancel_equipment'
}

export type ClientMessage =
    | { type: 'snapshot_resync' }
    | { type: 'connection_ping'; id: number }
    | import('./motionProbe').MotionPingClientMessage
    | import('./viewport').SetViewportClientMessage
    | import('./social').SpeechActivityCommand
    | { type: 'set_locale'; locale: import('./locales').GameLocale }
    | { type: 'set_personal_hostility'; targetId: string; hostile: boolean }
    | WhisperClientMessage
    | ExchangeClientMessage
    | NpcQuestClientMessage
    | PlantTreePreviewCommand
    | import('./construction').PlotCommand
    | AutomationCommand
    | CharacterControlCommand
    | AbilityClientMessage
    | UsePortalCommand
    | CartClientMessage
    | ChestClientMessage
    | TheftClientMessage
    | MovementClientMessage
    | PartyClientMessage
    | CompanionClientMessage
    | ProgressionClientMessage
    | { type: 'revive'; targetId: string }
    | { type: 'abandon_life' }
    | AdventureClientMessage
    | import('./cartography').CartographyCommand
    | AttackClientMessage
    | import('./social').ChatClientMessage
    | EquipmentActionClientMessage
    | CancelEquipmentClientMessage
    | InventoryActionClientMessage
    | SlimeEatClientMessage
    | JoinClientMessage
    | MoveInputClientMessage
    | MoveToClientMessage
    | PickupItemClientMessage

export * from './actionReceipt'
export * from './bladeTechniques'
export * from './dungeonMasonry'
export * from './weapons'
