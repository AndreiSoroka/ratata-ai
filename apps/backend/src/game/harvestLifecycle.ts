import {
    type AdventureResourceNode,
    APPLE_HARVEST,
    type GatherOperation,
    type Vector2,
    type WorldObjectBounds,
} from '@my-game-ratata/contracts'

export const TREE_GROW_MS = 10 * 60_000
export const STONE_REGROW_MS = 20 * 60_000
const logMossMs = 5 * 60_000
const logMossDeadlines = new WeakMap<AdventureResourceNode, number>()

export function standingAppleTree(node: AdventureResourceNode): boolean {
    return (
        node.source === 'tree' &&
        node.treeProfile === 'apple' &&
        node.treeSize !== 'small' &&
        node.phase === 'ready' &&
        node.remaining > 0 &&
        node.treeLog === undefined
    )
}

export function refreshApples(
    node: AdventureResourceNode,
    now: number,
    random: () => number = Math.random
): void {
    if (!standingAppleTree(node)) {
        if (node.appleHarvest !== undefined) {
            delete node.appleHarvest
        }
        return
    }
    const fruit = node.appleHarvest
    if (fruit !== undefined && (fruit.quantity > 0 || now < fruit.readyAt)) {
        return
    }
    const { min, max, onePercent, twoPercent } = APPLE_HARVEST
    const roll = random() * 100
    node.appleHarvest = {
        quantity:
            roll < onePercent ? min : roll < onePercent + twoPercent ? 2 : max,
        readyAt: 0,
    }
}

/** Consume a single fruit, starting the next shared crop when the last one is gone. */
export function takeRipeApple(
    node: AdventureResourceNode,
    now: number
): boolean {
    const fruit = node.appleHarvest
    if (
        !standingAppleTree(node) ||
        fruit === undefined ||
        fruit.quantity <= 0
    ) {
        return false
    }
    fruit.quantity -= 1
    if (fruit.quantity === 0) {
        fruit.readyAt = now + APPLE_HARVEST.regrowMs
    }
    return true
}

export function completeGatherOperation(
    node: AdventureResourceNode,
    operation: GatherOperation,
    now: number
): void {
    if (operation === 'pick_apples') {
        node.appleHarvest = {
            quantity: 0,
            readyAt: now + APPLE_HARVEST.regrowMs,
        }
        return
    }
    if (operation !== 'harvest') {
        removeNode(node)
        return
    }
    node.remaining -= 1
    if (node.remaining === 0) {
        deplete(node, now)
    } else if (node.source === 'tree' && node.treeSize !== 'small') {
        if (node.remaining === 6) {
            delete node.appleHarvest
            node.treeLog = { length: 'long', mossy: false }
            node.collisionBounds = stumpBounds(node.position)
        } else if (node.remaining === 4 && node.treeLog !== undefined) {
            node.treeLog.length = 'short'
        }
    }
}

function deplete(node: AdventureResourceNode, now: number): void {
    if (node.source === 'tree') {
        delete node.appleHarvest
        delete node.treeLog
        node.phase = 'stump'
        node.readyAt = 0
        node.collisionBounds = stumpBounds(node.position)
    } else if (node.source === 'stone') {
        node.phase = 'depleted'
        node.readyAt = now + STONE_REGROW_MS
        delete node.collisionBounds
    } else {
        removeNode(node)
    }
}
function removeNode(node: AdventureResourceNode): void {
    node.phase = 'removed'
    node.remaining = 0
    node.readyAt = 0
    delete node.collisionBounds
}
export function growLogMoss(node: AdventureResourceNode, now: number): void {
    const log = node.treeLog
    if (log === undefined || log.mossy) {
        return
    }
    const deadline = logMossDeadlines.get(node)
    if (deadline !== undefined && now >= deadline) {
        log.mossy = true
        logMossDeadlines.delete(node)
    }
}
export function recordLogStrike(
    node: AdventureResourceNode,
    now: number
): void {
    const log = node.treeLog
    if (log === undefined) {
        logMossDeadlines.delete(node)
    } else if (!log.mossy) {
        logMossDeadlines.set(node, now + logMossMs)
    }
}
export function stumpBounds(position: Vector2): WorldObjectBounds {
    return { x: position.x - 8, y: position.y - 8, width: 16, height: 16 }
}
