export const craftOrderNoticeLines = {
    'order.notOwned': [
        'Этот заказ тебе не принадлежит.',
        'This order does not belong to you.',
    ],
    'order.alreadyResolved': [
        'Этот заказ уже завершён.',
        'This order has already been resolved.',
    ],
    'order.unsupported': [
        'Мастер не принимает такие заказы.',
        'The artisan does not accept this type of order.',
    ],
    'order.inStock': [
        'Готовый товар есть в продаже. Заказ нужен только при отсутствии товара.',
        'This item is in stock. You can place an order when it is out of stock.',
    ],
    'order.activeOrder': [
        'Сначала забери или отмени текущий заказ у этого мастера.',
        'Collect or cancel your existing order with this artisan first.',
    ],
    'order.depositRequired': [
        'Недостаточно золотых для предоплаты.',
        'You do not have enough gold for the deposit.',
    ],
    'order.notReady': [
        'Заказ ещё не готов или уже выдан.',
        'The order is still in progress or has already been collected.',
    ],
    'order.checkBalance': [
        'Проверь остаток оплаты заказа.',
        'Check the remaining balance for the order.',
    ],
    'order.balanceRequired': [
        'Недостаточно золотых для остатка оплаты.',
        'You do not have enough gold to pay the remaining balance.',
    ],
    'order.noSpace': [
        'Освободи место в рюкзаке. Заказ остаётся у мастера.',
        'Free up room in your bag. The artisan will keep the order for you.',
    ],
    'order.approachArtisan': [
        'Подойди к этому мастеру в его мастерской.',
        'Approach the artisan in their workshop.',
    ],
    'order.placed': [
        'Заказ принят. Предоплата — {gold} золотых. Остаток оплати при получении.',
        'Order accepted. You paid a deposit of {gold} gold. Pay the balance when you collect it.',
    ],
    'order.collected': [
        'Заказ получен, остаток цены оплачен.',
        'Order collected and the remaining balance paid.',
    ],
    'order.cancelled': [
        'Заказ отменён. Предоплата не возвращается.',
        'Order cancelled. Your deposit is non-refundable.',
    ],
    'order.refunded': [
        'Пекарня отменила заказ. Предоплата возвращена: {gold} золотых.',
        'The bakery cancelled your order and refunded your deposit of {gold} gold.',
    ],
} as const
