import { HERO_REVIVAL_WINDOW_MS } from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { satietyPoints } from '../src/game/characterHunger'
import { advanceRevive } from '../src/game/characterLife'
import { environmentalDeathEvent } from '../src/game/damageEvents'
import { required } from './containerTestHelpers'
import { joinScenarioRoom, openCityScenarioRoom } from './scenarioRoomHelpers'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it.each(['npc_veteran_1', 'player'] as const)(
    'selects %s in the observer snapshot and revives that identity with exactly 5 percent food',
    (kind) => {
        const room = openCityScenarioRoom()
        try {
            const owner = joinScenarioRoom(room, 'Helper', 'cleric')
            const { actor: helper } = owner
            const player = joinScenarioRoom(room, 'Traveler', 'ranger').actor
            const bran = required(room.getCharacter('npc_veteran_1'))
            const target = kind === 'player' ? player : bran
            const other = target === player ? bran : player
            const now = room.gameplayNow()
            for (const actor of [bran, player]) {
                actor.position = { ...helper.position }
                actor.applyDamage(actor.hp, now)
                room.publishEvents([environmentalDeathEvent(actor, now)])
            }
            const view = room.snapshot(now, helper.locationId, helper.id)
            const selected = required(
                view.characters.find((c) => c.id === target.id)
            )
            expect(selected.life?.reviveMsLeft).toBe(HERO_REVIVAL_WINDOW_MS)
            const command = {
                type: 'use_ability',
                abilityId: 'pray',
                intent: { mode: 'revive', targetId: selected.id },
            } as const
            owner.send(command)
            const cast = required(helper.abilities.casting ?? undefined)
            expect(cast.targetId).toBe(target.id)
            owner.send(command)
            const end = cast.completesAt
            const events = advanceRevive(
                helper,
                (id) => room.getCharacter(id),
                end,
                () => 0,
                room.abilityContextFor(helper, end)
            )
            expect(
                events.filter((event) => event.kind === 'revive')
            ).toHaveLength(1)
            expect(target.alive).toBe(true)
            expect(satietyPoints(target)).toBe(5)
            expect(room.getCharacter(selected.id)).toBe(target)
            expect(other.alive).toBe(false)
        } finally {
            room.stop()
        }
    }
)
