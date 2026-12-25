import {
    type AttackZone,
    CENTER_LOCATION_ID,
    type CharacterAnimationAction,
    type CharacterArchetype,
    type CharacterControllerKind,
    type CharacterFacing,
    type CharacterFactionId,
    type CharacterReputation,
    type CharacterVisualId,
    type CreatureType,
    type HeroClass,
    satietyDuration,
    type Vector2,
} from '@my-game-ratata/contracts'

import { createAbilityState } from './abilityState'
import type { CharacterConfig } from './characterConfig'
import { applyCharacterDamage, queueCharacterRespawn } from './characterDamage'
import {
    createCharacterReputation,
    defaultFactionFor,
    defaultVisualIdFor,
    type GameCharacterOptions,
    resolveCreatureType,
} from './characterIdentity'
import {
    regenerateCharacter,
    tickCharacterTimedState,
} from './characterRecovery'
import * as characterResources from './characterResourceActions'
import { createCharacterSnapshot } from './characterSnapshot'
import { type CharacterSoul, createCharacterSoul } from './characterSoul'
import { createPendingAttackHit, type PendingAttackHit } from './characterState'
import { CharacterTemperament } from './characterTemperament'
import { recordProjectileInterruption } from './combatInterruption'
import { isActionLocked, movementInputLocked } from './combatMovement'
import { createCombatState } from './combatState'
import { initializeConstellations } from './constellations'
import { effectiveMaxHp } from './effectiveResources'
import { createCharacterConfig } from './heroClasses'
import { type EquipmentState, registerUntrainedBag } from './inventory'
import { createMartyrState } from './martyr'
import { resolveFacing, zeroVector } from './math'
import { createMovementState } from './movementActions'
import {
    interruptManualMovement,
    resolveMovementInput,
} from './movementInputHistory'
import type { NpcIdentityKey } from './npcIdentityCatalog'
import * as identity from './npcIdentityProfiles'
import type { NpcSpeechProfile } from './npcSpeechProfiles'
import { PersonalConstellationSky } from './personalConstellationSky'
import type { PrayerAuraEnvironment } from './prayerAuras'
import { createResourcePractice } from './resourcePractice'
import {
    type CharacterProgression,
    createProgression,
} from './skillProgression'

export class GameCharacter {
    public readonly temperament: CharacterTemperament
    public readonly npcIdentityKey?: NpcIdentityKey
    public readonly npcIdentityProfile?: identity.NpcIdentityProfile
    /** Server-owned presentation data is absent from public soul snapshots. */
    public readonly npcSpeechProfile?: NpcSpeechProfile
    public readonly trainingTarget: { areaId: string } | undefined
    /** Earned by server rules only; no client command grants this capability. */
    public exactCombatNumbers = false
    public readonly abilities: ReturnType<typeof createAbilityState>
    private readonly baseCreatureType: CreatureType
    public lich = false
    public lichHeartBound = false
    public lichReturnAt: number | undefined
    public readonly ashPact: boolean
    public readonly archetype: CharacterArchetype
    public readonly config: CharacterConfig
    public readonly controllerKind: CharacterControllerKind
    /** Socket presence is separate from participation in the world simulation. */
    public connected: boolean
    public readonly faction: CharacterFactionId
    public readonly id: string
    public baseMaxHp: number
    public readonly constellationSky = new PersonalConstellationSky(this)
    public readonly heroClass: HeroClass | undefined
    public readonly mortal: boolean
    public readonly respawnPolicy: 'automatic' | 'none'
    public readonly dungeonSpringHome: GameCharacterOptions['dungeonSpringHome']
    public readonly revivable: boolean
    public readonly soul: CharacterSoul
    public progression: CharacterProgression = createProgression()
    public movement = createMovementState()
    public combat = createCombatState()
    public cart: import('./worldCart').WorldCart | undefined
    public resourcePractice = createResourcePractice()
    public readonly recoveryBlockedUntil = {
        energy: -Infinity,
        mana: -Infinity,
    }
    public martyr = createMartyrState()
    public level = 1
    public xp = 0
    public reviveUntil = 0
    public readonly spawnLocationId: string
    public locationId: string
    public readonly nickname: string
    public readonly reputation: CharacterReputation
    public readonly spawnPosition: Vector2
    public readonly visualId: CharacterVisualId
    public animationAction: CharacterAnimationAction | 'prepare' = 'idle'
    public animationStartedAt: number
    public animationUntil = 0
    public alive = true
    public deathSequence = 0
    public lifeStartedAt: number
    public actionLockUntil = 0
    public interruptWork: (() => void) | undefined
    public prayerAuraEnvironment: PrayerAuraEnvironment | undefined
    public attackZoneUntil = 0
    public attackZones: AttackZone[] = []
    public equipment: EquipmentState = {}
    public energy: number
    public facing: CharacterFacing = 'down'
    public hp: number
    public inventory = registerUntrainedBag([])
    public lastAttackAt = -Infinity
    public mana: number
    public readonly maxSatietyMs: number
    public satietyReserveMs: number
    public path: Vector2[] = []
    public pendingAttack: PendingAttackHit | undefined
    public position: Vector2
    public respawnAt = 0
    public stunUntil = 0
    public tags = new Set<string>()
    public velocity: Vector2 = zeroVector()
    private input: Vector2 = zeroVector()
    private pathIndex = 0

    public constructor(options: GameCharacterOptions) {
        this.lifeStartedAt = options.spawnedAt ?? Date.now()
        this.animationStartedAt = this.lifeStartedAt
        const target = options.trainingTarget
        this.trainingTarget = target === undefined ? undefined : { ...target }
        this.baseCreatureType = resolveCreatureType(options)
        this.ashPact = Boolean(options.ashPact)
        this.soul = createCharacterSoul(options)
        this.locationId = options.locationId ?? CENTER_LOCATION_ID
        this.spawnLocationId = this.locationId
        this.archetype = options.archetype
        this.maxSatietyMs = satietyDuration(this.archetype)
        this.satietyReserveMs = this.maxSatietyMs
        this.temperament = new CharacterTemperament(options.id, this.archetype)
        this.heroClass =
            options.heroClass ??
            (options.archetype === 'human' ? 'vanguard' : undefined)
        this.connected = options.controllerKind === 'network_player'
        this.mortal = options.mortal ?? this.connected
        this.respawnPolicy = options.respawnPolicy ?? 'automatic'
        this.dungeonSpringHome = options.dungeonSpringHome
        this.revivable = options.revivable ?? true
        this.abilities = createAbilityState(this.heroClass, options.archetype)
        this.config = createCharacterConfig(options.archetype, this.heroClass)
        this.controllerKind = options.controllerKind
        this.faction = options.faction ?? defaultFactionFor(this.controllerKind)
        this.energy = this.config.resources.maxEnergy
        this.hp = this.config.combat.maxHp
        this.id = options.id
        this.mana = this.config.resources.maxMana
        this.baseMaxHp = this.config.combat.maxHp
        this.nickname = options.nickname
        this.position = { ...options.spawnPosition }
        this.reputation = createCharacterReputation(options.reputation)
        this.spawnPosition = { ...options.spawnPosition }
        this.visualId = options.visualId ?? defaultVisualIdFor(this.archetype)
        identity.bindNpcIdentityKey(this, options.npcIdentityKey)
        initializeConstellations(this)
        this.hp = this.maxHp
    }

    public get creatureType(): CreatureType {
        return this.lich ? 'undead' : this.baseCreatureType
    }

    public get maxHp(): number {
        return effectiveMaxHp(this)
    }

    public set maxHp(base: number) {
        this.baseMaxHp = base
    }

    public setMoveInput(axis: Vector2, receivedAt?: number): void {
        this.input = resolveMovementInput(this, this.input, axis, receivedAt)
    }

    public getMoveInput(): Vector2 {
        return { ...this.input }
    }

    public setPath(path: Vector2[]): void {
        interruptManualMovement(this)
        if (movementInputLocked(this)) {
            return
        }
        this.path = path
        this.pathIndex = 0
        this.input = zeroVector()
    }

    public clearPath(): void {
        this.path = []
        this.pathIndex = 0
    }

    public remainingPath(): Vector2[] {
        return this.path.slice(this.pathIndex)
    }

    public hasPath(): boolean {
        return this.pathIndex < this.path.length
    }

    public nextPathPoint(): Vector2 | undefined {
        const point = this.path[this.pathIndex]
        return point === undefined ? undefined : { ...point }
    }

    public completePathPoint(): void {
        this.pathIndex += 1

        if (!this.hasPath()) {
            this.clearPath()
        }
    }

    public updateFacing(vector: Vector2): void {
        this.facing = resolveFacing(vector, this.facing)
    }

    public setAnimation(
        action: GameCharacter['animationAction'],
        now: number,
        lockMs = 0
    ): void {
        if (this.animationAction !== action || lockMs > 0) {
            this.animationAction = action
            this.animationStartedAt = now
        }

        this.animationUntil = Math.max(this.animationUntil, now + lockMs)
    }

    public updateMovementAnimation(isMoving: boolean, now: number): void {
        if (!this.alive || now < this.animationUntil) {
            return
        }

        this.setAnimation(isMoving ? 'walk' : 'idle', now)
    }

    public lockAction(now: number, durationMs: number): void {
        this.actionLockUntil = Math.max(this.actionLockUntil, now + durationMs)
    }

    public isActionLocked(now: number): boolean {
        return isActionLocked(this, now)
    }

    public queueAttackHit(
        now: number,
        attack: Omit<PendingAttackHit, 'hitAt'> & { windupMs: number }
    ): void {
        const weaponId = this.equipment.weapon?.instanceId
        this.pendingAttack = createPendingAttackHit(now, attack, weaponId)
    }

    public isAttackHitDue(now: number): boolean {
        const { pendingAttack } = this
        return pendingAttack !== undefined && now >= pendingAttack.hitAt
    }

    public consumePendingAttackHit(now: number): PendingAttackHit | undefined {
        if (!this.isAttackHitDue(now)) {
            return undefined
        }

        const attack = this.pendingAttack
        this.pendingAttack = undefined

        return attack
    }

    public clearPendingAttackHit(): void {
        recordProjectileInterruption(this)
        this.pendingAttack = undefined
    }

    public tickTimedState(now: number): void {
        tickCharacterTimedState(this, now)
    }

    public applyRegen(ms: number, moving: boolean, withEnergy = true, now = 0) {
        return regenerateCharacter(this, ms, moving, withEnergy, now)
    }

    public canSpendAttackResources(): boolean {
        return characterResources.canSpendAttackResources(this)
    }

    public reputationWith(faction: CharacterFactionId): number {
        return this.reputation[faction] ?? 0
    }

    public spendAttackResources(now: number) {
        return characterResources.spendAttackResources(this, now)
    }

    public spendEnergy(amount: number, now: number): number {
        return characterResources.payResource(this, 'energy', amount, now)
    }

    public spendMana(amount: number, now: number): number {
        return characterResources.payResource(this, 'mana', amount, now)
    }

    public drainEnergy(amount: number): number {
        return characterResources.drainCharacterEnergy(this, amount)
    }

    public applyDamage(amount: number, now: number): void {
        applyCharacterDamage(this, amount, now)
    }

    public queueRespawn(now: number, delayMs: number): void {
        queueCharacterRespawn(this, now, delayMs)
    }

    public snapshot(now: number, includePrivate = true) {
        return createCharacterSnapshot(this, now, includePrivate)
    }
}
