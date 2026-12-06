import {
    authoredPhrase,
    type ExchangeClientMessage,
} from '@my-game-ratata/contracts'

import { planAssetSettlement } from './assetSettlement'
import type { GameCharacter } from './character'
import type { ExchangeResult } from './exchange'
import {
    closeExchange,
    rejectExchange,
    setExchangeNotice,
} from './exchangeFeedback'
import {
    type ExchangeEnvironment,
    exchangeReachable,
    type ExchangeSession,
    offerFingerprint,
    reviseExchange,
    snapshotExchangeOffer,
    validExchangeOffer,
} from './exchangeState'
import { spoilInventoryInPlace } from './foodSpoilage'

type OfferCommand = Extract<
    ExchangeClientMessage,
    { type: 'exchange_offer' | 'exchange_accept' }
>

export function updateExchangeOffer(
    session: ExchangeSession,
    actor: GameCharacter,
    message: OfferCommand,
    env: ExchangeEnvironment,
    now: number
): ExchangeResult {
    const index = session.actorIds[0] === actor.id ? 0 : 1
    if (message.type === 'exchange_offer') {
        if (!validExchangeOffer(actor, env, message.items, message.gold)) {
            return rejectExchange('exchange.assetsUnavailable')
        }
        const previous = session.offers[index]
        const normalized = (items: typeof message.items) =>
            JSON.stringify(
                [...items].sort((a, b) =>
                    a.instanceId.localeCompare(b.instanceId)
                )
            )
        if (
            previous.gold === message.gold &&
            normalized(previous.items) === normalized(message.items)
        ) {
            return { accepted: true, error: null }
        }
        session.offers[index] = {
            revision: previous.revision + 1,
            items: structuredClone(message.items),
            gold: message.gold,
            accepted: false,
            fingerprint: offerFingerprint(actor, message.items),
        }
        reviseExchange(session)
        delete session.notice
        delete session.noticeMessage
        session.expiresAt = now + 600_000
        return { accepted: true, error: null }
    }
    session.offers[index].accepted = true
    delete session.offers[index].refusal
    return session.offers.every((entry) => entry.accepted)
        ? settleExchange(session, env, now)
        : { accepted: true, error: null }
}

function settleExchange(
    session: ExchangeSession,
    env: ExchangeEnvironment,
    now: number
): ExchangeResult {
    const a = env.getCharacter(session.actorIds[0])
    const b = env.getCharacter(session.actorIds[1])
    if (
        a === undefined ||
        b === undefined ||
        !exchangeReachable(a, b, env, now)
    ) {
        return rejectExchange('exchange.partnerUnavailable')
    }
    const [left, right] = session.offers
    if (
        left.items.length + right.items.length === 0 &&
        left.gold + right.gold === 0
    ) {
        reviseExchange(session)
        return rejectExchange('exchange.empty')
    }
    const plan = planAssetSettlement({
        items: [
            { from: a.inventory, to: b.inventory, items: left.items },
            { from: b.inventory, to: a.inventory, items: right.items },
        ],
        gold: [
            {
                from: env.walletFor(a.id),
                to: env.walletFor(b.id),
                amount: left.gold,
            },
            {
                from: env.walletFor(b.id),
                to: env.walletFor(a.id),
                amount: right.gold,
            },
        ],
    })
    const settledOffers = [
        snapshotExchangeOffer(left, a),
        snapshotExchangeOffer(right, b),
    ] as const
    if (plan?.commit() !== true) {
        reviseExchange(session)
        return rejectExchange('exchange.cannotSettle')
    }
    session.settledOffers = [settledOffers[0], settledOffers[1]]
    session.receiptId = `${session.id}:${String(session.revision)}`
    session.settledAt = now
    closeExchange(session, env, 'completed', 'exchange.completed')
    env.onSettled?.({
        receiptId: session.receiptId,
        participants: [
            { actor: a, contributed: left.items.length > 0 || left.gold > 0 },
            { actor: b, contributed: right.items.length > 0 || right.gold > 0 },
        ],
        at: now,
    })
    return { accepted: true, error: null }
}

export function refreshExchangeOffers(
    session: ExchangeSession,
    actors: [GameCharacter, GameCharacter],
    env: ExchangeEnvironment
): void {
    const realNow = env.realNow?.() ?? Date.now()
    let changed = false
    for (const index of [0, 1] as const) {
        const actor = actors[index]
        spoilInventoryInPlace(actor.inventory, realNow)
        const offer = session.offers[index]
        const fingerprint = offerFingerprint(actor, offer.items)
        if (
            fingerprint !== offer.fingerprint ||
            !validExchangeOffer(actor, env, offer.items, offer.gold)
        ) {
            offer.items = offer.items.filter((item) =>
                validExchangeOffer(actor, env, [item], 0)
            )
            if (!validExchangeOffer(actor, env, [], offer.gold)) {
                offer.gold = 0
            }
            offer.fingerprint = offerFingerprint(actor, offer.items)
            offer.revision += 1
            changed = true
        }
    }
    if (changed) {
        reviseExchange(session)
        setExchangeNotice(session, authoredPhrase('exchange.assetsChanged'))
    }
}
