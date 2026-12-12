import { createAdminTranslator } from '@/shared/lib/i18n'

export const tRelationships = createAdminTranslator('relationships', {
    npcsAndPlayers: ['NPCs and players', 'NPC и игроки'],
    npcsOnly: ['NPCs only', 'Только NPC'],
    playersOnly: ['Players only', 'Только игроки'],
    allLocations: ['All locations', 'Все локации'],
    noMatchingPeople: ['No matching people.', 'Подходящих участников нет.'],
    unknownLegend: [
        '— no acquaintance or information',
        '— нет знакомства и сведений',
    ],
    neutralLegend: ['· 0 neutral', '· 0 нейтрально'],
    positiveLegend: ['· positive', '· благоприятно'],
    negativeLegend: ['· negative', '· неблагоприятно'],
    chooseCell: [
        'Choose a cell to see the relationship in both directions and its sources.',
        'Выберите ячейку, чтобы посмотреть оба направления связи и источники сведений ниже.',
    ],
    from: ['From', 'От кого'],
    fromNameOrId: ['From · name or ID', 'От кого · имя или ID'],
    to: ['To', 'К кому'],
    toNameOrId: ['To · name or ID', 'К кому · имя или ID'],
    people: ['People', 'Участники'],
    location: ['Location', 'Локация'],
    previousRows: ['Previous rows', 'Предыдущие строки'],
    nextRows: ['Next rows', 'Следующие строки'],
    previousColumns: ['Previous columns', 'Предыдущие столбцы'],
    nextColumns: ['Next columns', 'Следующие столбцы'],
    matrixLabel: [
        'Relationships from row to column',
        'Отношения от строки к столбцу',
    ],
    sameCharacter: ['Same character', 'Сам персонаж'],
    acquainted: ['Acquainted', 'Знакомы'],
    informationAvailable: ['Information available', 'Есть сведения'],
    notAcquainted: ['Not acquainted', 'Не знакомы'],
    peopleCount: ['People: {count} · {time}', '{count} участников · {time}'],
    rowPageRange: [
        'Rows {first}–{last} of {total}',
        'Строки {first}–{last} из {total}',
    ],
    columnPageRange: [
        'Columns {first}–{last} of {total}',
        'Столбцы {first}–{last} из {total}',
    ],
})
