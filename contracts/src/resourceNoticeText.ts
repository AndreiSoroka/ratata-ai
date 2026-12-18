export const resourceNoticeLines = {
    'resource.nearby': [
        'Для сбора нужен ресурс поблизости в твоей локации.',
        'You need a nearby resource in your location.',
    ],
    'resource.depleted': [
        'Этот ресурс исчерпан. Ищи другой источник в соседних землях.',
        'This resource is depleted. Check nearby lands for another source.',
    ],
    'resource.noSpace': [
        'В рюкзаке нет места для ресурса. Освободи ячейку.',
        'Your bag is full. Free an inventory slot to gather this resource.',
    ],
    'resource.appleFell': [
        'С яблони упало яблоко.',
        'An apple fell from the tree.',
    ],
    'resource.gathered': [
        'Собрано: {material} +1.',
        'Gathered: {material} +1.',
    ],
    'resource.itemReceived': ['{item} +{quantity}.', '{item} +{quantity}.'],
    'resource.stoneChipped': [
        'Залежь надколота.',
        'The deposit has been chipped.',
    ],
    'resource.treeNotched': [
        'Дерево надрублено.',
        'The tree has been notched.',
    ],
    'resource.applesRipening': [
        'Яблоки ещё созревают. Осталось {seconds} сек.',
        'Apples are still ripening. Ready in {seconds} sec.',
    ],
    'resource.saplingCleared': [
        'Саженец удалён без добычи.',
        'The sapling was removed without yielding any materials.',
    ],
    'resource.barrenRock': ['Пустая порода.', 'Barren rock.'],
    'resource.stumpRemains': ['Остался пень.', 'A stump remains.'],
    'resource.toolBroke': [
        'Инструмент сломан — кузнец сможет починить.',
        'Your tool broke. A smith can repair it.',
    ],
    'resource.workUnavailable': [
        'Сейчас работать с этим ресурсом нельзя.',
        'You cannot work this resource right now.',
    ],
    'resource.sourceGone': ['Источник исчез.', 'The resource is gone.'],
    'resource.sourceChanged': [
        'Этот источник уже изменился или исчерпан.',
        'This resource has changed or is depleted.',
    ],
    'resource.workNoSpace': [
        'В рюкзаке нет места для всей добычи.',
        'Your bag has no room for all the materials.',
    ],
    'resource.workNoSpacePreserved': [
        'В рюкзаке нет места для всей добычи. Ресурс и инструмент сохранены.',
        'Your bag has no room for all the materials. The resource and your tool are unchanged.',
    ],
    'resource.workUnreachable': [
        'Ресурс не виден или к нему нет подхода.',
        'The resource is out of sight or has no accessible approach.',
    ],
    'resource.workMaxEnergy': [
        'Не хватает максимального запаса сил для работы.',
        'Your maximum energy is too low for this work.',
    ],
    'resource.workEnergy': [
        'Для работы нужно {energy} сил.',
        'This work requires {energy} energy.',
    ],
    'resource.axeEquippedRequired': [
        'Нужен исправный топор в руке.',
        'You need a working axe equipped.',
    ],
    'resource.axeAvailableRequired': [
        'Нужен исправный топор в руке или рюкзаке.',
        'You need a working axe equipped or in your bag.',
    ],
    'resource.toolEquippedRequired': [
        'Нужен исправный подходящий инструмент в руке.',
        'You need a suitable working tool equipped.',
    ],
    'resource.toolAvailableRequired': [
        'Нужен исправный подходящий инструмент в руке или рюкзаке.',
        'You need a suitable working tool equipped or in your bag.',
    ],
    'resource.workWaitOrApproach': [
        'Подойди к ресурсу или дождись следующего удара.',
        'Approach the resource or wait until you can strike again.',
    ],
    'resource.workNoProgress': [
        'Нет продвижения к выбранному месту. Работа остановлена.',
        'Work stopped because you could not get closer to the selected spot.',
    ],
    'planting.unavailable': [
        'Сейчас дерево посадить нельзя.',
        'You cannot plant a tree right now.',
    ],
    'planting.approach': [
        'Подойди к свободной точке рядом с участком.',
        'Move to an open spot near the planting site.',
    ],
    'planting.energy': [
        'Для посадки нужно {energy} сил.',
        'Planting requires {energy} energy.',
    ],
    'planting.saplingRequired': [
        'Нужен саженец в рюкзаке.',
        'You need a sapling in your bag.',
    ],
    'planting.planted': [
        'Дерево посажено. Оно вырастет через {minutes} минут; за ним могут ухаживать все жители.',
        'Tree planted. It will grow in {minutes} minutes, and any resident can tend it.',
    ],
    'planting.openGroundRequired': [
        'Нужна свободная земля: убери пень; дороги, вода, грядки, здания и проходы не подходят.',
        'Choose open ground. Remove any stump and avoid roads, water, plots, buildings, and passageways.',
    ],
    'planting.noApproach': [
        'К участку нет доступного подхода.',
        'There is no accessible route to the planting site.',
    ],
    'resource.herbRegrowing': [
        'Это растение ещё не выросло.',
        'This plant has not regrown yet.',
    ],
    'resource.herbTrainingRequired': [
        'Злата может научить тебя различать травы для готовки.',
        'Zlata can teach you which herbs to cook with.',
    ],
    'resource.unknownHerbGathered': [
        'Собрано: какая-то трава.',
        'Gathered an unknown herb.',
    ],
    'resource.herbGathered.healing': [
        'Собрано: лечебная трава ×{quantity}.',
        'Gathered medicinal herbs ×{quantity}.',
    ],
    'resource.herbGathered.poisonous': [
        'Собрано: ядовитая трава ×{quantity}.',
        'Gathered poisonous herbs ×{quantity}.',
    ],
    'resource.herbGathered.common': [
        'Собрано: простая трава ×{quantity}.',
        'Gathered common herbs ×{quantity}.',
    ],
    'resource.herbGathered.magical': [
        'Собрано: магическая трава ×{quantity}.',
        'Gathered magical herbs ×{quantity}.',
    ],
    'resource.crafted': ['Готово: {recipe}.', 'Crafting complete: {recipe}.'],
} as const
