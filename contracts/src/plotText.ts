const translations: Record<string, string> = {
    'Дом выходит за границы участка.': 'The house extends outside the plot.',
    'Вход должен быть на южной стене между углами.':
        'Place the entrance between the corners of the south wall.',
    'У предметов должны быть разные идентификаторы.':
        'Every piece needs a unique ID.',
    'Предмет находится в неподходящей части участка.':
        'This piece cannot be placed here.',
    'Предмет выходит за границы участка.':
        'The piece extends outside the plot.',
    'Предметы пересекаются со стеной или друг с другом.':
        'Pieces overlap a wall or one another.',
    'Оставьте проход с обеих сторон двери.':
        'Leave a clear path on both sides of the door.',
    'Освободите вход в дом.': 'Keep the entrance clear.',
    'В комнате нет прохода к выходу.': 'A room has no path to the exit.',
    'К мебели нужен свободный подход.': 'Leave room to reach the furniture.',
    'Проверьте название, размеры и детали чертежа.':
        'Check the name, dimensions and pieces.',
    'Добавьте дом или обустройте двор.': 'Add a house or some yard features.',
    'Площадь участка превышает 300 клеток.': 'The plot exceeds 300 tiles.',
    'Здесь нельзя строить.': 'Construction is not allowed here.',
    'Нужен более высокий уровень планировщика.':
        'A higher planner level is required.',
    'Участок занят или требует расчистки.':
        'This plot is occupied or needs clearing.',
    'Оставьте свободные проходы.': 'Keep access routes clear.',
    'Подойдите к границе участка.': 'Move closer to the edge of the plot.',
    'Место подходит.': 'This site is suitable.',
    'Подойдите к табличке стройки.': 'Move closer to the site marker.',
    'Освободите место для грамоты.': 'Make room for the deed.',
    'Для правки нужна грамота.': 'Editing requires the deed.',
    'Проект устарел.': 'The project has changed.',
    'Участок размечен.': 'Plot staked out.',
    'Сейчас это недоступно.': 'This action is unavailable right now.',
    'Предложение отправлено.': 'Proposal sent.',
    'Предложение отклонено.': 'Proposal declined.',
    'Предложение устарело.': 'Proposal expired.',
    'Встаньте рядом с заказчиком.': 'Stand next to the client.',
    'Материалы доставлены.': 'Materials delivered.',
    'Нет подходящих материалов.': 'No suitable materials.',
    'Материалы возвращены.': 'Materials returned.',
    'Нечего вернуть или сумка полна.': 'Nothing to return or bag full.',
    'Стройка остановлена.': 'Construction stopped.',
    'Строительство началось.': 'Construction started.',
    'Постройка готова.': 'Construction complete.',
    'Нужны материалы, свободный подход или новый уровень планировщика.':
        'Check supplies, access and planner level.',
    'Не хватает сил.': 'Not enough energy.',
    'Проект обновлён.': 'Project updated.',
    'Размеры участка и внешний контур дома закреплены.':
        'The plot and house exterior are fixed.',
    'Сначала освободите объекты.': 'Empty or release these objects first.',
}
export function plotText(message: string, locale: string): string {
    return locale === 'en' ? (translations[message] ?? message) : message
}
