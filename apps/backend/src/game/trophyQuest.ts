import type { AdventureDialogue } from '@my-game-ratata/contracts'
import { DEFAULT_QUEST_REWARD_MODE } from '@my-game-ratata/contracts'

import {
    adventureDialogue,
    adventureNpcRoles,
    type AdventureProgress,
    adventureQuest,
} from './adventureContent'
import type { AdventureChoiceContext, PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { consumeInventoryItems } from './inventory'
import { canConsumeInventoryItems } from './inventoryStacks'
import { resetMartyrStreak } from './martyr'
import { availableQuestDeliveryQuantity } from './questDelivery'
import { parkCart } from './worldCart'

export function trophyProgress(
    state: PlayerAdventure,
    actor?: GameCharacter,
    canSubmit = true
): AdventureProgress {
    const trophies = availableQuestDeliveryQuantity(
        actor,
        adventureQuest.requiredItemId
    )
    return {
        kills: state.kills,
        trophies,
        questStatus:
            state.questStatus === 'active' &&
            canSubmit &&
            trophies >= adventureQuest.goal
                ? 'ready'
                : state.questStatus,
        wardRestored: state.wardRestored,
        ...(state.cityBellState === undefined
            ? {}
            : { bellState: state.cityBellState }),
    }
}

export function trophyDialogue(
    dialogue: AdventureDialogue | null,
    progress: AdventureProgress
): AdventureDialogue | null {
    if (
        dialogue === null ||
        adventureNpcRoles[dialogue.npcId]?.quest !== true
    ) {
        return dialogue
    }
    const wasReady = dialogue.choices.some(
        (choice) => choice.id === 'turn_in_trophies'
    )
    return wasReady === (progress.questStatus === 'ready')
        ? dialogue
        : {
              ...dialogue,
              choices: [
                  ...adventureDialogue(
                      dialogue.npcId,
                      dialogue.npcName,
                      progress
                  ).choices,
                  ...dialogue.choices.filter(({ id }) =>
                      id.startsWith('worker-contract:')
                  ),
              ],
          }
}

export function turnInHearts(
    state: PlayerAdventure,
    actor: GameCharacter,
    context: AdventureChoiceContext
): boolean {
    if (
        state.questStatus !== 'active' ||
        state.rewardKeys.has(adventureQuest.id) ||
        trophyProgress(state, actor).trophies < adventureQuest.goal ||
        !canConsumeInventoryItems(actor.inventory, {
            slime_heart: adventureQuest.goal,
        })
    ) {
        return false
    }
    const prepared = actor.inventory.map((item) => ({ ...item }))
    if (
        !consumeInventoryItems(prepared, {
            slime_heart: adventureQuest.goal,
        })
    ) {
        return false
    }
    const result = context.award?.({
        receiptId: `story:${actor.id}:${adventureQuest.id}`,
        totalGold: adventureQuest.rewardGold,
        mode: state.questRewardMode ?? DEFAULT_QUEST_REWARD_MODE,
        submitterId: actor.id,
        memberIds: context.memberIds ?? [actor.id],
    })
    if (result?.ok !== true) {
        return false
    }
    parkCart(actor)
    resetMartyrStreak(actor)
    actor.inventory.splice(0, actor.inventory.length, ...prepared)
    state.rewardKeys.add(adventureQuest.id)
    state.questRewardShares = result.shares
    state.questStatus = 'completed'
    return true
}
