import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'

import type { CompanionWorld } from './agentDecisions'
import type { GameCharacter } from './character'
import { ClericPatrol } from './clericPatrol'
import { supportPrayerDecision } from './clericPolicy'
import type { CharacterController } from './controllers'
import type { GameRoom } from './room'

export class ClericController implements CharacterController {
    public readonly observesWhileCasting = true
    private readonly patrol = new ClericPatrol()

    public update(character: GameCharacter, room: GameRoom, now: number): void {
        const world: CompanionWorld = room
        if (
            world.requestAbility === undefined ||
            character.controllerKind === 'network_player' ||
            character.soul.controlSource !== 'script'
        ) {
            return
        }
        const context = world.abilityContextFor?.(character, now) ?? {
            characters: world.charactersFor?.(character) ?? [],
            navigation: world.navigationFor(character),
            now,
        }
        const request = world.requestAbility.bind(world)
        if (
            character.id === 'npc_cleric_1' &&
            character.locationId === CENTER_LOCATION_ID
        ) {
            this.patrol.advance(character, context, (message) => {
                room.publishEvents(request(character, message, now))
            })
            return
        }
        room.publishEvents(supportPrayerDecision(character, context, request))
    }
}
