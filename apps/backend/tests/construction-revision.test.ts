import {
    type ExchangeClientMessage,
    type PlotBlueprint,
    THEFT_RULES,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import type { GameCharacter } from '../src/game/character'
import { createItemInstance, snapshotItem } from '../src/game/inventory'
import { hasDeed, hasKey } from '../src/game/plotItems'
import { constructionFixture, house } from './constructionFixture'
import { required } from './containerTestHelpers'

type Fixture = ReturnType<typeof constructionFixture>

function gift(f: Fixture, actor: GameCharacter, receiver: GameCharacter) {
    const { exchanges } = f.game.social
    function send(who: GameCharacter, command: ExchangeClientMessage) {
        expect(exchanges.handle(who, command, f.now()).accepted).toBe(true)
    }
    const offer = () => required(exchanges.snapshot(actor.id))
    send(actor, { type: 'exchange_invite', targetId: receiver.id })
    const exchangeId = offer().id
    send(receiver, { type: 'exchange_answer', exchangeId, accept: true })
    send(actor, {
        type: 'exchange_offer',
        exchangeId,
        revision: offer().revision,
        gold: 0,
        items: actor.inventory.map(({ instanceId }) => ({
            instanceId,
            quantity: 1,
        })),
    })
    const accept = {
        type: 'exchange_accept',
        exchangeId,
        revision: offer().revision,
    } as const
    send(actor, accept)
    send(receiver, accept)
    expect(offer().status).toBe('completed')
    expect(offer().own.items).not.toEqual([])
    expect(JSON.stringify(offer())).not.toContain('lockId')
}

const path = { id: 'path', kind: 'path', x: 3, y: 3 } as const
function warehouse(chestX?: number): PlotBlueprint {
    return {
        version: 1,
        width: 4,
        height: 4,
        name: 'Пристройка',
        pieces:
            chestX === undefined
                ? [path]
                : [path, { id: 'cache', kind: 'chest', x: chestX, y: 3 }],
    }
}

function completedWarehouse() {
    const f = constructionFixture({
        blueprint: warehouse(1),
        revisions: [warehouse(2), warehouse()],
    })
    const { send, planner, owner, plot, site } = f
    send(planner, f.place)
    f.deliver(owner)
    send(owner, { ...site(), type: 'plot_work', requestId: 'build' })
    f.until(() => plot().complete)
    owner.setPath(
        f.navigation.findPathWorld(owner.position, owner.spawnPosition)
    )
    f.until(() => !owner.hasPath())
    const chestId = plot().id + ':cache'
    const open = () =>
        f.game.chestActions.handleResult(
            owner,
            { type: 'open_chest', chestId },
            f.now()
        )
    return { ...f, chestId, open }
}

it('applies the latest deed and revision at the marker, moves a full chest privately and requires an empty chest for demolition', () => {
    const f = completedWarehouse()
    const { planner, owner, view, plot, send, site, snapshot, chestId, game } =
        f
    const original = site()
    const move = {
        ...original,
        type: 'plot_revise',
        requestId: 'move',
        blueprint: warehouse(2),
    } as const
    send(owner, { ...move, requestId: 'before' }, false)
    expect(view().plots[0]?.canEdit).toBe(true)
    gift(f, planner, owner)
    expect(view().plots[0]?.canEdit).toBe(false)
    expect(view(owner).plots[0]?.canEdit).toBe(true)
    send(planner, move, false)
    expect(view(planner).construction.feedback?.message).toBe(
        'Для правки нужна грамота.'
    )
    expect(plot().revision).toBe(original.revision)
    const loot = createItemInstance('fiber')
    owner.inventory.push(loot)
    expect(f.open().chest?.items).toEqual([])
    const put = {
        type: 'put_chest_item',
        chestId,
        itemInstanceId: loot.instanceId,
    } as const
    expect(game.chestActions.handleResult(owner, put, f.now()).accepted).toBe(
        true
    )
    expect(snapshot(owner).chest?.items).toEqual([snapshotItem(loot)])
    expect(snapshot(planner).chest).toBeNull()
    expect(JSON.stringify(snapshot(planner))).not.toContain(loot.instanceId)
    send(owner, move)
    send(owner, move)
    expect(plot().revision).toBe(original.revision + 1)
    expect(plot().built.find((p) => p.id === 'cache')?.x).toBe(2)
    expect(snapshot(owner).chest).toBeNull()
    const y = plot().y + 3
    expect(f.navigation.isSolidTile({ x: plot().x + 1, y })).toBe(false)
    expect(f.navigation.isSolidTile({ x: plot().x + 2, y })).toBe(true)
    const remove = { ...move, blueprint: warehouse(), requestId: 'stale' }
    send(owner, remove, false)
    expect(view(owner).construction.feedback?.message).toBe('Проект устарел.')
    send(owner, { ...remove, ...site(), requestId: 'full' }, false)
    expect(f.open().chest?.items).toEqual([snapshotItem(loot)])
    expect(JSON.stringify(snapshot(planner))).not.toContain(loot.instanceId)
    const take = { type: 'take_all_chest_items', chestId } as const
    expect(game.chestActions.handleResult(owner, take, f.now()).accepted).toBe(
        true
    )
    send(owner, { ...remove, ...site(), requestId: 'empty' })
    expect(plot().revision).toBe(original.revision + 2)
    expect(plot().built).toEqual([path])
    expect(f.open().accepted).toBe(false)
    expect(owner.inventory).toContainEqual(loot)
    expect(f.navigation.isSolidTile({ x: plot().x + 2, y })).toBe(false)
    expect(view().construction.planning).toBe(1)
    expect(view(owner).construction.building).toBe(2)
})

function keyedHouse() {
    const f = constructionFixture({ standard: true })
    const { planner, owner, plot, send, site, navigation } = f
    send(planner, f.place)
    f.deliver(owner)
    send(planner, { ...site(), type: 'plot_work', requestId: 'build' })
    f.until(() => plot().complete)
    const door = required(
        navigation.doorAt(
            navigation.tileToWorld({ x: plot().x + 2, y: plot().y + 3 })
        )
    )
    planner.setPath(
        navigation.findPathWorld(planner.position, planner.spawnPosition)
    )
    f.until(() => !planner.hasPath())
    const claim = {
        type: 'world_interact',
        objectId: door.id,
        doorAction: 'claim_key',
    } as const
    expect(f.game.requestAdventure(planner, claim, f.now()).accepted).toBe(true)
    return { ...f, lock: required(door.lock) }
}

it('preserves the deed and key instances through a voluntary exchange and separate successful thefts', () => {
    const f = keyedHouse()
    const { planner, owner, view, lock, send, site } = f
    const before = planner.inventory.map((i) => ({ ...i }))
    gift(f, planner, owner)
    expect(owner.inventory).toEqual(before)
    expect(hasKey(owner, lock)).toBe(true)
    expect(hasDeed(owner, site().plotId)).toBe(true)
    expect(JSON.stringify(f.snapshot(owner))).not.toContain(
        required(lock.lockId)
    )
    const pieces = house.pieces.filter((p) => p.kind !== 'lock')
    send(
        owner,
        {
            ...site(),
            type: 'plot_revise',
            requestId: 'bypass',
            blueprint: { ...house, pieces },
        },
        false
    )
    expect(f.plot().built.some((p) => p.kind === 'lock')).toBe(true)
    expect(view(owner).construction.feedback?.message).toBe(
        'Сначала освободите объекты.'
    )
    planner.movement.mode = 'sneaking'
    function steal() {
        const rolls = [0.99, 0]
        f.theft.handle(
            planner,
            { type: 'steal', targetId: owner.id },
            {
                characters: [planner, owner],
                navigation: f.navigation,
                now: f.now(),
                random: () => rolls.shift() ?? 0.99,
            }
        )
    }
    steal()
    expect(view(owner).plots[0]?.canEdit).toBe(false)
    expect(view().plots[0]?.canEdit).toBe(true)
    expect(hasKey(planner, lock)).toBe(false)
    expect(hasKey(owner, lock)).toBe(true)
    f.tick(THEFT_RULES.pairCooldownMs)
    steal()
    expect(hasKey(planner, lock)).toBe(true)
    expect(hasKey(owner, lock)).toBe(false)
    expect(planner.inventory).toEqual(before)
    expect(owner.inventory).toEqual([])
})
