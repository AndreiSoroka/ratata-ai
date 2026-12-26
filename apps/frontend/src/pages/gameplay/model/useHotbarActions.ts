import {
    type CharacterSnapshot,
    isArrowAbility,
    isPrayerAction,
    type PrayerActionId,
    previewPrayerFromSnapshots,
} from '@my-game-ratata/contracts'
import { computed, type ComputedRef, onBeforeUnmount, watch } from 'vue'

import { tGame } from '@/shared/lib/i18n'

import { createPrayerPreviewHighlight } from '../../../game/runtime/prayerPreviewPresentation'
import { relation } from '../../../game/ui/combatTargeting'
import { preferredPrayer } from '../../../game/ui/prayerSelection'
import {
    bindingUnavailable,
    createActivator,
    type HotbarEmit,
    type HotbarProps,
} from './hotbarActions'
import { isOneShotAttack } from './hotbarAttackRequests'
import { type HotbarBinding, prayerDescription, prayerPreviewUnavailable } from './hotbarBindings'
import { useHotbarFood } from './hotbarFood'
import { createGestures } from './hotbarGestures'
import { focusedRevival, hotbarPrayerTargeting, isTriagePrayer } from './hotbarPrayer'
import { actionTooltip, bindingLabel } from './hotbarPresentation'
import { useSavedHotbarBindings } from './hotbarSession'

export function useHotbarActions(props: HotbarProps, emit: HotbarEmit) {
    const { bindings, identity } = useSavedHotbarBindings(() => props.player)
    const food = useHotbarFood(props)
    const saplings = computed(() =>
        props.player.inventory
            .filter((item) => item.itemId === 'sapling')
            .reduce((sum, item) => sum + (item.quantity ?? 1), 0)
    )
    const known = computed(() => props.player.abilities?.known ?? [])
    const boundPrayers = computed(() => [
        ...new Set(
            bindings.value.flatMap((binding) =>
                binding?.kind === 'ability' && isPrayerAction(binding.id) ? [binding.id] : []
            )
        ),
    ])
    const selectedPrayer = computed(
        () => preferredPrayer(props.player, boundPrayers.value) ?? boundPrayers.value[0] ?? 'pray'
    )
    const previewFor = (abilityId: PrayerActionId) => prayerPreview(props, abilityId)
    const gestures = createGestures(props, emit, () => bindings.value)
    const displayPreview = (abilityId: PrayerActionId) =>
        prayerPreview(props, abilityId, abilityId === gestures.triageAbility())
    const preview = computed(() => displayPreview(gestures.triageAbility() ?? selectedPrayer.value))
    watchPrayerHighlight(props, emit, boundPrayers, preview)
    watch(identity, () => gestures.reset())
    watchGestureChanges(props, gestures)
    const cooldown = (binding: HotbarBinding | null) => bindingCooldown(binding, props)
    const unavailable = (binding: HotbarBinding | null) =>
        bindingUnavailable(
            binding,
            props,
            food.unavailable(binding),
            binding?.kind === 'ability' && isPrayerAction(binding.id)
                ? prayerPreviewUnavailable(previewFor(binding.id))
                : undefined,
            cooldown(binding)
        )
    const state = { bindings, firstFood: food.first, known }
    const activate = createActivator(props, emit, state, gestures, unavailable)
    const active = activeBindingCheck(props, gestures)
    const waitingSlot = computed(gestures.weakAttackShortcut)
    const waiting = computed(() => controlWaitingLabel(props.player, waitingSlot.value))
    return {
        bindings,
        identity,
        foodTypes: food.types,
        foodCount: food.count,
        saplings,
        known,
        label: (binding: HotbarBinding | null) => bindingLabel(binding, props.player),
        cooldown,
        unavailable,
        tooltip: (binding: HotbarBinding | null) =>
            binding?.kind === 'ability' && isPrayerAction(binding.id)
                ? prayerDescription(
                      displayPreview(binding.id),
                      props.characters,
                      props.player,
                      props.grave
                  )
                : actionTooltip(binding, props),
        activate,
        active,
        waiting,
        waitingSlot,
        ...selectionGestures(gestures),
    }
}

function selectionGestures(gestures: ReturnType<typeof createGestures>) {
    return {
        resetGesture: gestures.reset,
        resetSelectionGesture: gestures.resetSelection,
        hasTriageRepeat: () => gestures.triageAbility() !== undefined,
        hasPendingAttack: gestures.hasPendingAttack,
        keepAttackSelection: gestures.keepAttackSelection,
        retargetAttack: gestures.retargetAttack,
        loseAttackRetarget: gestures.loseAttackRetarget,
        rejectAttackRetarget: gestures.rejectAttackRetarget,
        rejectAbilityAction: gestures.rejectAbilityAction,
    }
}

function bindingCooldown(binding: HotbarBinding | null, { player }: HotbarProps): number {
    if (binding?.kind === 'attack') return player.cooldowns.attackMsLeft
    if (binding?.kind !== 'ability') return 0
    const personal = player.abilities?.cooldowns[binding.id] ?? 0
    return isArrowAbility(binding.id) ? Math.max(personal, player.cooldowns.attackMsLeft) : personal
}
function controlWaitingLabel(
    { control, resourceChecks }: CharacterSnapshot,
    weakAttackShortcut: number | undefined
): string | undefined {
    if (control?.mode !== 'action') return undefined
    const { action } = control
    const waiting = control.waiting ?? ''
    if (weakAttackShortcut !== undefined)
        return tGame('game.world.weakAttackWhileWaiting', { number: weakAttackShortcut })
    const waitsForMana =
        action?.kind === 'ability' && resourceChecks?.abilities[action.abilityId] === 'mana'
    if (isOneShotAttack(action))
        return {
            cooldown: tGame('game.world.waitingAttack'),
            resources: tGame(waitsForMana ? 'game.world.waitingMana' : 'game.world.waitingEnergy'),
            range: tGame('game.world.approachingTarget'),
            target: undefined,
            action: tGame('game.world.waitingAction'),
            '': tGame('game.world.preparingStrike'),
        }[waiting]
    return {
        cooldown: tGame('game.world.repeatWaitingCooldown'),
        resources:
            waitsForMana || isTriagePrayer(action)
                ? tGame('game.world.prayerWaitingMana')
                : tGame('game.world.repeatWaitingEnergy'),
        range: tGame('game.world.repeatApproach'),
        target: tGame('game.world.prayerWaitingTarget'),
        action: undefined,
        '': undefined,
    }[waiting]
}
function prayerPreview(props: HotbarProps, abilityId: PrayerActionId, automatic = false) {
    const graves = props.graves ?? (props.grave ? [props.grave] : undefined)
    const { preferredTargetId, preferredGrave } = hotbarPrayerTargeting(abilityId, props)
    const revival = automatic ? undefined : focusedRevival(abilityId, props)
    const preview = previewPrayerFromSnapshots(props.player, props.characters, preferredTargetId, {
        abilityId,
        triage: !revival,
        automatic,
        preferredGrave,
        partyMembers: props.partyMembers,
        canReach: props.canReach,
        graves,
        canReachGrave: props.canReachGrave,
        canAid: (target) => relation(target, props.player) !== 'hostile',
    })
    if (!revival?.disabled) return preview
    return {
        ...preview,
        intent: null,
        unavailableReason: revival.hint ?? tGame('game.world.revivalBlocked'),
        unavailableReasonMessage: undefined,
    }
}
function watchPrayerHighlight(
    props: HotbarProps,
    emit: HotbarEmit,
    boundPrayers: ComputedRef<PrayerActionId[]>,
    preview: ComputedRef<ReturnType<typeof previewPrayerFromSnapshots>>
): void {
    const highlight = computed(() =>
        boundPrayers.value.length > 0 && !props.blocked
            ? createPrayerPreviewHighlight(props.player, props.characters, preview.value, {
                  active: true,
                  canReach: props.canReach ?? (() => true),
              })
            : undefined
    )
    watch(highlight, (value) => emit('previewChange', value), { immediate: true })
    onBeforeUnmount(() => emit('previewChange', undefined))
}

function watchGestureChanges(
    props: HotbarProps,
    gestures: ReturnType<typeof createGestures>
): void {
    watch(
        [
            () => props.target?.id,
            () => props.grave?.id,
            () => props.grave?.phase,
            () => props.focusKey,
        ],
        ([targetId, graveId, , focusKey]) =>
            gestures.syncTarget(
                focusKey ??
                    (graveId ? `grave:${graveId}` : targetId ? `character:${targetId}` : undefined)
            )
    )
    watch([() => props.prayerFocusId, () => props.prayerFocusGrave?.id], gestures.syncPrayerFocus)
    watch(() => props.blocked, gestures.reset)
    watch([() => props.player.control, () => props.player.combat?.action?.id], () =>
        gestures.acknowledge()
    )
}

function activeBindingCheck(props: HotbarProps, gestures: ReturnType<typeof createGestures>) {
    return (binding: HotbarBinding | null, index: number) =>
        binding?.kind === 'ability' && binding.id === 'defensive_stance'
            ? props.player.combat?.defensiveStance === true
            : gestures.active(index, binding)
}
