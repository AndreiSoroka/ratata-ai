import {
    ABILITY_DEFINITIONS,
    type AbilityId,
    CITY_PORTAL_MANA_FRACTION,
    isArrowAbility,
    isBladeAbility,
    isFireSpell,
    MAGIC_ABILITY_RULES,
} from '@my-game-ratata/contracts'

import { formatGameNumber, tGame } from '@/shared/lib/i18n'

import {
    fullConstellationCatalog,
    resolveConstellationBonuses,
    resolveConstellationCardEffects,
} from '../api/constellationRules'
import { describeArrowActionBuild } from './constellationArrowBuild'
import { describeBladeActionBuild } from './constellationBladeBuild'
import { constellationDistance } from './constellationDistance'
import { describePassiveConstellationBuild } from './constellationPassiveBuild'

export interface ConstellationBuildSummary {
    name?: string
    effectType?: 'active' | 'passive'
    activationAbilityId?: AbilityId
    available?: boolean
    rows: Array<{ label: string; value: string }>
    effects?: string[]
}
export interface ConstellationBuildOptions {
    runicCharged?: boolean
    tileWidth?: number
}
type Bonuses = ReturnType<typeof resolveConstellationBonuses>
const number = (value: number) => formatGameNumber(value, { maximumFractionDigits: 5 })
const multiplier = (value: number) => `×${number(value)}`
const row = (label: string, value: string | number) => ({ label, value: String(value) })

/** A passive owns its contribution; an active action owns its complete learned build. */
export function describeConstellationBuild(
    nodeId: string,
    activeIds: ReadonlySet<string>,
    options: ConstellationBuildOptions = {}
): ConstellationBuildSummary {
    const node = fullConstellationCatalog.find(
        (entry) => entry.id === (nodeId.includes('.') ? nodeId : `${nodeId}.root`)
    )
    if (node === undefined || node.constellationId.startsWith('prayer')) return { rows: [] }
    const available = activeIds.has(node.id)
    const metadata = {
        name: node.name,
        effectType: node.effectType,
        activationAbilityId: node.activationAbilityId,
        available,
    }
    if (node.effectType === 'passive')
        return { ...metadata, ...describePassiveConstellationBuild(node) }
    if (!available) return { ...metadata, rows: [] }
    const bonuses = resolveConstellationBonuses(activeIds)
    const result = activeResult(node.activationAbilityId, activeIds, bonuses, options)
    return { ...metadata, ...result }
}
function activeResult(
    ability: AbilityId | undefined,
    activeIds: ReadonlySet<string>,
    bonuses: Bonuses,
    options: ConstellationBuildOptions
): ConstellationBuildSummary {
    if (isBladeAbility(ability)) return describeBladeActionBuild(ability, bonuses)
    if (isArrowAbility(ability))
        return describeArrowActionBuild(ability, activeIds, bonuses, options)
    if (ability !== undefined && isFireSpell(ability))
        return fireball(ability, activeIds, bonuses, options)
    if (
        ability === 'chains' ||
        ability === 'blink' ||
        ability === 'dispel_magic' ||
        ability === 'city_portal'
    )
        return utilitySpell(ability, activeIds, bonuses)
    throw new Error(`Missing active result: ${ability}`)
}

function fireball(
    ability: 'fireball' | 'greater_fireball',
    active: ReadonlySet<string>,
    bonuses: Bonuses,
    options: ConstellationBuildOptions
): ConstellationBuildSummary {
    const definition = ABILITY_DEFINITIONS[ability]
    const name = tGame(
        ability === 'greater_fireball'
            ? 'game.constellationFormula.greaterFireballName'
            : 'game.constellationFormula.fireboltName'
    )
    const baseDamage = definition.damage!
    const maxDamage = definition.maxDamage ?? baseDamage
    const damage = (value: number) => Math.round(value * bonuses.fireDamageMultiplier)
    return {
        rows: [
            row(
                tGame('game.constellationFormula.spellDamage', { name }),
                `${damage(baseDamage)}–${damage(maxDamage)} HP`
            ),
            row(
                tGame('game.constellationFormula.spellDamageMultiplier', { name }),
                multiplier(bonuses.fireDamageMultiplier)
            ),
            row(
                tGame('game.constellationFormula.spellRange', { name }),
                constellationDistance(definition.range, 0, options.tileWidth)
            ),
            row(
                tGame('game.constellationFormula.blastRadius'),
                MAGIC_ABILITY_RULES[ability].radiusTiles
            ),
            row(tGame('game.constellationFormula.spellCost'), spellCost(definition.mana, bonuses)),
            row(tGame('game.constellationFormula.spellWindup'), definition.windupMs),
            row(tGame('game.constellationFormula.spellCooldown'), definition.cooldownMs),
        ],
        effects: [
            tGame('game.constellationFormula.spellDamageDefense'),
            ...(active.has('magic.runic_echo')
                ? [tGame('game.constellationFormula.runicEchoCharge')]
                : []),
        ],
    }
}
function utilitySpell(
    ability: 'chains' | 'blink' | 'dispel_magic' | 'city_portal',
    active: ReadonlySet<string>,
    bonuses: Bonuses
): ConstellationBuildSummary {
    const definition = ABILITY_DEFINITIONS[ability]
    return {
        rows: [
            ability === 'city_portal'
                ? row(
                      tGame('game.constellationFormula.manaFractionCost'),
                      number(CITY_PORTAL_MANA_FRACTION * bonuses.spellManaMultiplier * 100)
                  )
                : row(
                      tGame('game.constellationFormula.castCost'),
                      spellCost(definition.mana, bonuses)
                  ),
            row(tGame('game.constellationFormula.spellCooldown'), definition.cooldownMs),
        ],
        effects: resolveConstellationCardEffects(`magic.${ability}`, active),
    }
}

function spellCost(base: number, bonuses: Bonuses): number {
    return Math.ceil(base * bonuses.spellManaMultiplier - 1e-10)
}
