import type {
    NpcQuestSnapshot,
    QuestBoardEntry,
    QuestHistoryEntry,
    QuestObjective,
    QuestOfferSnapshot,
    QuestTurnInPromptSnapshot,
    WorkRequestSnapshot,
} from '@my-game-ratata/contracts'

export interface KnownContracts {
    questOffer: QuestOfferSnapshot | null
    issuerQuests: NpcQuestSnapshot[]
    questHistory: QuestHistoryEntry[]
    availableOrders?: Array<
        QuestBoardEntry & {
            directHandIn?: boolean
            objectives?: QuestObjective[]
            workRequest?: WorkRequestSnapshot
        }
    >
    activeWorkerRequests?: Array<
        WorkRequestSnapshot & { proofTraded?: boolean }
    >
    directDeliveryProgress?: Array<{
        orderId: string
        items: NonNullable<QuestTurnInPromptSnapshot['missingItems']>
    }>
    isPartyLeader?: boolean
    inTransferRange?: boolean
    orderOverlaps?: Array<{
        orderId: string
        instanceId: string
        kind: 'trophy'
    }>
    clarification?: {
        choices: Array<{ id: string; revision: number }>
        expiresAt: number
    }
}
/** Keep the canonical objectives and readable terms, omitting duplicate UI labels. */
export function projectBoardOrders(
    orders: NonNullable<KnownContracts['availableOrders']>
) {
    return orders.map((entry) => {
        const order = { ...entry }
        delete order.titleMessage
        delete order.descriptionMessage
        delete order.objectiveMessages
        if (order.objectives !== undefined) {
            delete order.requiredItems
        }
        return order
    })
}

/** The journal stays complete on the server; a model receives current contracts and relevant history. */
export function projectContracts(
    value: KnownContracts,
    query: string
): KnownContracts {
    const active = value.issuerQuests.filter((entry) => !terminal(entry.status))
    const historical = relevant(
        value.issuerQuests.filter((entry) => terminal(entry.status)),
        query
    )
    return {
        questOffer: value.questOffer,
        ...(value.directDeliveryProgress === undefined
            ? {}
            : { directDeliveryProgress: value.directDeliveryProgress }),
        ...(value.isPartyLeader === undefined
            ? {}
            : { isPartyLeader: value.isPartyLeader }),
        ...(value.orderOverlaps === undefined
            ? {}
            : { orderOverlaps: value.orderOverlaps }),
        ...(value.clarification === undefined
            ? {}
            : { clarification: value.clarification }),
        issuerQuests: [...active, ...historical],
        questHistory: relevant(value.questHistory, query),
        ...(value.availableOrders === undefined
            ? {}
            : { availableOrders: projectBoardOrders(value.availableOrders) }),
        ...(value.activeWorkerRequests === undefined
            ? {}
            : { activeWorkerRequests: value.activeWorkerRequests }),
    }
}
function terminal(status: string): boolean {
    return status === 'completed' || status === 'cancelled'
}
function relevant<T extends { title: string }>(
    entries: T[],
    query: string
): T[] {
    const terms = query.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
    const matched = entries
        .filter((entry) =>
            terms.some((term) => entry.title.toLocaleLowerCase().includes(term))
        )
        .slice(-6)
    return [...new Set([...matched, ...entries.slice(-6)])]
}
