import { HUMAN_MELEE_RULES, isBladeAbility, resolveBladeDefense } from '@my-game-ratata/contracts'

import { formatGameNumber, gameLocale, tGame } from '@/shared/lib/i18n'

import {
    authoredEffectRow,
    bladeTechniqueCardResults,
    type ConstellationStar,
    resolveConstellationBonuses,
} from '../api/constellationRules'
import { chanceFormula, withChanceFormulas } from './constellationChanceFormula'
import type { ConstellationEffectChance } from './constellationChanceTypes'

type Bonuses = ReturnType<typeof resolveConstellationBonuses>
const chancePercent = (value: number) =>
    `${formatGameNumber(value * 100, { maximumFractionDigits: 2 })}%`

function contactVariables() {
    return {
        D: tGame('game.constellationBlade.contactDodge'),
        P: tGame('game.constellationBlade.contactParry'),
        C: tGame('game.constellationBlade.contactCrit'),
    }
}

function resultNotes(node: ConstellationStar): string[] {
    const results = node.results ?? []
    if (gameLocale.value === 'ru') return [...results]
    if (isBladeAbility(node.activationAbilityId)) {
        return bladeTechniqueCardResults(
            node.activationAbilityId,
            resolveConstellationBonuses(new Set())
        ).map(([, english]) => english)
    }
    return results.map((text) => authoredEffectRow(node, text)[1])
}

/** These examples explain current Blade rules; card disclosure is still projected independently. */
export function describeBladeEffectChance(
    node: ConstellationStar,
    active?: ReadonlySet<string>
): ConstellationEffectChance | undefined {
    if (node.constellationId !== 'blade' || !node.id.startsWith('blade.')) return undefined
    const learned = active ?? new Set(['blade.root', node.id])
    const bonuses = resolveConstellationBonuses(learned)
    if (node.id.startsWith('blade.stun')) return stunChance(bonuses)
    if (
        ['blade.dodge', 'blade.dodge2', 'blade.arrow_deflect', 'blade.defensive_stance'].includes(
            node.id
        )
    )
        return parryChance(node.id, bonuses)
    if (node.id === 'blade.counterattack') return counterChance()
    if (node.id === 'blade.critical' || node.id === 'blade.critical2') return critical(bonuses)
    if (node.effectType === 'active') return attackChance(node)
    return withChanceFormulas(
        {
            deterministic: true,
            summary: tGame('game.constellationBlade.passiveSummary'),
            examples: [],
            notes: [...resultNotes(node), tGame('game.constellationBlade.passiveNote')],
        },
        [
            chanceFormula(tGame('game.constellationBlade.passiveFormula'), '100 × I', {
                I: tGame('game.constellationBlade.passiveCondition'),
            }),
        ]
    )
}

function attackChance(node: ConstellationStar): ConstellationEffectChance {
    return withChanceFormulas(
        {
            summary: tGame('game.constellationBlade.attackSummary'),
            examples: [
                {
                    label: tGame('game.constellationBlade.attackExample'),
                    value: tGame('game.constellationBlade.attackExampleValue'),
                },
            ],
            notes: [
                ...resultNotes(node),
                tGame('game.constellationBlade.attackNote'),
                tGame('game.constellationFormula.chainsCritical'),
            ],
        },
        [
            chanceFormula(
                tGame('game.constellationBlade.attackHitFormula'),
                '100 − min(95, D + P)',
                {
                    D: tGame('game.constellationBlade.contactDodge'),
                    P: tGame('game.constellationBlade.contactParry'),
                }
            ),
            chanceFormula(
                tGame('game.constellationBlade.criticalContactFormula'),
                '(1 − min(95, D + P) / 100) × C',
                contactVariables()
            ),
        ]
    )
}
function critical(b: Bonuses): ConstellationEffectChance {
    return withChanceFormulas(
        {
            deterministic: true,
            summary: tGame('game.constellationBlade.criticalSummary'),
            examples: [
                {
                    label: tGame('game.constellationBlade.criticalExample'),
                    value: chancePercent(
                        Math.min(0.95, HUMAN_MELEE_RULES.critChance + b.swordCritBonus)
                    ),
                },
            ],
            notes: [
                tGame('game.constellationBlade.criticalNote'),
                tGame('game.constellationFormula.chainsCritical'),
            ],
        },
        [
            chanceFormula(tGame('game.constellationBlade.criticalFormula'), 'min(95, C + B)', {
                C: tGame('game.constellationBlade.criticalBase'),
                B: tGame('game.constellationBlade.criticalBonus'),
            }),
            chanceFormula(
                tGame('game.constellationBlade.criticalContactFormula'),
                '(1 − min(95, D + P) / 100) × C',
                contactVariables()
            ),
        ]
    )
}
function parryChance(id: string, b: Bonuses): ConstellationEffectChance {
    const guard = resolveBladeDefense(b)
    const chance =
        id === 'blade.arrow_deflect'
            ? guard.rangedParryChance
            : id === 'blade.defensive_stance'
              ? guard.meleeParryChance
              : b.bladeParryChance
    return withChanceFormulas(
        {
            summary: tGame('game.constellationBlade.parrySummary'),
            examples: [
                {
                    label: tGame('game.constellationBlade.parryExample'),
                    value: chancePercent(chance),
                },
            ],
            notes: [
                tGame('game.constellationBlade.parryWeaponNote'),
                tGame('game.constellationBlade.parryEnergyNote'),
                tGame('game.constellationBlade.parryDefenseNote'),
            ],
        },
        [
            chanceFormula(tGame('game.constellationBlade.parryFormula'), 'min(P, max(0, 95 − D))', {
                P: tGame('game.constellationBlade.parryRawChance'),
                D: tGame('game.constellationBlade.contactDodge'),
            }),
        ]
    )
}
function stunChance(b: Bonuses): ConstellationEffectChance {
    return withChanceFormulas(
        {
            summary: tGame('game.constellationBlade.stunSummary'),
            examples: [
                {
                    label: tGame('game.constellationBlade.stunExample'),
                    value: chancePercent(b.bladeStunChance),
                },
            ],
            notes: [
                tGame('game.constellationBlade.stunRankNote'),
                tGame('game.constellationBlade.stunEligibilityNote'),
            ],
        },
        [
            chanceFormula(tGame('game.constellationBlade.stunFormula'), '100 × S × I', {
                S: tGame('game.constellationBlade.stunRawChance'),
                I: tGame('game.constellationBlade.stunCondition'),
            }),
        ]
    )
}
function counterChance(): ConstellationEffectChance {
    return withChanceFormulas(
        {
            deterministic: true,
            summary: tGame('game.constellationBlade.counterSummary'),
            examples: [],
            notes: [
                tGame('game.constellationBlade.counterCostNote'),
                tGame('game.constellationBlade.counterEligibilityNote'),
            ],
        },
        [
            chanceFormula(tGame('game.constellationBlade.counterFormula'), '100 × I', {
                I: tGame('game.constellationBlade.counterCondition'),
            }),
        ]
    )
}
