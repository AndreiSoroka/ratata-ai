import {
    type AbilityId,
    type AttackAbilityId,
    type CharacterAutoAction,
    type CharacterSnapshot,
    type ClientMessage,
    type EdibleItemId,
    isArrowAbility,
    isAshRiteId,
    isAttackAbility,
    isPrayerAction,
    type ItemInstanceSnapshot,
    type PartyMemberSnapshot,
    type PrayerActionId,
    type WorldCombatTarget,
    type WorldGraveSnapshot,
} from '@my-game-ratata/contracts'
import type { ComputedRef, Ref } from 'vue'

import { ashHotbarCommand, ashHotbarReason } from '@/game/ui/ashActions'
import { tGame } from '@/shared/lib/i18n'

import type { PrayerPreviewHighlight } from '../../../game/runtime/prayerPreviewPresentation'
import {
    activateBasicAttack,
    basicAttackUnavailable,
    basicEquipmentReason,
    projectileEquipmentReason,
} from './basicHotbar'
import {
    activateGuard,
    bladeAbilityUnavailable,
    guardActive,
    guardBlocksBinding,
} from './bladeHotbar'
import type { HotbarBinding } from './hotbarBindings'
import { focusedCombatAddress } from './hotbarCombatTarget'
import type { createGestures } from './hotbarGestures'
import {
    canRequestHotbarPrayer,
    focusedRevival,
    hotbarPrayerCommand,
    hotbarPrayerTargeting,
} from './hotbarPrayer'
import { activateMagic, magicUnavailable } from './magicHotbar'

export interface HotbarProps {
    player: CharacterSnapshot
    target?: CharacterSnapshot
    prayerFocusId?: string
    prayerFocusGrave?: WorldCombatTarget
    partyMembers?: readonly PartyMemberSnapshot[]
    grave?: WorldGraveSnapshot
    approachGrave?: boolean
    graves?: WorldGraveSnapshot[]
    focusKey?: string
    tileSize?: number
    acquireAttackTarget?: () => string | undefined
    canReachGrave?: (grave: WorldGraveSnapshot) => boolean
    characters: CharacterSnapshot[]
    canReach?: (target: CharacterSnapshot) => boolean
    blocked: boolean
    stunned?: boolean
    realTime?: number
}
export interface HotbarEmit {
    (event: 'command', command: ClientMessage): void
    (event: 'cancel'): void
    (event: 'plant'): void
    (event: 'previewChange', preview: PrayerPreviewHighlight | undefined): void
    (event: 'restoreAttackSelection', key: string, manual?: boolean): void
}
export function bindingUnavailable(
    binding: HotbarBinding | null,
    props: HotbarProps,
    itemReason: string | undefined,
    prayerReason: string | undefined,
    cooldown: number
): string | undefined {
    if (!binding) return undefined
    if (guardBlocksBinding(binding, props)) return tGame('game.world.firstLeaveDefensiveStance')
    if (binding.kind === 'item') return itemReason
    if (binding.kind === 'attack') return basicAttackUnavailable(props, cooldown)
    if (isPrayerAction(binding.id)) return prayerReason
    return abilityUnavailable(binding.id, props, cooldown)
}
function abilityUnavailable(
    id: Exclude<AbilityId, PrayerActionId>,
    props: HotbarProps,
    cooldown: number
): string | undefined {
    if (guardActive(id, props)) return undefined
    const blocked =
        bladeAbilityUnavailable(id, props) ??
        projectileEquipmentReason(id, props) ??
        magicUnavailable(id, props)
    if (blocked) return blocked
    if (isArrowAbility(id) && props.player.movement?.dashing)
        return tGame('game.world.finishDashing')
    if (cooldown > 0) return tGame('game.world.abilityOnCooldown')
    return (
        abilityResourceReason(id, props) ??
        (isAshRiteId(id) ? ashHotbarReason(id, props.player, props.target) : undefined)
    )
}
function abilityResourceReason(
    id: Exclude<AbilityId, PrayerActionId>,
    props: HotbarProps
): string | undefined {
    const check = props.player.resourceChecks?.abilities[id]
    if (check === 'mana') return tGame('game.world.notEnoughMana')
    if (check === 'energy') return tGame('game.world.insufficientEnergy')
    return check === 'ready' ? undefined : tGame('game.world.unavailableNow')
}
function queuedAbility(
    props: HotbarProps,
    abilityId: AttackAbilityId
): Extract<CharacterAutoAction, { kind: 'ability'; once: true }> | undefined {
    const address = focusedCombatAddress(props, abilityId)
    if (address?.targetId !== undefined)
        return { kind: 'ability', abilityId, targetId: address.targetId, once: true }
    if (address?.target && abilityId !== 'sniper_shot')
        return { kind: 'ability', abilityId, target: address.target, once: true }
}
interface ActionState {
    bindings: Ref<(HotbarBinding | null)[]>
    firstFood: (id: EdibleItemId) => ItemInstanceSnapshot | undefined
    known: ComputedRef<NonNullable<CharacterSnapshot['abilities']>['known']>
}
export function createActivator(
    props: HotbarProps,
    emit: HotbarEmit,
    state: ActionState,
    gestures: ReturnType<typeof createGestures>,
    unavailable: (binding: HotbarBinding | null) => string | undefined
) {
    const { bindings, firstFood, known } = state
    function activateKnownAbility(
        binding: Extract<HotbarBinding, { kind: 'ability' }>,
        index: number
    ): void {
        if (!known.value.includes(binding.id)) return
        if (isAshRiteId(binding.id)) {
            const command = ashHotbarCommand(binding.id, props.target)
            if (command && !unavailable(binding)) emit('command', command)
            return
        }
        if (isPrayerAction(binding.id)) {
            const action = {
                kind: 'prayer',
                abilityId: binding.id,
                targeting: hotbarPrayerTargeting(binding.id, props),
            } as const
            const revival = focusedRevival(binding.id, props)
            if (revival) {
                if (revival.disabled) return
                emit('command', revival.command)
            } else if (canRequestHotbarPrayer(props.player, binding.id))
                emit('command', hotbarPrayerCommand(action))
            gestures.remember(index, action)
            return
        }
        const once = isAttackAbility(binding.id) ? queuedAbility(props, binding.id) : undefined
        if (once) {
            const { once: _once, ...repeat } = once
            emit('command', { type: 'auto_action', action: once })
            gestures.markAttackPending(once)
            gestures.remember(index, repeat)
            return
        }
        if (!unavailable(binding)) emit('command', { type: 'use_ability', abilityId: binding.id })
        gestures.remember(index, { kind: 'ability', abilityId: binding.id })
    }
    return function activate(index: number): void {
        const binding = actionableBinding(bindings.value[index], props)
        if (!binding) return
        if (activatePlanting(binding, emit, gestures)) return
        if (activateGuard(binding, known.value, unavailable, gestures, emit)) return
        if (activateMagic(binding, props, known.value, unavailable, gestures, emit)) return
        if (binding.kind === 'attack') {
            if (gestures.weakAttackAvailable(index)) {
                emit('command', { type: 'weak_auto_attack' })
                return
            }
            activateBasicAttack(props, emit, gestures, index, focusedCombatAddress(props))
            return
        }
        if (gestures.repeat(index, binding)) return
        if (binding.kind === 'item') {
            if (binding.id !== 'sapling' && !unavailable(binding)) {
                const item = firstFood(binding.id)
                if (item) activateFood(item, emit, gestures, index)
            }
            return
        }
        activateKnownAbility(binding, index)
    }
}
function activatePlanting(
    binding: HotbarBinding,
    emit: HotbarEmit,
    gestures: ReturnType<typeof createGestures>
): boolean {
    if (binding.kind !== 'item' || binding.id !== 'sapling') return false
    gestures.reset()
    emit('cancel')
    emit('plant')
    return true
}
function actionableBinding(
    binding: HotbarBinding | null | undefined,
    props: HotbarProps
): HotbarBinding | undefined {
    return binding && canAct(props, binding) ? binding : undefined
}
function canAct(props: HotbarProps, binding: HotbarBinding): boolean {
    if (binding.kind === 'attack' && basicEquipmentReason(props)) return false
    if (
        binding.kind === 'ability' &&
        !isPrayerAction(binding.id) &&
        !guardActive(binding.id, props) &&
        (projectileEquipmentReason(binding.id, props) || bladeAbilityUnavailable(binding.id, props))
    )
        return false
    return (
        !props.blocked &&
        !props.stunned &&
        props.player.alive &&
        props.player.cooldowns.stunMsLeft <= 0 &&
        !guardBlocksBinding(binding, props)
    )
}
function activateFood(
    item: ItemInstanceSnapshot,
    emit: HotbarEmit,
    gestures: ReturnType<typeof createGestures>,
    index: number
): void {
    if (!gestures.consumeFood(index)) return
    emit('cancel')
    emit('command', { type: 'inventory_action', action: 'eat', itemInstanceId: item.instanceId })
    gestures.rememberFood(index)
}
