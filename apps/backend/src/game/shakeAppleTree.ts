import {
    type AdventureResourceNode,
    authoredPhrase,
    type GameEventPayload,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { dropRipeApple, type HarvestDrops } from './harvestYield'
import { setNotice } from './notices'
import { canPerformSkillAction } from './skillProgression'
import { workAnimation } from './workAnimation'
import { parkCart } from './worldCart'

export function shakeAppleTree(
    actor: GameCharacter,
    state: PlayerAdventure,
    node: AdventureResourceNode,
    now: number,
    duration: number,
    drops?: HarvestDrops
): GameEventPayload[] {
    if (drops === undefined || !canPerformSkillAction(actor, now)) {
        return []
    }
    const fruit = dropRipeApple(actor, node, now, drops)
    if (fruit === undefined) {
        return []
    }
    parkCart(actor)
    workAnimation(actor, state, now, duration)
    const notice = authoredPhrase('resource.appleFell')
    setNotice(state, notice.text, notice.textMessage)
    return [
        {
            kind: 'apple_shake',
            actorId: actor.id,
            nodeId: node.id,
            ...fruit,
            audienceIds: [actor.id],
            ...notice,
        },
    ]
}
