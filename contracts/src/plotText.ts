import {
    plotCatalog,
    type PlotFeedback,
    plotMaterials,
    type PlotWorkBlock,
} from './construction.ts'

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
    'Участок заходит на дорогу.': 'The plot extends onto a road.',
    'Участок пересекает соседний участок.':
        'The plot overlaps a neighboring plot.',
    'На этом месте стоит табличка соседнего участка.':
        'A neighboring plot marker is in the way.',
    'Дерево занимает место запланированной детали.':
        'A tree is in the way of a planned piece.',
    'Пень занимает место запланированной детали.':
        'A stump is in the way of a planned piece.',
    'На участке есть препятствие.': 'There is an obstacle on the plot.',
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
    'Работа на участке приостановлена.': 'Work on this plot is paused.',
    'Все доступные детали уже строят.':
        'The available pieces are already being built.',
    'Не хватает сил.': 'Not enough energy.',
    'Проект обновлён.': 'Project updated.',
    'Размеры участка и внешний контур дома закреплены.':
        'The plot and house exterior are fixed.',
    'Сначала освободите объекты.': 'Empty or release these objects first.',
}
export function plotText(message: string, locale: string): string {
    return locale === 'en' ? (translations[message] ?? message) : message
}

export function plotWorkBlockText(
    block: PlotWorkBlock,
    locale: string,
    itemName: (id: (typeof plotMaterials)[number]) => string
): string {
    const english = locale === 'en'
    const entry = plotCatalog[block.piece]
    const piece = english ? entry.en : entry.name
    switch (block.reason) {
        case 'materials': {
            const missing = plotMaterials
                .flatMap((id) => {
                    const quantity = block.missing[id]
                    return quantity === undefined
                        ? []
                        : [`${itemName(id)} × ${String(quantity)}`]
                })
                .join(', ')
            return english
                ? `The site needs more materials for “${piece}”. ${missing}.`
                : `На стройке не хватает материалов для детали «${piece}». ${missing}.`
        }
        case 'occupied':
            return english
                ? `The space for “${piece}” is occupied.`
                : `Место для детали «${piece}» занято.`
        case 'approach':
            return english
                ? `There is no clear path to “${piece}”.`
                : `Нет свободного подхода к детали «${piece}».`
        case 'plannerLevel':
            return english
                ? `“${piece}” requires blueprint author level ${String(block.requiredLevel)}.`
                : `Для детали «${piece}» автору проекта нужен уровень планировщика ${String(block.requiredLevel)}.`
    }
}

export function plotFeedbackText(
    feedback: Pick<PlotFeedback, 'message' | 'workBlock'>,
    locale: string,
    itemName: (id: (typeof plotMaterials)[number]) => string
): string {
    return feedback.workBlock === undefined
        ? plotText(feedback.message, locale)
        : plotWorkBlockText(feedback.workBlock, locale, itemName)
}
