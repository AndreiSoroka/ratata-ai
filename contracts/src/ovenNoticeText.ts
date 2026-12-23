export const ovenNoticeLines = {
    'oven.unavailable': [
        'Подойди к хлебной печи.',
        'Approach the baking oven.',
    ],
    'oven.busy': [
        'Печь занята. Дождись окончания готовки и освободи печь.',
        'The oven is occupied. Wait for the batch to finish and empty the oven.',
    ],
    'oven.noBatch': [
        'Этой готовой партии уже нет в печи.',
        'That finished batch is no longer in the oven.',
    ],
    'oven.reserved': [
        'Партия пока зарезервирована для пекаря.',
        'The batch is still reserved for the baker.',
    ],
    'oven.recipeLocked': [
        'Рецепт «{item}» ещё не открыт.',
        'The recipe for “{item}” is still locked.',
    ],
    'oven.missingIngredients': [
        'Не хватает материалов для выпечки. {items}.',
        'Baking needs more materials. {items}.',
    ],
    'oven.invalidQuantity': [
        'Можно поставить от одной до трёх порций.',
        'An oven batch can hold one to three portions.',
    ],
    'oven.started': ['Готовка началась.', 'Baking started.'],
    'oven.burnt': ['Выпечка сгорела.', 'The batch burned.'],
    'oven.ready': [
        'Выпечка осталась в печи.',
        'The batch is ready in the oven.',
    ],
    'oven.collected': [
        'Партия забрана из печи.',
        'Collected the batch from the oven.',
    ],
    'oven.requestUsed': [
        'Этот номер запроса уже использован.',
        'That request ID has already been used.',
    ],
} as const
