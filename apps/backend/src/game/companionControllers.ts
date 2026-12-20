import type { GameCharacter } from './character'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import type { GameRoom } from './room'
import { advanceTravelFood } from './travelFood'

export class CompanionController implements CharacterController {
    public readonly observesWhileCasting = true

    public constructor(private readonly service: CompanionService) {}

    public update(character: GameCharacter, room: GameRoom, now: number): void {
        room.publishEvents(
            this.service.update(character, room, now, (leader) =>
                advanceTravelFood(character, room, now, leader)
            )
        )
    }
}

export class PolicyController implements CharacterController {
    public constructor(
        private readonly service: CompanionService,
        public readonly fallback: CharacterController
    ) {}

    public update(character: GameCharacter, room: GameRoom, now: number): void {
        const leased = this.service.blocksScenario(character, now, room)
        if (
            !leased &&
            (character.abilities.casting === null ||
                this.fallback.observesWhileCasting === true)
        ) {
            this.fallback.update(character, room, now)
        }
    }
}
