export const common = {
    loading: ['Loading…', 'Загрузка…'],
    retry: ['Retry', 'Повторить'],
    copy: ['Copy', 'Копировать'],
    copied: ['Copied', 'Скопировано'],
    copyFailed: [
        'The browser blocked copying. Select the text manually.',
        'Браузер не разрешил копирование. Выделите текст вручную.',
    ],
    delete: ['Delete', 'Удалить'],
    cancel: ['Cancel', 'Отмена'],
    save: ['Save', 'Сохранить'],
    saved: ['Saved', 'Сохранено'],
    refresh: ['Refresh', 'Обновить'],
    search: ['Search', 'Поиск'],
    none: ['None', 'Нет'],
    seconds: ['{value} s', '{value} с'],
    milliseconds: ['{value} ms', '{value} мс'],
    minutes: ['{value} min', '{value} мин'],
} as const

export const shell = {
    advancedSettings: ['Advanced settings', 'Дополнительные настройки'],
    brand: ['Admin', 'Админка'],
    navigation: ['Sections', 'Разделы'],
    world: ['World overview', 'Обзор мира'],
    ai: ['AI settings', 'Настройки ИИ'],
    characters: ['Characters', 'Персонажи'],
    relationships: ['Relationship matrix', 'Матрица отношений'],
    language: ['Interface language', 'Язык интерфейса'],
    disconnected: ['Disconnected', 'Нет связи'],
    debugWorld: ['Proving ground', 'Полигон'],
    standardWorld: ['Standard world', 'Обычный мир'],
    local: ['Local', 'Локально'],
    remote: ['Remote', 'По сети'],
    resume: ['▶ Resume', '▶ Возобновить'],
    pause: ['Ⅱ Pause', 'Ⅱ Пауза'],
    autoRefresh: ['Auto-refresh', 'автообновление'],
    noAccess: [
        'No sections are available for this connection.',
        'Для этого подключения нет доступных разделов.',
    ],
    charactersNotReady: [
        'Character data will be available once the world starts.',
        'Данные персонажей появятся после запуска мира.',
    ],
} as const

export const section = {
    overview: ['Overview', 'Обзор'],
    identity: ['Identity', 'Личность'],
    relationships: ['Relationships', 'Отношения'],
    memory: ['Chat and memory', 'Чат и память'],
    knowledge: ['Knowledge', 'Знания'],
    prompt: ['Prompt', 'Промпт'],
    turns: ['Decision history', 'История решений'],
} as const

export const role = {
    city_coordinator: ['City coordinator', 'Координатор города'],
    companion: ['Companion', 'Спутник'],
    advisor: ['Advisor', 'Советник'],
    necromancer: ['Necromancer', 'Некромант'],
} as const

export const readiness = {
    ready: ['World running', 'Мир запущен'],
    checking: ['Checking AI…', 'Проверяем ИИ…'],
    ai_unavailable: ['AI unavailable', 'ИИ недоступен'],
} as const

export const metric = {
    liking: ['Liking', 'Симпатия'],
    trust: ['Trust', 'Доверие'],
    respect: ['Respect', 'Уважение'],
    grudge: ['Grudge', 'Обида'],
} as const

export const reputation = {
    honesty: ['Honesty', 'Честность'],
    usefulness: ['Usefulness', 'Польза'],
    danger: ['Danger', 'Опасность'],
} as const

export const incident = {
    introduction: ['Introduction', 'Знакомство'],
    request: ['Request', 'Просьба'],
    insult: ['Insult', 'Оскорбление'],
    contextual_insult: ['Contextual insult', 'Оскорбление в контексте'],
    praise: ['Praise', 'Похвала'],
    apology: ['Apology', 'Извинение'],
    threat: ['Threat', 'Угроза'],
    theft: ['Theft', 'Кража'],
    attack: ['Attack', 'Нападение'],
    news: ['News', 'Новость'],
    help: ['Help', 'Помощь'],
    honest_exchange: ['Honest exchange', 'Честный обмен'],
} as const

export const relation = {
    acquainted: ['Acquainted', 'Знакомы'],
    known: ['Some information', 'Есть сведения'],
    unknown: ['Unacquainted', 'Не знакомы'],
    knownReputation: ['Known reputation', 'Известная репутация'],
    incidents: ['Incidents and rumors · {count}', 'События и слухи · {count}'],
    firsthand: ['Eyewitness', 'Очевидец'],
    hearsay: ['Rumor', 'Слух'],
    believed: ['Believes it', 'Верит'],
    disbelieved: ['Disbelieves it', 'Не верит'],
    eventTime: [
        'Occurred {at} · {location} · Learned {learned}',
        'Событие {at} · {location} · Узнал {learned}',
    ],
    witness: ['Witness {name} · {id}', 'Свидетель {name} · {id}'],
    source: ['Source {name} · {id}', 'Источник {name} · {id}'],
    scores: [
        'Severity {severity} · Confidence {confidence}',
        'Серьёзность {severity} · Уверенность {confidence}',
    ],
    noIncidents: ['No known incidents.', 'Нет известных событий.'],
    memoryOf: ['Chat and memory · {name} →', 'Чат и память · {name} →'],
} as const
