import { NPC_NAMES } from '@my-game-ratata/contracts'

/** Tile fallbacks are used only by custom maps without semantic anchors. */
export const gateGuards = [
    { id: 'npc_guard_1', direction: 'north', tile: { x: 46, y: 13 } },
    { id: 'npc_guard_east', direction: 'east', tile: { x: 83, y: 38 } },
    { id: 'npc_guard_south', direction: 'south', tile: { x: 50, y: 66 } },
    { id: 'npc_guard_west', direction: 'west', tile: { x: 13, y: 42 } },
] as const

export const gateGuardIds = new Set<string>(gateGuards.map(({ id }) => id))
export function gateGuardNames(id: (typeof gateGuards)[number]['id']) {
    const [ru, en] = NPC_NAMES[id]
    return [
        ru.slice(ru.indexOf(' ') + 1),
        en.slice(en.indexOf(' ') + 1),
    ] as const
}
