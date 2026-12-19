import { CITY_PORTAL_MANA_FRACTION, MAGIC_ABILITY_RULES } from '@my-game-ratata/contracts'
import { computed } from 'vue'

import { tGame } from '@/shared/lib/i18n'

import { manaRestMultipliers, spellManaMultipliers } from '../api/constellationRules'
import { chanceFormula } from './constellationChanceFormula'
import type { DeterministicEffect } from './constellationOtherChanceDetails'

export const magicDeterministicEffects = computed(() => ({
    ...damageAndBarrierEffects(),
    ...utilitySpellEffects(),
    ...manaRankEffects(),
}))

function damageAndBarrierEffects(): Record<string, DeterministicEffect> {
    const ordinaryAttack = tGame('game.constellationFormula.magicAttackDefense')
    const round = { round: tGame('game.constellationFormula.roundNearestInteger') }

    return {
        'magic.spark_damage': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.sparkDamage'),
                    'max(1, round(R × C × A × 1.10))',
                    {
                        R: tGame('game.constellationFormula.sparkBaseRoll'),
                        C: tGame('game.constellationFormula.criticalMultiplier'),
                        A: tGame('game.constellationFormula.otherAttackModifiers'),
                        ...round,
                    }
                ),
            ],
            notes: [ordinaryAttack, tGame('game.constellationFormula.chainsCritical')],
        },
        'magic.spark_range': {
            formulas: [
                chanceFormula(tGame('game.constellationFormula.sparkRange'), 'R + W', {
                    R: tGame('game.constellationFormula.sparkBaseRange'),
                    W: tGame('game.constellationFormula.mapTileWidth'),
                }),
            ],
            notes: [tGame('game.constellationFormula.sparkGeometry')],
        },
        'magic.spark_economy': {
            formulas: [chanceFormula(tGame('game.constellationFormula.sparkCost'), '6 − 1 = 5')],
            notes: [tGame('game.constellationFormula.energyUnchanged')],
        },
        'magic.barrier_strength': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.barrierAbsorption'),
                    'min(D, M / 0.8)',
                    {
                        D: tGame('game.constellationFormula.incomingDamage'),
                        M: tGame('game.constellationFormula.currentMana'),
                    }
                ),
            ],
            notes: [tGame('game.constellationFormula.barrierBaseCost')],
        },
        'magic.barrier_duration': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.barrierDuration'),
                    '5000 + 1000 = 6000'
                ),
            ],
            notes: [tGame('game.constellationFormula.barrierCanEndEarly')],
        },
        'magic.fire_damage': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.calculatedBlastDamage'),
                    'round(B × 1.10)',
                    {
                        B: tGame('game.constellationFormula.fireBaseRoll'),
                        ...round,
                    }
                ),
            ],
            notes: [
                tGame('game.constellationFormula.blastBonus'),
                tGame('game.constellationFormula.chainsCritical'),
            ],
        },
    }
}

function utilitySpellEffects(): Record<string, DeterministicEffect> {
    return {
        'magic.chains': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.chainsChannelCost'),
                    `${MAGIC_ABILITY_RULES.chains.drainManaPerSecond} × T × K`,
                    {
                        T: tGame('game.constellationFormula.channelSeconds'),
                        K: tGame('game.constellationFormula.manaEconomyMultiplier'),
                    }
                ),
            ],
            notes: [
                tGame('game.constellationFormula.chainsCostNote'),
                tGame('game.constellationFormula.chainsCritical'),
            ],
        },
        'magic.chains_duration': {
            formulas: [chanceFormula(tGame('game.constellationFormula.maxDuration'), '10000')],
        },
        'magic.chains_party': {
            formulas: [
                chanceFormula(tGame('game.constellationFormula.chainsPartyMovement'), '100%'),
            ],
            notes: [tGame('game.constellationFormula.chainsPartyNote')],
        },
        'magic.blink': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.blinkMaxRange'),
                    `${MAGIC_ABILITY_RULES.blink.rangeTiles} × W`,
                    {
                        W: tGame('game.constellationFormula.tileWidth'),
                    }
                ),
            ],
        },
        'magic.dispel_magic': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.dispelRadius'),
                    `${MAGIC_ABILITY_RULES.dispel_magic.radiusTiles} × W`,
                    {
                        W: tGame('game.constellationFormula.tileWidth'),
                    }
                ),
            ],
        },
        'magic.city_portal': {
            formulas: [
                chanceFormula(
                    tGame('game.constellationFormula.portalCostBeforeRounding'),
                    `${CITY_PORTAL_MANA_FRACTION} × M × K`,
                    {
                        M: tGame('game.constellationFormula.casterMaxMana'),
                        K: tGame('game.constellationFormula.manaEconomyMultiplier'),
                    }
                ),
            ],
            notes: [tGame('game.constellationFormula.portalCostNote')],
        },
    }
}

function manaRankEffects(): Record<string, DeterministicEffect> {
    return Object.fromEntries(
        [1, 2, 3].flatMap((rank) => [
            [
                `magic.spell_economy${rank}`,
                {
                    formulas: [
                        chanceFormula(
                            tGame('game.constellationFormula.spellManaMultiplier'),
                            String(spellManaMultipliers[rank])
                        ),
                    ],
                    notes: [tGame('game.constellationFormula.spellManaMultiplierNote')],
                },
            ],
            [
                `magic.mana_rest${rank}`,
                {
                    formulas: [
                        chanceFormula(
                            tGame('game.constellationFormula.restManaMultiplier'),
                            String(manaRestMultipliers[rank])
                        ),
                    ],
                    notes: [tGame('game.constellationFormula.restManaMultiplierNote')],
                },
            ],
        ])
    )
}
