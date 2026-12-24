import { type LocalizedMessage, localizedTextPair } from './locales'
import { GENERATED_NPC_NAMES, npcNameMessage } from './npcNames'
import { npcStatusText } from './npcStatusText'
import type { WorkRequestSnapshot } from './workerRequests'
import {
    getWorldLocationDefinition,
    WORLD_LOCATION_ENGLISH_NAMES,
} from './world'

type Pair = readonly [russian: string, english: string]

export const npcQuestText = {
    ...npcStatusText,
    'authored.npc.quest.visitObjective': [
        'Посетить: {place}',
        'Visit {place}.',
    ],
    'authored.npc.quest.inspectObjective': [
        'Расспросить по поручению: {target}{location}{question}. Вернуться с отчётом к {issuer}.',
        'Ask {target}{location}{question}. Report back to {issuer}.',
    ],
    'authored.npc.quest.notOffered': [
        'Этот договор не выдавался этому собеседнику.',
        'This contract was issued to a different player.',
    ],
    'authored.npc.quest.confirmOnly': [
        'Это действие требует окна подтверждения разговора.',
        'Confirm this action in the conversation window.',
    ],
    'authored.npc.quest.requestConfirmation': [
        'Попросите сдачу в разговоре с заказчиком рядом.',
        'Speak to the nearby quest giver to turn in the quest.',
    ],
    'authored.npc.quest.unavailable': [
        'Договор недоступен.',
        'The contract is unavailable.',
    ],
    'authored.npc.quest.offerUnavailable': [
        'Предложение недоступно.',
        'The offer is unavailable.',
    ],
    'authored.npc.quest.outdatedOffer': [
        'Предложение или собеседник уже недоступны.',
        'The offer or quest giver is no longer available.',
    ],
    'authored.npc.quest.turnInUnavailable': [
        'Сдача пока недоступна.',
        'The quest cannot be turned in yet.',
    ],
    'authored.npc.quest.cannotTurnIn': [
        'Сдача недоступна.',
        'The quest cannot be turned in.',
    ],
    'authored.npc.quest.rewardLost': [
        'Зарезервированная награда недоступна. Договор пока нельзя сдать.',
        'The reserved reward is unavailable. The quest cannot be turned in yet.',
    ],
    'authored.npc.quest.turnInNotReady': [
        'Условия ещё не выполнены или договор уже сдан.',
        'The requirements are incomplete or the quest has already been turned in.',
    ],
    'authored.npc.quest.turnInOutOfReach': [
        'Условия ещё не выполнены или заказчик далеко.',
        'Complete the requirements and approach the quest giver.',
    ],
    'authored.npc.quest.turnInExpired': [
        'Окно сдачи устарело. Поговорите с заказчиком снова.',
        'The confirmation has expired. Speak to the quest giver again.',
    ],
    'authored.npc.quest.notYourConfirmation': [
        'Подтверждение вам недоступно.',
        'This confirmation is unavailable to you.',
    ],
    'authored.npc.quest.issuerUnavailable': [
        'Заказчик недоступен.',
        'The quest giver is unavailable.',
    ],
    'authored.npc.quest.itemsUnavailable': [
        'Передача не состоялась: проверьте вещи, вместимость и награду.',
        'The transfer failed. Check your items, available space and the reward.',
    ],
    'authored.npc.quest.settled': [
        'Договор выполнен. Имущество и награда переданы.',
        'Contract complete. Items and rewards were transferred.',
    ],
    'authored.npc.quest.alreadyRewarded': [
        'Награда уже передана.',
        'The reward has already been paid.',
    ],
    'authored.npc.quest.worldStopped': [
        'Мир остановлен. Договор отменён.',
        'The world stopped. The contract was cancelled.',
    ],
    'authored.npc.quest.issuerDied': [
        'Заказчик погиб. Договор отменён; резерв освобождён.',
        'The quest giver died. The contract was cancelled and the reserved reward was released.',
    ],
    'authored.npc.quest.requiredPlayer': [
        'Предложение с кнопкой «Взять» можно отправить только живому подключённому игроку.',
        'This offer can only be made to a living, connected player.',
    ],
    'authored.npc.quest.cannotOffer': [
        'Не удаётся предложить задание этому собеседнику.',
        'This quest cannot be offered to the current player.',
    ],
    'authored.npc.quest.promisedItemLost': [
        'Обещанной вещи у заказчика нет.',
        'The quest giver no longer has the promised item.',
    ],
    'authored.npc.quest.workerUnavailable': [
        'Это обращение работника сейчас недоступно.',
        'This worker’s request is unavailable.',
    ],
    'authored.npc.quest.workerContact': [
        'Передать трофей клерку и сообщить о расчистке.',
        'Give the trophy to the clerk and report that the area is clear.',
    ],
    'authored.npc.quest.workerProofAccepted': [
        'Трофей принят; повторно приносить его не нужно.',
        'The trophy has been accepted. No additional trophy is needed.',
    ],
    'authored.npc.quest.workerReady': [
        'Работник проверил участок и вернулся. Мира подойдёт к исполнителю в городе и выдаст награду.',
        'The worker checked the site and returned. Mira will approach the quest holder in town and pay the reward.',
    ],
    'authored.npc.quest.workerAwaitReturn': [
        'Дождаться реальной проверки работы и возвращения работника',
        'Wait for the worker to check the site and return.',
    ],
    'authored.npc.quest.reported': [
        'Договор сдан, награда передана.',
        'The quest has been turned in and its reward paid.',
    ],
    'authored.npc.quest.returnToGiver': [
        'Вернуться к заказчику и попросить принять работу',
        'Return to the quest giver and ask to turn in the quest.',
    ],
    'authored.npc.quest.returnToNamedGiver': [
        'Вернуться к {issuer} и попросить принять работу.',
        'Return to {issuer} and ask to turn in the quest.',
    ],
    'authored.npc.quest.conditions': [
        'Выполнить условия поручения',
        'Complete the quest objectives.',
    ],
    'authored.npc.quest.contractConditions': [
        'Выполнить условия договора.',
        'Complete the contract objectives.',
    ],
    'authored.npc.quest.progress': [
        'Прогресс: {progress} / {goal}',
        'Progress: {progress} / {goal}',
    ],
    'authored.npc.quest.workerTitle': [
        'Вернуть к работе: {worker}',
        'Back to work: {worker}',
    ],
    'authored.npc.quest.workerDescription': [
        '{worker}: {enemy} мешает работе в {location}. Принесите один трофей, сообщите о расчистке, дождитесь проверочного рабочего рейса и возвращения работника.',
        '{worker} cannot work in {location} because of {enemy}. Bring one trophy, report that the area is clear, and wait for the worker to check the site and return.',
    ],
    'authored.guild.quest.workerTitle': [
        'Помочь вернуться к работе: {worker}',
        'Help {worker} get back to work',
    ],
    'authored.guild.quest.workerDescription': [
        '{worker} не может работать в {location}: мешает {enemy}. Принесите один трофей, сообщите о расчистке и дождитесь рабочего рейса.',
        '{worker} cannot work in {location} because of {enemy}. Bring one trophy, report that the area is clear, and wait for the worker to check the site.',
    ],
    'authored.quest.workerRouteDescription': [
        '{worker} заметил врага ({enemy}) в этой местности: {dangerLocation}. Опасность перекрыла путь к участку ({location}). Принесите один трофей, сообщите о расчистке и дождитесь, пока работник проверит участок и вернётся.',
        '{worker} spotted an enemy ({enemy}) in {dangerLocation}, blocking the way to the worksite in {location}. Bring one trophy, report that the area is clear, and wait for the worker to check the site and return.',
    ],
    'authored.guild.quest.slimeHuntTitle': [
        'Зачистка троп',
        'Clear the Trails',
    ],
    'authored.guild.quest.slimeHuntDescription': [
        'Принесите Мире три слизневых сердца. Подойдут любые свободные сердца, в том числе добытые заранее, купленные или полученные при обмене. В отряде заказ сдаёт лидер.',
        'Bring Mira three slime hearts. Any unreserved hearts count, including those collected earlier, bought or traded for. In a party, the leader turns in the order.',
    ],
    'authored.guild.quest.skeletonHuntTitle': [
        'Кости старого тракта',
        'Bones of the Old Road',
    ],
    'authored.guild.quest.skeletonHuntDescription': [
        'Принесите Мире две кости скелетов. Подойдут любые свободные кости, в том числе добытые заранее, купленные или полученные при обмене. В отряде заказ сдаёт лидер.',
        'Bring Mira two skeleton bones. Any unreserved bones count, including those collected earlier, bought or traded for. In a party, the leader turns in the order.',
    ],
    'authored.guild.quest.frontierTitle': [
        'Разведчики Пограничья',
        'Scouts of the Borderlands',
    ],
    'authored.guild.quest.frontierDescription': [
        'Исследуйте три разные земли за пределами Новогорода. Отряд делится результатами разведки.',
        'Explore three different lands outside Novogorod. The party shares its discoveries.',
    ],
    'authored.exchange.unavailable': [
        'Обмен недоступен.',
        'Trading is unavailable.',
    ],
} as const satisfies Readonly<Record<string, Pair>>

export function guildQuestText(
    name: 'slimeHunt' | 'skeletonHunt' | 'frontier'
) {
    const title = `authored.guild.quest.${name}Title` as const
    const description = `authored.guild.quest.${name}Description` as const
    return {
        title: npcQuestText[title][0],
        description: npcQuestText[description][0],
        titleMessage: { key: title },
        descriptionMessage: { key: description },
    }
}

const keysByText = new Map<string, string>(
    Object.entries(npcQuestText).map(([key, [russian]]) => [russian, key])
)

export function npcQuestMessage(
    text: string | null | undefined
): LocalizedMessage | undefined {
    const key = text == null ? undefined : keysByText.get(text)
    return key === undefined ? undefined : { key }
}

const workerEnemies: Partial<
    Record<
        WorkRequestSnapshot['requiredTrophyItemId'],
        { name: Pair; description: string }
    >
> = {
    slime_heart: {
        name: GENERATED_NPC_NAMES.slime,
        description: 'a hostile slime',
    },
    bone: { name: GENERATED_NPC_NAMES.skeleton, description: 'a skeleton' },
    wolf_fang: { name: GENERATED_NPC_NAMES.wolf, description: 'a wolf' },
}

export function workerEnemyMessage(request: WorkRequestSnapshot) {
    const name = workerEnemies[request.requiredTrophyItemId]?.name
    return localizedTextPair(
        request.enemyName,
        name?.[0] === request.enemyName ? name[1] : request.enemyName
    )
}

export function workerQuestMessages(
    request: WorkRequestSnapshot,
    source: 'npc' | 'guild'
) {
    const worker = npcNameMessage(request.workerId, request.workerName)
    const danger =
        request.dangerLocationId === undefined
            ? undefined
            : getWorldLocationDefinition(request.dangerLocationId)
    const messageParams = {
        worker,
        enemy: localizedTextPair(
            request.enemyName,
            workerEnemies[request.requiredTrophyItemId]?.description ??
                request.enemyName
        ),
        location: localizedTextPair(
            request.locationName,
            WORLD_LOCATION_ENGLISH_NAMES[request.locationId] ??
                request.locationName
        ),
        ...(danger === undefined
            ? {}
            : {
                  dangerLocation: localizedTextPair(
                      danger.name,
                      WORLD_LOCATION_ENGLISH_NAMES[danger.id] ?? danger.name
                  ),
              }),
    }
    return {
        titleMessage: {
            key: `authored.${source}.quest.workerTitle`,
            messageParams: { worker },
        },
        descriptionMessage: {
            key:
                danger === undefined
                    ? `authored.${source}.quest.workerDescription`
                    : 'authored.quest.workerRouteDescription',
            messageParams,
        },
    }
}
