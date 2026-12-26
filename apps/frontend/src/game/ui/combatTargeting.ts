import {
    type AbilityId,
    type AttackZone,
    canHuntHare,
    type CharacterSnapshot,
    isArrowAbility,
    isFireSpell,
    MAGIC_ABILITY_RULES,
    MOVEMENT_RULES,
    SHOT_HALF_WIDTH,
    SPARK_HALF_WIDTH,
    type Vector2,
} from '@my-game-ratata/contracts'

import { abilityUsage } from '@/entities/progression'

import { gameKeyBlocked, worldKeyboardOwned } from './keyboardOwnership'

export function relation(
    character: CharacterSnapshot,
    player: CharacterSnapshot
): 'self' | 'friendly' | 'hostile' {
    return character.id === player.id
        ? 'self'
        : (character.relationship ??
              (character.faction === player.faction || character.faction === 'wildlife'
                  ? 'friendly'
                  : 'hostile'))
}
export function combatInputBlocked(): boolean {
    return worldKeyboardOwned()
}

export function combatKeyBlocked(event: KeyboardEvent, blocked: boolean): boolean {
    return blocked || gameKeyBlocked(event)
}

export function attackableTarget(
    character: CharacterSnapshot,
    player: CharacterSnapshot,
    abilityId?: AbilityId
): boolean {
    if (character.trainingTarget !== undefined) return true
    if (character.archetype === 'hare')
        return player.alive && character.alive && canHuntHare(player, character)
    return relation(character, player) === 'hostile' || isFireSpell(abilityId ?? '')
}

export function basicRangedAbility(kind: CharacterSnapshot['basicAttackKind']) {
    if (kind === 'arrow') return 'shot'
    if (kind === 'spark') return 'spark'
    return undefined
}

export function attackAbilityRange(
    player: CharacterSnapshot,
    id: AbilityId,
    tileSize: number = MOVEMENT_RULES.stepDistance
): number {
    if (isFireSpell(id)) return MAGIC_ABILITY_RULES[id].rangeTiles * tileSize
    const range = abilityUsage(player, id).range
    return isArrowAbility(id) && player.abilities?.parameters?.[id] === undefined
        ? (range / MOVEMENT_RULES.stepDistance) * tileSize
        : range
}

/** Estimate whether a compatible focus is already within attack reach. */
export function aimedAttackInReach(
    player: CharacterSnapshot,
    position: Vector2,
    id: AbilityId,
    tileSize: number = MOVEMENT_RULES.stepDistance,
    characterTarget = true
): boolean {
    const range = attackAbilityRange(player, id, tileSize)
    const dx = position.x - player.position.x
    const dy = position.y - player.position.y
    if (id === 'shot' || id === 'spark' || id === 'skeleton_strike')
        return isInAimedCorridor(dx, dy, range, id, characterTarget ? tileSize : 0)
    const zones = characterTarget && id === 'pommel_strike' ? pommelStrikeZones(player) : undefined
    if (zones) return isInAimedMeleeZones(dx, dy, zones)
    // Older snapshots can lack a derived blade range, which is not in the base definitions.
    return range <= 0 || Math.hypot(dx, dy) <= range + 1e-8
}

function isInAimedCorridor(
    dx: number,
    dy: number,
    range: number,
    id: 'shot' | 'spark' | 'skeleton_strike',
    closeRange: number
) {
    // The approach uses the facing corridor. A projectile also has a radial flight limit.
    const ahead = Math.max(Math.abs(dx), Math.abs(dy))
    const across = Math.min(Math.abs(dx), Math.abs(dy))
    const halfWidth = id === 'shot' ? SHOT_HALF_WIDTH : SPARK_HALF_WIDTH
    const inRange = id === 'skeleton_strike' ? ahead <= range : Math.hypot(dx, dy) <= range + 1e-8
    return inRange && (across <= halfWidth || (id === 'shot' && ahead <= closeRange))
}

function pommelStrikeZones(player: CharacterSnapshot) {
    const geometry = player.abilities?.parameters?.pommel_strike?.geometry
    return geometry?.kind === 'rectangles' ? geometry.zones : undefined
}

function isInAimedMeleeZones(dx: number, dy: number, zones: readonly AttackZone[]): boolean {
    // Undo the cardinal rotation the server uses when it faces a selected target.
    const vertical = Math.abs(dy) > Math.abs(dx)
    const x = vertical ? dx : dx < 0 ? dy : -dy
    const y = vertical ? Math.abs(dy) : Math.abs(dx)
    return zones.some(
        ({ minX, maxX, minY, maxY }) => x >= minX && x <= maxX && y >= minY && y <= maxY
    )
}
