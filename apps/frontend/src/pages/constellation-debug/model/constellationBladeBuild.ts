import {
    type BladeAbilityId,
    HUMAN_MELEE_RULES,
    resolveBladeDefense,
    resolveBladeTechnique,
} from '@my-game-ratata/contracts'

import { formatGameNumber, tGame } from '@/shared/lib/i18n'

import type { resolveConstellationBonuses } from '../api/constellationRules'
import type { ConstellationBuildSummary } from './constellationBuildSummary'

type Bonuses = ReturnType<typeof resolveConstellationBonuses>
const number = (value: number) => formatGameNumber(value, { maximumFractionDigits: 3 })
const row = (label: string, value: string | number) => ({ label, value: String(value) })

/** E is paid and rounded once by the ordinary strike; the shared resolver applies the technique once. */
export function describeBladeActionBuild(
    id: BladeAbilityId,
    b: Bonuses
): ConstellationBuildSummary {
    const energy = Math.ceil(HUMAN_MELEE_RULES.energy * b.swordEnergyMultiplier)
    const action = resolveBladeTechnique(id, b, energy, 1)
    if (id === 'defensive_stance') return guardBuild(b)
    return {
        rows: [
            row(tGame('game.constellationBlade.basicEnergy'), energy),
            row(tGame('game.constellationBlade.techniqueEnergy'), action.energy),
            row(tGame('game.constellationBlade.techniqueCycle'), action.cycleMs),
            row(tGame('game.constellationBlade.techniqueWindup'), action.windupMs),
            row(tGame('game.constellationBlade.techniqueMovement'), action.movementMs),
            row(tGame('game.constellationBlade.techniqueCooldown'), action.cooldownMs),
            row(
                tGame('game.constellationBlade.techniqueDamage'),
                `×${number(b.swordDamageMultiplier * action.damageMultiplier)}`
            ),
            row(tGame('game.constellationBlade.techniqueRadius'), number(action.radius)),
            ...(action.angleDegrees === undefined
                ? []
                : [
                      row(
                          tGame('game.constellationBlade.techniqueAngle'),
                          `${action.angleDegrees}°`
                      ),
                  ]),
            ...(action.lungeDistance === undefined
                ? []
                : [
                      row(
                          tGame('game.constellationBlade.techniqueLunge'),
                          number(action.lungeDistance)
                      ),
                  ]),
            ...(action.stunMs === undefined
                ? []
                : [row(tGame('game.constellationBlade.techniqueStun'), action.stunMs)]),
            row(tGame('game.constellationBlade.targetEnergyLoss'), action.targetEnergyDrain),
        ],
        effects: [
            tGame('game.constellationBlade.basicReach'),
            tGame('game.constellationBlade.damageRounding'),
            ...(action.movementFraction === undefined
                ? []
                : [
                      tGame('game.constellationBlade.movementAfterHit', {
                          duration: action.movementMs,
                          speed: number(action.movementFraction * 100),
                      }),
                  ]),
        ],
    }
}

function guardBuild(b: Bonuses): ConstellationBuildSummary {
    const defense = resolveBladeDefense(b)
    const percent = (value: number) => `${number(value * 100)}%`
    return {
        rows: [
            row(tGame('game.constellationBlade.meleeReduction'), percent(defense.meleeReduction)),
            row(tGame('game.constellationBlade.rangedReduction'), percent(defense.rangedReduction)),
            row(tGame('game.constellationBlade.meleeParry'), percent(defense.meleeParryChance)),
            row(tGame('game.constellationBlade.rangedParry'), percent(defense.rangedParryChance)),
            row(tGame('game.constellationBlade.guardHitEnergy'), defense.hitEnergy),
            row(tGame('game.constellationBlade.guardParryEnergy'), defense.parryEnergy),
            row(tGame('game.constellationBlade.guardReentry'), defense.reentryMs),
        ],
        effects: [tGame('game.constellationBlade.guardRestrictions')],
    }
}
