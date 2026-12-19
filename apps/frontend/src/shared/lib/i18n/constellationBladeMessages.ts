export const constellationBladeMessages = {
    contactDodge: [
        'Доступный шанс уклонения цели в процентах; в Глухой обороне равен нулю.',
        'The target’s available dodge chance in percent. It is zero in Defensive stance.',
    ],
    contactParry: [
        'Доступный шанс парирования цели в процентах, ограниченный остатком общего предела 95%.',
        'The target’s available parry chance in percent, limited by the remainder of the shared 95% cap.',
    ],
    contactCrit: [
        'Итоговый критический шанс атакующего в процентах.',
        'The attacker’s final critical hit chance in percent.',
    ],
    passiveSummary: [
        '100% применения изученного правила в подходящих условиях, без отдельного случайного броска звезды.',
        'A learned rule applies 100% of the time when its conditions are met. The star has no separate roll.',
    ],
    passiveNote: [
        'Попадание отдельно проверяет геометрию, уклонение, парирование, ресурсы и защиту цели; постоянный бонус не обещает успешную атаку.',
        'Each hit checks geometry, dodge, parry, resources and the target’s defenses separately. A permanent bonus does not guarantee a hit.',
    ],
    passiveFormula: [
        'Применение правила при выполненных условиях, %',
        'Rule applies when conditions are met, %',
    ],
    passiveCondition: [
        '1, когда изучение, оружие и условия правила соблюдены; иначе 0.',
        '1 when the skill is learned and its weapon and other requirements are met. Otherwise 0.',
    ],
    attackSummary: [
        'Каждая законная цель проходит собственную общую проверку контакта; одна цель поражается один раз за действие.',
        'Each eligible target gets a separate hit check and can be hit once per action.',
    ],
    attackExample: ['Без уклонения и парирования', 'Without dodge or parry'],
    attackExampleValue: [
        '100% допустимых контактов. Крит определяется отдельно для каждой цели.',
        '100% of eligible contacts hit. Critical hits are resolved separately for each target.',
    ],
    attackNote: [
        'Сначала проверяются жизнь, локация, исправный клинок, полная оплата, занятость, собственный откат, точная область и препятствия.',
        'The game first checks life status, location, a usable blade, full cost, other actions, the technique’s cooldown, the precise hit area and obstructions.',
    ],
    attackHitFormula: ['Попадание до поглощения, %', 'Hit chance before absorption, %'],
    criticalContactFormula: [
        'Критический контакт до поглощения, %',
        'Critical hit chance before absorption, %',
    ],
    criticalSummary: [
        'Звёзды точности повышают обычный шанс крита при ударе подходящим клинком.',
        'Precision stars increase the normal chance of a critical hit with an eligible blade.',
    ],
    criticalExample: [
        'Обычная человеческая основа с выбранными звёздами',
        'Standard human base chance with the selected stars',
    ],
    criticalNote: [
        'Для усиления нужен исправный нож или меч. Базовая человеческая вероятность — 15%, каждая звезда точности добавляет 5 п.п. Искра и Выстрел этого усиления не получают.',
        'The bonus requires a usable knife or sword. The human base chance is 15%, and each precision star adds 5 percentage points. Spark and Shot receive no bonus.',
    ],
    criticalFormula: ['Шанс крита, %', 'Critical hit chance, %'],
    criticalBase: ['Базовый критический шанс в процентах.', 'Base critical hit chance in percent.'],
    criticalBonus: [
        'Сумма изученных прибавок точности Клинка: 5 или 10 п.п.',
        'Total learned Blade precision bonus: 5 or 10 percentage points.',
    ],
    parrySummary: [
        'Парирование и уклонение — непересекающиеся исходы одного броска защиты.',
        'Parry and dodge are mutually exclusive outcomes of the same defense roll.',
    ],
    parryExample: [
        'Парирование без занимающего часть предела уклонения',
        'Parry when dodge uses none of the shared cap',
    ],
    parryWeaponNote: [
        'Нужен исправный нож или меч. Обычное парирование относится только к ближней физической доставке; Отвод стрелы работает только в Глухой обороне.',
        'Parry requires a usable knife or sword. Ordinary parry only applies to physical melee attacks. Arrow deflection works only in Defensive stance.',
    ],
    parryEnergyNote: [
        'Успех расходует 5 энергии. В обороне заранее требуется цена принятого удара; при нехватке стойка снимается до проверки этого контакта.',
        'A successful parry spends 5 energy. Defensive stance requires enough energy to take the hit. It ends before resolving the hit if energy is insufficient.',
    ],
    parryDefenseNote: [
        'В стойке уклонение отключено, магия её защитой не ослабляется. Последняя полностью оплаченная защита действует полностью.',
        'Defensive stance disables dodge and offers no protection from magic. The last defense you can pay for applies in full.',
    ],
    parryFormula: ['Доступный шанс парирования, %', 'Available parry chance, %'],
    parryRawChance: [
        'Итоговый шанс изученного парирования в процентах.',
        'Final chance from learned parry bonuses in percent.',
    ],
    stunSummary: [
        'Оплаченный обычный удар и Контрудар оглушают только после фактической потери HP у цели.',
        'A fully paid basic strike or Counterstrike can stun only if the target loses HP.',
    ],
    stunExample: [
        'Условная вероятность после подходящего попадания',
        'Conditional chance after an eligible hit',
    ],
    stunRankNote: [
        'База — 1%; ступени устанавливают 5%, 10% и 20%, без повторной прибавки базы. Оглушение длится 500 мс до сопротивления.',
        'The base chance is 1%. Higher ranks set it to 5%, 10% or 20%, with the base already included. Stun lasts 500 ms before resistance.',
    ],
    stunEligibilityNote: [
        'Полное поглощение без потери HP, ослабленный удар, действующий стан и двухсекундный иммунитет исключают оглушение. Размахи пассивный стан не применяют.',
        'A fully absorbed hit, a weakened strike, an existing stun or the two-second immunity prevents a stun. Swings do not apply the passive stun.',
    ],
    stunFormula: ['Шанс оглушения после контакта, %', 'Chance of stunning after contact, %'],
    stunRawChance: [
        'Текущий шанс: 0.01, 0.05, 0.10 или 0.20.',
        'Current chance: 0.01, 0.05, 0.10 or 0.20.',
    ],
    stunCondition: [
        '1 после подходящего урона HP без стана и иммунитета; иначе 0.',
        '1 after eligible HP damage to a target without stun or immunity. Otherwise 0.',
    ],
    counterSummary: [
        'После успешного парирования ответ происходит автоматически, если его условия соблюдены.',
        'After a successful parry, Counterstrike is automatic when its conditions are met.',
    ],
    counterCostNote: [
        'Контрудар расходует эффективную цену обычного удара, не ждёт и не создаёт откат, не изменяет собственный замах.',
        'Counterstrike costs the effective energy cost of a basic strike. It neither waits for nor starts a cooldown, and leaves windup unchanged.',
    ],
    counterEligibilityNote: [
        'Нужны живая досягаемая видимая цель и энергия. Молитва, оглушение и Глухая оборона запрещают ответ. Парирование ответа не запускает следующий Контрудар.',
        'Counterstrike requires enough energy and a living, visible target in reach. Prayer, stun and Defensive stance prevent it. Parrying a Counterstrike does not trigger another one.',
    ],
    counterFormula: [
        'Запуск ответа после парирования, %',
        'Counterstrike trigger after parrying, %',
    ],
    counterCondition: [
        '1 при соблюдении всех условий немедленной реакции; иначе 0.',
        '1 when all conditions for an immediate response are met. Otherwise 0.',
    ],
    basicEnergy: ['Эффективная цена обычного удара, EN', 'Effective basic strike cost, EN'],
    techniqueEnergy: ['Цена приёма, EN', 'Technique cost, EN'],
    techniqueCycle: ['Полный цикл приёма, мс', 'Full technique cycle, ms'],
    techniqueWindup: ['Момент попадания, мс', 'Time to hit, ms'],
    techniqueMovement: ['Возвращение движения, мс', 'Time until movement resumes, ms'],
    techniqueCooldown: ['Отдельный откат, мс', 'Technique cooldown, ms'],
    techniqueDamage: ['Урон от исходного оружейного', 'Damage relative to base weapon damage'],
    techniqueRadius: ['Радиус попадания, R', 'Hit radius, R'],
    techniqueAngle: ['Угол сектора', 'Sector angle'],
    techniqueLunge: ['Продвижение за 180 мс, R', 'Lunge over 180 ms, R'],
    techniqueStun: ['Оглушение до сопротивления, мс', 'Stun before resistance, ms'],
    targetEnergyLoss: ['Потеря энергии цели, EN', 'Target energy loss, EN'],
    basicReach: [
        'R — максимальная радиальная досягаемость серверной геометрии обычного удара.',
        'R is the maximum radial reach of a basic strike in the server’s hit geometry.',
    ],
    damageRounding: [
        'Урон округляется после усилений, крита и защиты цели; препятствия и допустимость цели проверяются сервером.',
        'Damage is rounded after bonuses, critical hits and target defenses. The server checks obstacles and target eligibility.',
    ],
    movementAfterHit: [
        'С момента попадания до {duration} мс доступно движение на {speed}% обычной скорости.',
        'Move at {speed}% of normal speed from the hit until {duration} ms into the action.',
    ],
    meleeReduction: ['Снижение ближнего физического урона', 'Melee physical damage reduction'],
    rangedReduction: ['Снижение дальнего физического урона', 'Ranged physical damage reduction'],
    meleeParry: ['Парирование ближнего удара', 'Melee parry chance'],
    rangedParry: ['Парирование дальнего удара', 'Ranged parry chance'],
    guardHitEnergy: [
        'Минимум энергии и цена принятого удара, EN',
        'Minimum energy and cost to take a hit, EN',
    ],
    guardParryEnergy: ['Цена парирования, EN', 'Parry cost, EN'],
    guardReentry: ['Повторный вход после выхода, мс', 'Delay before re-entering the stance, ms'],
    guardRestrictions: [
        'Движение, атаки, колдовство и восстановление энергии недоступны. Магия не ослабляется. Уклонение и Контрудар отключены.',
        'Defensive stance disables movement, attacks, spellcasting, energy recovery, dodge and Counterstrike. It offers no protection from magic.',
    ],
} as const
