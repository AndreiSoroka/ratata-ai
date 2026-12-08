import {
    authoredRussian,
    type MarketClientMessage,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { assignedFarmCity, CITY_FARM_SUPPLIERS } from './cityFarmSupplyData'
import { cityTradeRefusal } from './crimeRules'
import { isIssuedFieldWorkerEquipment } from './workerEquipment'

export function marketServiceRefusal(
    actor: GameCharacter,
    message: MarketClientMessage,
    bellRefusal: string | undefined
): string | undefined {
    if (
        bellRefusal === authoredRussian('trade.bellSilent') &&
        isMunicipalSupplyService(actor, message)
    ) {
        return cityTradeRefusal(actor)
    }
    return bellRefusal ?? cityTradeRefusal(actor)
}

function isMunicipalSupplyService(
    actor: GameCharacter,
    message: MarketClientMessage
): boolean {
    if (message.type === 'market_trade') {
        return (
            message.side === 'sell' &&
            message.itemId === 'grain' &&
            assignedFarmCity(actor) === actor.locationId &&
            CITY_FARM_SUPPLIERS.some(
                ({ cityId, npcId }) =>
                    cityId === actor.locationId && npcId === message.npcId
            )
        )
    }
    if (
        message.npcId !== 'npc_smith_1' ||
        message.expectedTotal !== 0 ||
        actor.locationId !== actor.spawnLocationId ||
        !actor.tags.has(`worker.city.${actor.locationId}`) ||
        message.instanceIds.length === 0
    ) {
        return false
    }
    const issued = [
        ...actor.inventory,
        ...Object.values(actor.equipment),
    ].filter((item) => isIssuedFieldWorkerEquipment(actor, item))
    return message.instanceIds.every((instanceId) =>
        issued.some((item) => item.instanceId === instanceId)
    )
}
