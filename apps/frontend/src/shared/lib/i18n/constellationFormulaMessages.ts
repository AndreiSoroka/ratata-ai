export const constellationFormulaMessages = {
    ovenRecipe: ['Печной рецепт', 'Oven recipe'],
    bakingChance: ['Шанс успеха выпечки', 'Baking success chance'],
    bakingDuration: ['Время выпечки, с', 'Baking time, s'],
    foodShelfLife: ['Срок хранения выпечки', 'Baked goods shelf life'],
    foodHealingBonus: ['Дополнительное лечение едой', 'Additional healing from food'],
    distanceCells: [
        '{count} клетка | {count} клетки | {count} клеток',
        '{count} tile | {count} tiles',
    ],
    fractionalCells: ['{count} клетки', '{count} tiles'],
    distancePixels: ['{distance} px', '{distance} px'],
    fireboltName: ['Огненной стрелы', 'Firebolt'],
    greaterFireballName: ['Большого огненного шара', 'Greater Fireball'],
    spellDamage: ['Урон {name}', '{name} damage'],
    spellDamageMultiplier: ['Множитель урона {name}', '{name} damage multiplier'],
    spellRange: ['Дальность {name}', '{name} range'],
    blastRadius: ['Радиус взрыва, кл.', 'Blast radius, tiles'],
    spellCost: ['Цена заклинания, MP', 'Spell cost, MP'],
    spellWindup: ['Подготовка заклинания, мс', 'Spell windup, ms'],
    spellCooldown: ['Кулдаун заклинания, мс', 'Spell cooldown, ms'],
    spellDamageDefense: [
        'Урон может быть поглощён Барьером. Отдельных бросков крита и уклонения нет.',
        'Barrier can absorb the damage. This damage does not roll for critical hits or dodges separately.',
    ],
    runicEchoCharge: [
        'Полезное попадание создаёт заряд «Рунического эха»: следующий Быстрый выстрел на 10% сильнее в течение 5 секунд.',
        'A productive hit grants a Runic Echo charge. The next Quick Shot deals 10% more damage within 5 seconds.',
    ],
    manaFractionCost: ['Цена, % максимальной маны', 'Cost, % of maximum mana'],
    castCost: ['Цена применения, MP', 'Cast cost, MP'],
    magicAttackDefense: [
        'Уклонение проверяется до крита. Барьер может поглотить весь рассчитанный урон.',
        'Dodge is checked before a critical hit. Barrier can absorb all the damage.',
    ],
    chainsCritical: [
        'Если в момент попадания цель скована Оковами, удар, стрела, Искра или огненный взрыв гарантированно наносит критический урон. Множитель крита применяется к максимальному базовому урону.',
        'If Chains bind the target at impact, melee attacks, arrows, Spark and fire blasts always score a critical hit. The critical multiplier applies to maximum base damage.',
    ],
    roundNearestInteger: ['Округление до ближайшего целого.', 'Round to the nearest integer.'],
    sparkDamage: ['Рассчитанный урон Искры', 'Calculated Spark damage'],
    sparkBaseRoll: [
        'Целочисленный бросок базового урона Искры.',
        'Spark’s integer base damage roll.',
    ],
    criticalMultiplier: [
        'Множитель критического урона; без крита равен 1.',
        'Critical damage multiplier. It is 1 on a regular hit.',
    ],
    otherAttackModifiers: [
        'Остальные действующие множители атаки.',
        'Other applicable attack multipliers.',
    ],
    sparkRange: ['Дальность Искры, пиксели', 'Spark range, pixels'],
    sparkBaseRange: [
        'Исходная дальность Искры в мировых пикселях.',
        'Spark’s base range in world pixels.',
    ],
    mapTileWidth: [
        'Ширина клетки текущей карты в мировых пикселях.',
        'Width of a tile on the current map in world pixels.',
    ],
    sparkGeometry: [
        'Препятствия, направление и границы коридора по-прежнему проверяются сервером.',
        'The server checks obstacles, direction, and the edges of the hit corridor.',
    ],
    sparkCost: ['Цена Искры, MP', 'Spark cost, MP'],
    energyUnchanged: ['Цена энергии не меняется.', 'The upgrade changes only the mana cost.'],
    barrierAbsorption: ['Поглощение одного попадания', 'Absorption per hit'],
    incomingDamage: ['Входящий урон до Барьера.', 'Incoming damage before Barrier.'],
    currentMana: ['Текущий запас маны.', 'Current mana.'],
    barrierBaseCost: [
        'Без звезды Барьер расходует 1 MP за единицу урона. Пока он активен, мана не восстанавливается.',
        'Barrier spends 1 MP per point of damage without this star. Mana regeneration pauses while Barrier is active.',
    ],
    barrierDuration: ['Длительность Барьера, мс', 'Barrier duration, ms'],
    barrierCanEndEarly: [
        'Барьер заканчивается раньше, если мана исчерпана.',
        'Barrier ends early if the caster runs out of mana.',
    ],
    calculatedBlastDamage: [
        'Урон взрыва до крита и защиты',
        'Blast damage before critical hits and defenses',
    ],
    fireBaseRoll: [
        'Базовый урон Огненной стрелы или Большого огненного шара.',
        'Base damage of Firebolt or Greater Fireball.',
    ],
    blastBonus: [
        'Бонус применяется к урону взрыва. Отдельного броска на крит и уклонение нет.',
        'The bonus applies to blast damage. The blast uses no separate critical hit or dodge roll.',
    ],
    chainsChannelCost: ['Расход маны за поддержание Оков', 'Mana spent channeling Chains'],
    channelSeconds: ['Длительность поддержания в секундах.', 'Channel duration in seconds.'],
    manaEconomyMultiplier: [
        'Множитель стоимости от Контроля маны.',
        'Cost multiplier from Mana Control.',
    ],
    chainsCostNote: [
        'Цена запуска списывается отдельно. Во время канала мана не восстанавливается.',
        'Pay the initial cost separately. Mana regeneration pauses during the channel.',
    ],
    maxDuration: ['Максимальная длительность, мс', 'Maximum duration, ms'],
    chainsPartyMovement: [
        'Шанс свободного движения живого участника отряда',
        'Chance a living party member can move freely',
    ],
    chainsPartyNote: [
        'Ваши Оковы не сковывают вас и живых участников отряда. Чужие Оковы по-прежнему опасны.',
        'Your Chains leave you and living party members unbound. Another caster’s Chains can still bind you.',
    ],
    blinkMaxRange: ['Максимальная длина скачка', 'Maximum Blink distance'],
    tileWidth: ['Ширина клетки в мировых пикселях.', 'Tile width in world pixels.'],
    dispelRadius: ['Радиус рассеивания', 'Dispel radius'],
    portalCostBeforeRounding: ['Цена Портала до округления', 'Portal cost before rounding'],
    casterMaxMana: ['Максимальный запас маны мага.', 'Maximum mana of the caster.'],
    portalCostNote: [
        'Цена округляется вверх и оплачивается при открытии портала.',
        'The cost rounds up and is paid when the portal opens.',
    ],
    spellManaMultiplier: ['Множитель расхода маны заклинаний', 'Spell mana cost multiplier'],
    spellManaMultiplierNote: [
        'Действует высшая ступень. Разовые цены округляются вверх. Цена поглощения урона Барьером определяется отдельно.',
        'The highest rank applies. One-time costs round up. Barrier absorption cost is calculated separately.',
    ],
    restManaMultiplier: [
        'Множитель восстановления маны в покое',
        'Mana recovery multiplier at rest',
    ],
    restManaMultiplierNote: [
        'Действует высшая ступень при стоянии вне боя.',
        'The highest rank applies while standing still outside combat.',
    ],
} as const
