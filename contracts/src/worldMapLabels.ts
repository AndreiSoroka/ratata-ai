export type MapTextPair = readonly [russian: string, english: string]

export const abandonedFarmSign = {
    name: ['Заброшенная ферма', 'Abandoned Farm'],
    text: [
        'Расчистите заросшую грядку, чтобы посеять пшеницу. Грядки здесь общие.',
        'Clear an overgrown bed before sowing wheat. These beds are shared.',
    ],
} as const

export const DEBUG_COMBAT_CAVE_ID = 'dungeon-debug-combat'
export const DEBUG_PROCEDURAL_CAVE_ID = 'dungeon-debug-procedural'

export const worldDungeonNames = {
    'dungeon-small': ['Старый склеп', 'Old Crypt'],
    'dungeon-medium-1': ['Подземелье дозорных', 'Watchers’ Dungeon'],
    'dungeon-medium-2': ['Залы под руинами', 'Halls Beneath the Ruins'],
    'dungeon-large': ['Глубокие катакомбы', 'Deep Catacombs'],
    'dungeon-debug-shallow': ['Пещера в одну комнату', 'Single-Room Cave'],
    'dungeon-debug-deep': ['Глубокая пещера', 'Deep Cave'],
    'dungeon-debug-deepest': ['Очень глубокая пещера', 'Very Deep Cave'],
    [DEBUG_COMBAT_CAVE_ID]: ['Боевая пещера', 'Combat Cave'],
    [DEBUG_PROCEDURAL_CAVE_ID]: ['Сгенерированная пещера', 'Generated Cave'],
} as const satisfies Record<string, MapTextPair>

export const worldMapLabels = {
    'barrel.name': ['Бочка общих припасов', 'Shared Supplies Barrel'],
    'barrel.text': [
        'Общие припасы путников. Открой бочку, чтобы осмотреть или переложить вещи.',
        'Supplies shared by travelers. Open the barrel to inspect or move items.',
    ],
    'jar.name': ['Кувшин', 'Jar'],
    'tub.name': ['Кадка', 'Tub'],
    'dresser.name': ['Комод', 'Dresser'],
    'crate.name': ['Ящик', 'Crate'],
    'well.name': ['Колодец', 'Well'],
    'wallTorch.name': ['Настенный факел', 'Wall torch'],
    'spring.name': ['Подземный источник', 'Cave spring'],
    'spring.text': [
        'Вода стекает по каменной стене.',
        'Water runs down the stone wall.',
    ],
    'water.name': ['Чистая вода', 'Fresh Water'],
    'water.text': [
        'Прохладная вода помогает перевести дух.',
        'Cool water helps you catch your breath.',
    ],
    'trough.name': ['Поилка с водой', 'Water Trough'],
    'trough.text': [
        'Чистая вода для путников и животных.',
        'Clean water for travelers and animals.',
    ],
    'pond.name': ['Вода у берега', 'Water at the Shore'],
    'pond.text': [
        'У любого доступного берега этого небольшого пруда можно зачерпнуть воды.',
        'Draw water from any accessible part of this small pond’s shore.',
    ],
    'questBoard.name': ['Доска заказов', 'Quest Board'],
    'bell.name': ['Колокол памяти', 'Bell of Memory'],
    'bell.text': [
        'Колокол памяти в часовне Новогорода.',
        'The Bell of Memory in Novogorod’s chapel.',
    ],
    'houseDoor.name': ['Дверь дома', 'House Door'],
    'dungeonDoor.name': ['Дверь подземелья', 'Dungeon Door'],
    'herbalistHouse.name': ['Дом травницы', 'Herbalist’s House'],
    'bakerHouse.name': ['Дом пекаря', 'Baker’s House'],
    'cartographerHouse.name': ['Дом картографа', 'Cartographer’s House'],
    'weaverHouse.name': ['Дом ткача', 'Weaver’s House'],
    'farmBarn.name': ['Фермерский амбар', 'Farm Barn'],
    'abandonedFarmBarn.name': ['Заброшенный амбар', 'Abandoned Barn'],
    'furnace.name': ['Печь', 'Furnace'],
    'oven.name': ['Хлебная печь', 'Baking Oven'],
    'debugOrientation.name': ['Полигон', 'Proving Grounds'],
    'debugOrientation.text': [
        'Север: пещеры, торговцы и Колокол. Запад: тренировочная площадка и Савва. Восток: травы и водоёмы. Юг: камни опыта. Юго-восток: роща. Юго-запад: хранилища.',
        'North: caves, merchants, and the Bell. West: training yard and Savva. East: herbs and ponds. South: experience stones. Southeast: grove. Southwest: storage.',
    ],
    'debugCombat.name': ['Тренировочная площадка', 'Training Yard'],
    'debugCombat.text': [
        'На площадке можно отрабатывать удары на манекене.',
        'Practice your attacks on the dummy in the yard.',
    ],
    'debugHerbs.name': ['Травы', 'Herbs'],
    'debugHerbs.text': [
        'За забором четыре вида трав. Собери по образцу и покажи их Злате.',
        'Four kinds of herbs grow beyond the fence. Take a sample of each to Zlata.',
    ],
    'debugSavva.name': ['Савва', 'Savva'],
    'debugSavva.text': [
        'За забором убежище Саввы, его стража и сундук.',
        'Savva’s refuge, his guards, and a chest lie beyond the fence.',
    ],
    'debugStorage.name': ['Хранилища', 'Storage'],
    'debugStorage.text': [
        'Вдоль дорожки стоят сундук, кувшин, кадка, комод, бочка и ящик. В кувшине почти нет места, а ящик пуст.',
        'The path leads past a chest, jar, tub, dresser, barrel, and crate. The jar is nearly full and the crate is empty.',
    ],
    'debugMastery.name': ['Камни опыта', 'Experience Stones'],
    'debugMastery.text': [
        'Подойди к камню и нажми на него или выбери его клавишей Tab и нажми F. Камень даст опыт до следующего уровня своего созвездия. Используй его повторно для следующих уровней.',
        'Approach a stone and click it, or select it with Tab and press F. It gives enough experience for the next level of its constellation. Use it again for more levels.',
    ],
    'debugBell.text': [
        'Колокол памяти на полигоне.',
        'The Bell of Memory at the proving grounds.',
    ],
    'dungeon-debug-shallow.name': worldDungeonNames['dungeon-debug-shallow'],
    'dungeon-debug-deep.name': worldDungeonNames['dungeon-debug-deep'],
    'dungeon-debug-deepest.name': worldDungeonNames['dungeon-debug-deepest'],
    [`${DEBUG_COMBAT_CAVE_ID}.name`]: worldDungeonNames[DEBUG_COMBAT_CAVE_ID],
    [`${DEBUG_PROCEDURAL_CAVE_ID}.name`]:
        worldDungeonNames[DEBUG_PROCEDURAL_CAVE_ID],
    'debugProceduralCave.text': [
        'Пять этажей по девять комнат. Планировка, тайники и опасности определяются сидом мира.',
        'Five floors with nine rooms each. The world seed determines the layout, secrets and hazards.',
    ],
    'debugCombatCave.text': [
        'За четырьмя дверями слева направо — скелет, жирный зомби, слизень и скелет без оружия.',
        'Behind the four doors from left to right are a skeleton, a fat zombie, a slime, and an unarmed skeleton.',
    ],
    'debugCombatCave.armedSkeletonDoor.name': [
        'Скелет с мечом',
        'Sword-Wielding Skeleton',
    ],
    'debugCombatCave.fatZombieDoor.name': ['Жирный зомби', 'Fat Zombie'],
    'debugCombatCave.slimeDoor.name': ['Слизень', 'Slime'],
    'debugCombatCave.unarmedSkeletonDoor.name': [
        'Скелет без оружия',
        'Unarmed Skeleton',
    ],
    'debugDungeon1.text': [
        'Этажей: 1. На последнем этаже есть скрытый проход.',
        'Floors: 1. There is a secret passage on the final floor.',
    ],
    'debugDungeon2.text': [
        'Этажей: 2. На последнем этаже есть скрытый проход.',
        'Floors: 2. There is a secret passage on the final floor.',
    ],
    'debugDungeon3.text': [
        'Этажей: 3. На последнем этаже есть скрытый проход.',
        'Floors: 3. There is a secret passage on the final floor.',
    ],
    'debugSecret.name': ['Тут скрытый проход', 'Secret Passage Here'],
    'debugCollapse.name': [
        'Осторожно, непрочный пол',
        'Warning: Fragile Floor',
    ],
    'debugCollapse60.text': [
        'Восточная клетка проваливается под весом от 60 кг. Пол можно проломить ударом без оружия или ударом по воздуху.',
        'The tile immediately east collapses under 60 kg or more. Break it with an unarmed hit or a strike into empty space.',
    ],
    'debugCollapse70.text': [
        'Восточная клетка проваливается под весом от 70 кг. Пол можно проломить ударом без оружия или ударом по воздуху.',
        'The tile immediately east collapses under 70 kg or more. Break it with an unarmed hit or a strike into empty space.',
    ],
    'debugSpikes.name': ['Осторожно, шипы', 'Warning: Floor Spikes'],
    'debugSpikes.text': [
        'Наступи на клетку сразу к востоку от таблички, чтобы испытать ловушку. Из пола выскочат шипы. Перед испытанием надень броню.',
        'Step on the tile immediately east of the sign to test the trap. Spikes will shoot up from the floor. Put on armour before testing.',
    ],
} as const satisfies Record<string, MapTextPair>

export type WorldMapLabel = keyof typeof worldMapLabels

export function worldMapLabelKey(
    id: WorldMapLabel
): `authored.map.${WorldMapLabel}` {
    return `authored.map.${id}`
}
