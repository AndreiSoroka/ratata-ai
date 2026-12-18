import {
    type AdventureMaterial,
    type AdventureResourceNode,
    ARTISAN_STARS,
    type AuthoredPhrase,
    authoredPhrase,
    type GameEventPayload,
    type GatherOperation,
    ITEM_DEFINITIONS,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasStar } from './constellations'
import { effectiveMaxEnergy } from './effectiveResources'
import type { InventoryItemInstance } from './inventory'
import { revealOnNoise } from './stealth'
import { withWorldSound } from './worldSound'

export function workEnergyRefusal(
    actor: GameCharacter,
    paid: number,
    fieldStrike: boolean
): AuthoredPhrase | undefined {
    if (actor.energy >= paid) {
        return undefined
    }
    if (!fieldStrike) {
        return authoredPhrase('resource.workEnergy', { energy: paid })
    }
    return effectiveMaxEnergy(actor) < paid
        ? authoredPhrase('resource.workMaxEnergy')
        : undefined
}

export function missingToolNotice(
    actor: GameCharacter,
    operation: GatherOperation
): AuthoredPhrase {
    const fromBag = hasStar(actor, ARTISAN_STARS.root)
    if (operation === 'clear_stump') {
        return authoredPhrase(
            fromBag
                ? 'resource.axeAvailableRequired'
                : 'resource.axeEquippedRequired'
        )
    }
    return authoredPhrase(
        fromBag
            ? 'resource.toolAvailableRequired'
            : 'resource.toolEquippedRequired'
    )
}

export function gatherResultNotice(
    node: AdventureResourceNode,
    operation: GatherOperation,
    outputs: InventoryItemInstance[],
    complete: boolean,
    broken: boolean
): AuthoredPhrase {
    const [first, ...following] = gatherResultSentences(
        node,
        operation,
        outputs,
        complete
    )
    if (complete && node.phase === 'stump') {
        following.push(authoredPhrase('resource.stumpRemains'))
    }
    if (broken) {
        following.push(authoredPhrase('resource.toolBroke'))
    }
    return following.length === 0
        ? first
        : {
              text: [first, ...following].map(({ text }) => text).join(' '),
              textMessage: {
                  ...first.textMessage,
                  following: following.map(({ textMessage }) => textMessage),
              },
          }
}

function gatherResultSentences(
    node: AdventureResourceNode,
    operation: GatherOperation,
    [first, ...rest]: InventoryItemInstance[],
    complete: boolean
): [AuthoredPhrase, ...AuthoredPhrase[]] {
    if (!complete) {
        return [
            authoredPhrase(
                node.source === 'stone'
                    ? 'resource.stoneChipped'
                    : 'resource.treeNotched'
            ),
        ]
    }
    if (operation === 'cut_sapling') {
        return [authoredPhrase('resource.saplingCleared')]
    }
    if (first === undefined) {
        return [authoredPhrase('resource.barrenRock')]
    }
    return [gatheredItemNotice(first), ...rest.map(gatheredItemNotice)]
}

function gatheredItemNotice({
    itemId,
    quantity = 1,
}: InventoryItemInstance): AuthoredPhrase {
    const { text, textMessage } = authoredPhrase('resource.itemReceived', {
        item: ITEM_DEFINITIONS[itemId].name,
        quantity,
    })
    return {
        text,
        textMessage: {
            key: textMessage.key,
            params: { quantity },
            messageParams: { item: { key: `game.item.${itemId}` } },
        },
    }
}

export function genericGatherNotice(
    itemId: AdventureMaterial,
    material: string
): AuthoredPhrase {
    const notice = authoredPhrase('resource.gathered', { material })
    return {
        text: notice.text,
        textMessage: {
            key: notice.textMessage.key,
            messageParams: { material: { key: `game.item.${itemId}` } },
        },
    }
}

export function fieldStrikeEvent(
    actor: GameCharacter,
    node: AdventureResourceNode & { source: 'tree' | 'stone' },
    portionCompleted: boolean,
    yieldedItems: boolean
): GameEventPayload {
    const shared = {
        actorId: actor.id,
        audienceIds: [actor.id],
        objectId: node.id,
        locationId: node.locationId,
        position: { ...node.position },
        amount: yieldedItems ? 1 : 0,
    }
    const artwork = node.propId === undefined ? {} : { propId: node.propId }
    return node.source === 'stone'
        ? {
              ...shared,
              kind: 'stone_mine',
              stoneMine: {
                  ...artwork,
                  ...(portionCompleted && !yieldedItems ? { empty: true } : {}),
              },
          }
        : {
              ...shared,
              kind: 'tree_chop',
              treeChop: {
                  ...artwork,
                  profile: node.treeProfile ?? node.visual ?? 'forest',
                  ...(node.treeLog === undefined
                      ? {}
                      : { logLength: node.treeLog.length }),
              },
          }
}

export function successfulGatherEvents(
    actor: GameCharacter,
    node: AdventureResourceNode,
    outputs: InventoryItemInstance[],
    notice: AuthoredPhrase,
    collisionBounds: AdventureResourceNode['collisionBounds'],
    operation: GatherOperation = 'harvest'
): GameEventPayload[] {
    const events: GameEventPayload[] =
        outputs.length === 0
            ? [{ kind: 'notice', actorId: actor.id, ...notice }]
            : outputs.map((item) => ({
                  kind: 'resource_gather' as const,
                  actorId: actor.id,
                  itemId: item.itemId,
                  amount: item.quantity ?? 1,
                  ...notice,
              }))
    const first = events[0]
    const sourceBounds = collisionBounds ?? node.bounds
    if (
        first !== undefined &&
        operation !== 'pick_apples' &&
        (node.source === 'tree' || node.source === 'stone')
    ) {
        revealOnNoise(actor)
        withWorldSound(
            first,
            node.source === 'tree' ? 'chop' : 'mine',
            node.locationId,
            node.position,
            sourceBounds === undefined ? {} : { sourceBounds }
        )
    }
    return events
}
