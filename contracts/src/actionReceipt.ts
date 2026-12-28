import type { ClientMessage } from './index'

const actionTypes = [
    'attack',
    'auto_action',
    'weak_auto_attack',
    'use_ability',
    'inventory_action',
] as const satisfies ReadonlyArray<ClientMessage['type']>

type TrackableAction = Extract<
    ClientMessage,
    { type: (typeof actionTypes)[number] }
>

/** Optional wire metadata, removed before the game validates the action. */
export type TrackedActionMessage = TrackableAction & { actionReceiptId: string }

export function isTrackableAction(
    message: ClientMessage
): message is TrackableAction {
    return actionTypes.some((type) => type === message.type)
}
