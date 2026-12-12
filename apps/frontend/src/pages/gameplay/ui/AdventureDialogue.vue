<script setup lang="ts">
import type { AdventureSnapshot, CharacterSnapshot, ClientMessage } from '@my-game-ratata/contracts'
import { computed, nextTick, ref, useId, watch } from 'vue'

import { type DialogueNeighbors, DialoguePanel, DialogueTargetSwitcher } from '@/entities/dialogues'
import { SoulBadge } from '@/entities/player-effects'
import { CityDemandReport, RepairWorkshop, WorkshopOrders } from '@/entities/shops'
import { characterName, tGame, tLocalized } from '@/shared/lib/i18n'
import { darkPanelButtonColors, UiButton } from '@/shared/ui/common'
import { AdventureShopWidget } from '@/widgets/shops'

import { createAdventureServiceCommands } from '../model/adventureServiceCommands'
import { dialogueSpeechKeys } from '../model/dialogueSpeechKeys'
import { speechBubbleId } from '../model/speechReceipts'
import { useEscapeOwner } from '../model/uiEscapeOwners'
import { navigateDialogueActions, navigatePanelFocus } from '../model/uiKeyboard'
import { useAdventureDialogueView } from '../model/useAdventureDialogueView'
import SocialWindow from './SocialWindow.vue'

const props = defineProps<{
    adventure: AdventureSnapshot
    characters: CharacterSnapshot[]
    neighbors?: DialogueNeighbors
    switchPending?: boolean
}>()
const emit = defineEmits<{ command: [message: ClientMessage]; switchTarget: [key: string] }>()
function sendActiveCommand(message: ClientMessage): void {
    if (!props.switchPending) emit('command', message)
}
const { trade, repair, workshopOrder } = createAdventureServiceCommands(
    () => props.adventure,
    sendActiveCommand
)
const panel = ref<HTMLElement>()
const shopWindow = ref<InstanceType<typeof SocialWindow>>()
const blockedReasonId = useId()
const {
    view,
    shopVisible,
    conversationVisible,
    marketSide,
    shopRequest,
    isWhisperPartner,
    returnToWhisper,
    openShop,
} = useAdventureDialogueView(() => props.adventure.dialogue)
const isSign = computed(() => props.adventure.dialogue?.kind === 'sign')
const isHerbLesson = computed(() => props.adventure.dialogue?.kind === 'herb_lesson')
const hasInlineText = computed(() => isSign.value || isHerbLesson.value)
const dialogueName = computed(() => {
    const dialogue = props.adventure.dialogue
    return dialogue === null
        ? ''
        : tLocalized(dialogue.npcNameMessage, characterName(dialogue.npcId, dialogue.npcName))
})
const cityDemand = computed(() => props.adventure.cityDemand ?? props.adventure.market)
const tradeBlockedReason = computed(() => {
    const { tradeBlockedReason: reason, tradeBlockedReasonMessage } = props.adventure.dialogue ?? {}
    return reason && (tLocalized(tradeBlockedReasonMessage, reason) || reason)
})
const choices = computed(() =>
    view.value === 'conversation'
        ? props.adventure.dialogue?.choices
              .filter(
                  ({ id }) =>
                      !['accept_quest', 'quest_progress', 'turn_in_trophies'].includes(id) &&
                      !id.startsWith('worker-contract:')
              )
              .map(({ id, label, labelMessage }) => ({
                  id,
                  label: tLocalized(labelMessage, label),
              }))
        : undefined
)
const hasNeighbors = computed(
    () => !hasInlineText.value && Boolean(props.neighbors?.left || props.neighbors?.right)
)
const viewTitle = computed(() =>
    view.value === 'conversation'
        ? tLocalized(props.adventure.dialogue?.titleMessage, props.adventure.dialogue?.title ?? '')
        : {
              shop: tGame('game.conversation.goodsWith', { name: dialogueName.value }),
              repair: tGame('game.conversation.repairs'),
              demand: tGame('game.conversation.cityDemand'),
              orders: tGame('game.conversation.orders'),
          }[view.value]
)
const heading = computed(() => {
    if (isSign.value) return undefined
    if (
        viewTitle.value === dialogueName.value ||
        viewTitle.value === tGame('game.conversation.conversation') ||
        (view.value === 'repair' && props.adventure.repairs) ||
        (view.value === 'demand' && cityDemand.value) ||
        (view.value === 'orders' && props.adventure.workshop)
    )
        return undefined
    return viewTitle.value
})
function focusFirstAction(id?: 'trade'): void {
    void nextTick(() => {
        const actions = panel.value?.querySelectorAll<HTMLButtonElement>(
            '[data-dialogue-action]:not(:disabled)'
        )
        const target =
            Array.from(actions ?? []).find((item) => item.dataset['dialogueAction'] === id) ??
            actions?.[0] ??
            panel.value?.querySelector<HTMLButtonElement>('header button')
        target?.focus()
    })
}
function choose(choiceId: string): void {
    if (props.switchPending) return
    if (choiceId === 'trade' && props.adventure.dialogue?.canTrade) openShop()
    if (choiceId === 'repair') view.value = 'repair'
    if (choiceId === 'city_report') view.value = 'demand'
    if (choiceId === 'orders') view.value = 'orders'
    sendActiveCommand({ choiceId, type: 'dialogue_choice' })
    focusFirstAction()
}
function backToConversation(): void {
    if (props.switchPending) return
    const fromShop = view.value === 'shop'
    view.value = 'conversation'
    if (fromShop && returnToWhisper()) {
        sendActiveCommand({ choiceId: 'close', type: 'dialogue_choice' })
        return
    }
    focusFirstAction(fromShop ? 'trade' : undefined)
}
watch(
    () => props.switchPending,
    (pending) => {
        if (pending || !props.adventure.dialogue) return
        if (shopVisible.value) void shopWindow.value?.focusInitialAction()
        else focusFirstAction()
    }
)
function escapeDialogue(): void {
    if (props.switchPending) return
    if (view.value !== 'conversation') backToConversation()
    else sendActiveCommand({ choiceId: 'close', type: 'dialogue_choice' })
}
useEscapeOwner({
    active: () => conversationVisible.value,
    escape: escapeDialogue,
    element: panel,
})
let previousFocus: HTMLElement | undefined
function handleKeys(event: KeyboardEvent): void {
    if (event.code === 'Escape') {
        event.preventDefault()
        escapeDialogue()
        return
    }
    if (!isHerbLesson.value && dialogueSpeechKeys(event, panel.value, props.adventure.dialogue))
        return
    if (!navigateDialogueActions(event, panel.value)) navigatePanelFocus(event, panel.value)
}
watch(
    [() => props.adventure.dialogue?.npcId, isHerbLesson],
    ([key], [oldKey]) => {
        if (!key) {
            if (isWhisperPartner(oldKey)) {
                previousFocus = undefined
                return
            }
            const canvas = document.querySelector<HTMLCanvasElement>('[data-game-canvas]')
            ;(canvas ?? (previousFocus?.isConnected ? previousFocus : undefined))?.focus()
            previousFocus = undefined
            return
        }
        if (!oldKey && document.activeElement instanceof HTMLElement)
            previousFocus = document.activeElement
        focusFirstAction()
    },
    { immediate: true }
)
</script>
<template>
    <section
        v-if="adventure.dialogue && conversationVisible"
        ref="panel"
        @keydown.stop="handleKeys"
        @keyup.stop
        class="adventure-dialogue"
        :class="{ 'adventure-dialogue--sign': isSign }"
        role="dialog"
        :aria-modal="isHerbLesson"
        :aria-describedby="
            !hasInlineText && adventure.dialogue.text
                ? speechBubbleId(adventure.dialogue.npcId, adventure.dialogue.speechId)
                : undefined
        "
        :aria-label="`${isSign ? tGame('game.conversation.sign') : tGame('game.conversation.conversation')}: ${dialogueName}`"
    >
        <DialoguePanel
            :title="dialogueName"
            :close-label="
                isSign
                    ? tGame('game.conversation.closeSign')
                    : tGame('game.conversation.endConversation')
            "
            :heading="heading"
            :choices="choices"
            :inline-text="
                hasInlineText
                    ? tLocalized(adventure.dialogue.textMessage, adventure.dialogue.text)
                    : undefined
            "
            :hint="
                !hasInlineText && adventure.dialogue.text
                    ? tGame('game.conversation.pageupPagedownReadTabSelect')
                    : undefined
            "
            :inert="switchPending || undefined"
            @close="sendActiveCommand({ choiceId: 'close', type: 'dialogue_choice' })"
            @choose="choose"
        >
            <template v-if="!isSign" #identity>
                <SoulBadge
                    :soul="
                        characters.find((character) => character.id === adventure.dialogue?.npcId)
                            ?.soul
                    "
                />
            </template>
            <template v-if="neighbors && hasNeighbors" #navigation>
                <DialogueTargetSwitcher
                    :neighbors="neighbors"
                    @switch-target="emit('switchTarget', $event)"
                />
            </template>
            <RepairWorkshop
                v-if="view === 'repair' && adventure.repairs"
                :repairs="adventure.repairs"
                :gold="adventure.gold"
                :blocked="Boolean(adventure.dialogue.tradeBlockedReason)"
                @repair="repair"
            />
            <CityDemandReport v-if="view === 'demand' && cityDemand" :market="cityDemand" />
            <p v-if="view === 'orders' && tradeBlockedReason" class="trade-refusal" role="status">
                {{ tradeBlockedReason }}
            </p>
            <WorkshopOrders
                v-if="view === 'orders' && adventure.workshop"
                :workshop="adventure.workshop"
                :gold="adventure.gold"
                :blocked="Boolean(adventure.dialogue.tradeBlockedReason)"
                @action="workshopOrder"
            />
            <UiButton
                v-if="view === 'repair' || view === 'demand' || view === 'orders'"
                appearance="panel"
                panel="panel-001"
                :colors="darkPanelButtonColors"
                data-dialogue-action
                @click="backToConversation"
            >
                {{ tGame('game.conversation.backConversation') }}
            </UiButton>
        </DialoguePanel>
        <p v-if="switchPending" class="dialogue-switch-status" role="status">
            {{ tGame('game.conversation.switchingTarget') }}
        </p>
    </section>
    <SocialWindow
        v-if="shopVisible"
        ref="shopWindow"
        :key="`${adventure.dialogue?.npcId}:${shopRequest}`"
        :title="viewTitle"
        :described-by="tradeBlockedReason && !switchPending ? blockedReasonId : undefined"
        layout="shop"
        @close="backToConversation"
    >
        <AdventureShopWidget
            :title="viewTitle"
            :offers="adventure.shop"
            :gold="adventure.gold"
            :blocked-reason="tradeBlockedReason"
            :blocked-reason-id="blockedReasonId"
            :market="adventure.market"
            :market-side="marketSide"
            :market-sides="adventure.dialogue?.marketSides"
            :market-inventory="adventure.marketInventory"
            :inert="switchPending || undefined"
            @buy="trade"
            @trade="trade"
            @close="backToConversation"
        >
            <template v-if="neighbors && hasNeighbors" #navigation>
                <DialogueTargetSwitcher
                    :neighbors="neighbors"
                    @switch-target="emit('switchTarget', $event)"
                />
            </template>
        </AdventureShopWidget>
        <p v-if="switchPending" class="dialogue-switch-status" role="status">
            {{ tGame('game.conversation.switchingTarget') }}
        </p>
    </SocialWindow>
</template>
