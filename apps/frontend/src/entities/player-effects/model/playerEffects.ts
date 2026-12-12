import type {
    AshExhaustionRank,
    BladeComboSnapshot,
    CharacterSnapshot,
    PrayerAuraEffectId,
} from '@my-game-ratata/contracts'

export type PlayerEffectKind =
    | PrayerAuraEffectId
    | 'stun'
    | 'barrier'
    | 'baked-satiety'
    | 'water-fullness'
    | 'chains'
    | 'ash-exhaustion'
    | 'herb_poison'
    | 'herb_burden'
    | 'defensive-stance'
    | 'blade-combo'
    | 'sneaking'
    | 'dashing'
    | 'road-prayer-dash'
    | 'theft-cooldown'
    | 'wanted'
    | 'blacklisted'

export interface PlayerEffect {
    kind: PlayerEffectKind
    remainingMs?: number
    stacks?: number
    stackLimit?: number
    rank?: AshExhaustionRank
}

export interface PlayerEffectsSnapshot extends Pick<
    CharacterSnapshot,
    | 'alive'
    | 'ashExhaustion'
    | 'bakedSatietyUntil'
    | 'combat'
    | 'herbPoison'
    | 'pondPoisonUntil'
    | 'prayerAuraEffects'
    | 'waterFullnessUntil'
> {
    abilities?: Pick<NonNullable<CharacterSnapshot['abilities']>, 'barrier' | 'rootedUntil'>
    cooldowns: Pick<CharacterSnapshot['cooldowns'], 'stunMsLeft'>
    movement?: Pick<
        NonNullable<CharacterSnapshot['movement']>,
        'mode' | 'dashing' | 'roadPrayerDashDiscountMsLeft'
    >
    theft?: Pick<
        NonNullable<CharacterSnapshot['theft']>,
        'cooldownMsLeft' | 'wantedMsLeft' | 'blacklisted'
    >
}

export function projectPlayerEffects(
    character: PlayerEffectsSnapshot,
    serverTime?: number
): PlayerEffect[] {
    const effects = character.alive ? livingEffects(character, serverTime) : []
    const theft = character.theft
    appendTimed(effects, 'theft-cooldown', theft?.cooldownMsLeft)
    appendTimed(effects, 'wanted', theft?.wantedMsLeft)
    if (theft?.blacklisted) effects.push({ kind: 'blacklisted' })
    return effects
}

function livingEffects(
    character: PlayerEffectsSnapshot,
    serverTime: number | undefined
): PlayerEffect[] {
    const {
        abilities,
        ashExhaustion,
        bakedSatietyUntil,
        combat,
        cooldowns,
        herbPoison,
        movement,
        pondPoisonUntil,
        prayerAuraEffects,
        waterFullnessUntil,
    } = character
    const effects: PlayerEffect[] = []
    appendTimed(effects, 'stun', cooldowns.stunMsLeft)
    appendTimed(effects, 'barrier', remainingUntil(abilities?.barrier?.expiresAt, serverTime))
    appendTimed(effects, 'chains', remainingUntil(abilities?.rootedUntil, serverTime))
    appendPoisonEffects(effects, herbPoison, pondPoisonUntil, serverTime)
    appendTimed(effects, 'baked-satiety', remainingUntil(bakedSatietyUntil, serverTime))
    appendTimed(effects, 'water-fullness', remainingUntil(waterFullnessUntil, serverTime))
    const exhaustionRemaining = remainingUntil(ashExhaustion?.expiresAt, serverTime)
    if (ashExhaustion && exhaustionRemaining > 0) {
        effects.push({
            kind: 'ash-exhaustion',
            rank: ashExhaustion.rank,
            remainingMs: exhaustionRemaining,
        })
    }
    if (combat?.defensiveStance) effects.push({ kind: 'defensive-stance' })

    appendBladeCombo(effects, combat?.combo, serverTime)
    appendMovementEffects(effects, movement)
    for (const kind of prayerAuraEffects ?? []) effects.push({ kind })
    return effects
}

function appendPoisonEffects(
    effects: PlayerEffect[],
    herbPoison: PlayerEffectsSnapshot['herbPoison'],
    pondPoisonUntil: number | undefined,
    serverTime: number | undefined
): void {
    const expiresAt = Math.max(herbPoison?.expiresAt ?? 0, pondPoisonUntil ?? 0)
    appendTimed(effects, 'herb_poison', remainingUntil(expiresAt, serverTime))
    if (herbPoison?.burden === true) effects.push({ kind: 'herb_burden' })
}

function appendMovementEffects(
    effects: PlayerEffect[],
    movement: PlayerEffectsSnapshot['movement']
): void {
    if (movement === undefined) return
    if (movement.mode === 'sneaking') effects.push({ kind: 'sneaking' })
    if (movement.dashing) effects.push({ kind: 'dashing' })
    appendTimed(effects, 'road-prayer-dash', movement.roadPrayerDashDiscountMsLeft)
}

function appendBladeCombo(
    effects: PlayerEffect[],
    combo: BladeComboSnapshot | undefined,
    serverTime: number | undefined
): void {
    if (combo === undefined) return
    const remainingMs = remainingUntil(combo.expiresAt, serverTime)
    if (remainingMs <= 0) return
    effects.push({
        kind: 'blade-combo',
        remainingMs,
        stacks: combo.stacks,
        stackLimit: combo.limit,
    })
}

function appendTimed(
    effects: PlayerEffect[],
    kind: PlayerEffectKind,
    remainingMs: number | undefined
): void {
    if (remainingMs !== undefined && remainingMs > 0) effects.push({ kind, remainingMs })
}

function remainingUntil(expiresAt: number | undefined, serverTime: number | undefined): number {
    return expiresAt === undefined || serverTime === undefined ? 0 : expiresAt - serverTime
}
