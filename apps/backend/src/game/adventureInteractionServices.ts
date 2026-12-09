import {
    type AdventureTradeItemId,
    DEBUG_MERCHANT_ID,
    type GameEventPayload,
    type NpcInteractionService,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import { interactAdventureNpc } from './adventureDialogue'
import { refreshTradeDialogue } from './adventureMarketAccess'
import type { PlayerAdventure } from './adventureState'
import type { AdventureTrading } from './adventureTrading'
import type { GameCharacter } from './character'
import type { CityWorldState } from './cityWorldState'
import type { NavigationService } from './navigation'
import { setAuthoredNotice } from './notices'
import {
    extendNpcQuestDialogue,
    workerRequestsAtClerk,
} from './npcQuestDialogue'

interface Context {
    service: AdventureService
    stateFor: (id: string) => PlayerAdventure
    trading: () => AdventureTrading
    cities: CityWorldState
    now: () => number
}

export function createAdventureInteractions(context: Context) {
    const refresh = (actor: GameCharacter) => refreshTradeAccess(context, actor)
    const interact = (
        actor: GameCharacter,
        npcId: string,
        characters: GameCharacter[],
        navigation?: NavigationService,
        now = context.now(),
        service?: NpcInteractionService,
        text?: string
    ) => {
        const state = context.stateFor(actor.id)
        if (
            npcId === DEBUG_MERCHANT_ID &&
            !context.trading().isDebugMerchant(npcId)
        ) {
            return {
                accepted: false,
                error: setAuthoredNotice(state, 'notice.serviceUnavailable'),
                events: [],
            }
        }
        const requests =
            service === 'worker_requests'
                ? workerRequestsAtClerk(context.service, actor, npcId).filter(
                      (request) => request.stage === 'waiting'
                  )
                : undefined
        setCityRefusal(state, cityRefusal(context, actor, npcId))
        const result = interactAdventureNpc(
            actor,
            npcId,
            characters,
            state,
            now,
            navigation,
            service,
            text,
            requests !== undefined && requests.length > 0
        )
        if (result.accepted && service !== 'city_affairs') {
            extendNpcQuestDialogue(context.service, actor, state, now, requests)
        }
        refresh(actor)
        return result
    }
    return {
        interact,
        interactEvents: (...args: Parameters<typeof interact>) =>
            interact(...args).events,
        trade: (
            actor: GameCharacter,
            itemId: AdventureTradeItemId,
            characters: GameCharacter[],
            navigation?: NavigationService,
            now = context.now()
        ): GameEventPayload[] =>
            context
                .trading()
                .legacy(
                    actor,
                    context.stateFor(actor.id),
                    itemId,
                    characters,
                    navigation,
                    now
                ),
        refresh,
    }
}

function cityRefusal(
    context: Context,
    actor: GameCharacter,
    npcId: string | undefined
): string | undefined {
    return context.trading().isDebugMerchant(npcId)
        ? undefined
        : context.cities.tradeRefusal(actor.locationId)
}

function refreshTradeAccess(context: Context, actor: GameCharacter): void {
    const state = context.stateFor(actor.id)
    setCityRefusal(state, cityRefusal(context, actor, state.dialogue?.npcId))
    refreshTradeDialogue(actor, state.dialogue, state.cityTradeBlockedReason)
}

function setCityRefusal(
    state: PlayerAdventure,
    reason: string | undefined
): void {
    if (reason === undefined) {
        delete state.cityTradeBlockedReason
    } else {
        state.cityTradeBlockedReason = reason
    }
}
