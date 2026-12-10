import type {
    CharacterSnapshot,
    ExchangeClientMessage,
    ExchangeSnapshot,
} from '@my-game-ratata/contracts'
import { computed, ref, watch } from 'vue'

import {
    exchangeDraftAvailability,
    exchangeDraftTerms,
    hasPublishedExchangeOffer,
    isExchangeDraftValid,
    publishedExchangeTerms,
} from '@/entities/exchanges'
import { tLocalized } from '@/shared/lib/i18n'
import { createRandomId } from '@/shared/lib/random-id'

interface PendingProposal {
    id: string
    fingerprint: string
    edited: boolean
}
interface DraftProps {
    exchange: ExchangeSnapshot
    player: Pick<CharacterSnapshot, 'inventory'>
    gold: number
}
type DraftCommand = Extract<
    ExchangeClientMessage,
    { type: 'exchange_offer' | 'exchange_accept' | 'exchange_decline' }
>
type Command = (message: DraftCommand) => void
type DraftState = ReturnType<typeof createDraftState>

function createDraftState(props: DraftProps) {
    const quantities = ref<Record<string, number>>({})
    const mode = ref<'editing' | 'review' | 'reopened'>('editing')
    const gold = ref(0),
        pending = ref<PendingProposal>(),
        errorSource = ref<ExchangeSnapshot['own']>()
    const confirming = ref<Pick<ExchangeSnapshot, 'id' | 'revision'>>()
    const withdrawing = ref<string>()
    const availability = computed(() =>
        exchangeDraftAvailability(
            props.exchange.ownAvailability,
            props.player.inventory,
            props.gold
        )
    )
    const terms = computed(() => exchangeDraftTerms(quantities.value, gold.value))
    const local = computed(() => terms.value.fingerprint)
    const server = computed(() => publishedExchangeTerms(props.exchange.own))
    const dirty = computed(() => local.value !== server.value.fingerprint)
    const valid = computed(() => isExchangeDraftValid(terms.value, availability.value))
    return {
        quantities,
        mode,
        gold,
        pending,
        errorSource,
        error: computed(() =>
            tLocalized(errorSource.value?.requestErrorMessage, errorSource.value?.requestError)
        ),
        availability,
        terms,
        local,
        server,
        dirty,
        valid,
        confirming,
        withdrawing,
    }
}
function canAct(props: DraftProps, state: DraftState): boolean {
    return (
        props.exchange.status === 'active' &&
        state.confirming.value === undefined &&
        state.withdrawing.value === undefined
    )
}
function editable(props: DraftProps, state: DraftState): boolean {
    return canAct(props, state) && !props.exchange.own.accepted && state.mode.value !== 'review'
}
function installConsentSync(props: DraftProps, state: DraftState): void {
    watch(
        [
            () => props.exchange.id,
            () => props.exchange.status,
            () => props.exchange.revision,
            () => props.exchange.own.accepted,
        ],
        ([id, status, revision, accepted]) => {
            const active = status === 'active'
            if (accepted) state.mode.value = 'review'
            const confirmation = state.confirming.value
            if (
                confirmation &&
                (confirmation.id !== id ||
                    !active ||
                    accepted ||
                    confirmation.revision !== revision)
            ) {
                state.confirming.value = undefined
            }
            const withdrawingHere = state.withdrawing.value === id && active
            if (!withdrawingHere || !accepted) {
                state.withdrawing.value = undefined
                if (withdrawingHere) state.mode.value = 'reopened'
            }
        }
    )
}
function reset(state: DraftState): void {
    const { items, gold } = state.server.value
    state.quantities.value = Object.fromEntries(
        items.map((item) => [item.instanceId, item.quantity])
    )
    state.gold.value = gold
}
function installDraftSync(props: DraftProps, state: DraftState): void {
    let previousId: string | undefined
    let previousServer = ''
    watch(
        [
            () => props.exchange.id,
            () => props.exchange.own.revision ?? 0,
            () => props.exchange.own.lastRequestId,
        ],
        () => {
            const changedExchange = previousId !== props.exchange.id
            const wasDirty = state.local.value !== previousServer
            const own = props.exchange.own
            const pending = state.pending.value
            if (changedExchange) {
                state.mode.value = hasPublishedExchangeOffer(own) ? 'review' : 'editing'
                reset(state)
                state.pending.value = undefined
                state.errorSource.value = own
            } else if (pending && own.lastRequestId === pending.id) {
                if (
                    !pending.edited &&
                    !own.requestError &&
                    state.server.value.fingerprint === pending.fingerprint
                ) {
                    state.mode.value = 'review'
                }
                state.pending.value = undefined
                state.errorSource.value = own
            } else if (!pending && !wasDirty) {
                reset(state)
            }
            previousId = props.exchange.id
            previousServer = state.server.value.fingerprint
        },
        { immediate: true }
    )
    watch(
        state.local,
        (local) => {
            const pending = state.pending.value
            if (pending && local !== pending.fingerprint) {
                pending.edited = true
            }
        },
        { flush: 'sync' }
    )
}
function sendProposal(
    props: DraftProps,
    state: DraftState,
    command: Command,
    canResubmit: boolean
): void {
    if (!editable(props, state) || !state.valid.value || state.pending.value) return
    if (!state.dirty.value && !canResubmit) return
    const requestId = createRandomId()
    state.pending.value = { id: requestId, fingerprint: state.local.value, edited: false }
    state.errorSource.value = undefined
    command({
        type: 'exchange_offer',
        exchangeId: props.exchange.id,
        revision: props.exchange.own.revision ?? 0,
        requestId,
        items: state.terms.value.items,
        gold: state.terms.value.gold,
    })
}
function requestChanges(props: DraftProps, state: DraftState, command: Command): void {
    if (!canAct(props, state) || state.mode.value !== 'review') return
    if (!props.exchange.own.accepted) {
        state.mode.value = 'reopened'
        return
    }
    state.withdrawing.value = props.exchange.id
    command({
        type: 'exchange_decline',
        exchangeId: props.exchange.id,
        revision: props.exchange.revision,
        reasonCode: 'revise',
    })
}
function createDraftActions(props: DraftProps, state: DraftState, command: Command) {
    const canResubmit = computed(
        () =>
            editable(props, state) &&
            !state.dirty.value &&
            (state.mode.value === 'reopened' || hasPublishedExchangeOffer(props.exchange.own))
    )
    const empty = computed(
        () =>
            props.exchange.own.items.length === 0 &&
            props.exchange.other.items.length === 0 &&
            props.exchange.own.gold === 0 &&
            props.exchange.other.gold === 0
    )
    const canConfirm = computed(
        () =>
            canAct(props, state) &&
            !state.dirty.value &&
            state.valid.value &&
            state.pending.value === undefined &&
            !props.exchange.own.accepted &&
            !empty.value
    )
    return {
        change: (instanceId: string, quantity: number) => {
            if (editable(props, state)) {
                state.quantities.value = { ...state.quantities.value, [instanceId]: quantity }
            }
        },
        changeGold: (gold: number) => {
            if (editable(props, state)) state.gold.value = gold
        },
        all: () => {
            if (!editable(props, state)) {
                return
            }
            state.quantities.value = Object.fromEntries(
                props.player.inventory.map((item) => [
                    item.instanceId,
                    state.availability.value.items.get(item.instanceId) ?? 0,
                ])
            )
        },
        clear: () => {
            if (editable(props, state)) state.quantities.value = {}
        },
        propose: () => sendProposal(props, state, command, canResubmit.value),
        canResubmit,
        canConfirm,
        empty,
        editing: computed(() => editable(props, state)),
        edit: () => requestChanges(props, state, command),
        confirm: () => {
            if (canConfirm.value) {
                state.mode.value = 'review'
                state.confirming.value = {
                    id: props.exchange.id,
                    revision: props.exchange.revision,
                }
                command({
                    type: 'exchange_accept',
                    exchangeId: props.exchange.id,
                    revision: props.exchange.revision,
                })
            }
        },
    }
}
export function useExchangeDraft(props: DraftProps, command: Command) {
    const state = createDraftState(props)
    installDraftSync(props, state)
    installConsentSync(props, state)
    return { ...state, ...createDraftActions(props, state, command) }
}
