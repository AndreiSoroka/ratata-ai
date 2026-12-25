export const gameplayNoticeLines = {
    'story.slimeDefeated': [
        'Враждебный слизень повержен. Обыщи его тело и забери сердце.',
        'You defeated a hostile slime. Search its body and take its heart.',
    ],
    'route.actorUnavailable': [
        'Персонаж сейчас не может начать маршрут.',
        'Your character cannot start a route right now.',
    ],
    'route.full': [
        'Маршрут уже содержит 32 точки.',
        'The route already has 32 waypoints.',
    ],
    'route.noApproach': [
        'Не удалось поставить точку: рядом нет прохода.',
        'The waypoint could not be placed. There is no open path nearby.',
    ],
    'route.pointMoved': [
        'Точка {point} перенесена на ближайшее доступное место',
        'Waypoint {point} was moved to the nearest accessible spot',
    ],
    'route.cancelledBlocked': [
        'Маршрут отменён: к точке {point} нет прохода',
        'Route cancelled. There is no open path to waypoint {point}',
    ],
    'equipment.weaponBroke': [
        '{item}: предмет сломан. Нужен ремонт у кузнеца.',
        '{item} broke. A smith can repair it.',
    ],
    'equipment.changeUnavailable': [
        'Сейчас нельзя изменить экипировку.',
        'You cannot change equipment right now.',
    ],
    'equipment.arrowsUnavailable': [
        'Сейчас нельзя выбрать эти стрелы.',
        'You cannot select these arrows right now.',
    ],
    'learning.disciplineConflict': [
        'Магию и молитвы нельзя изучать вместе.',
        'You cannot study both magic and prayers.',
    ],
    'learning.fireboltLearned': [
        'Изучена Огненная стрела. Применяйте её в бою, чтобы развивать Магию.',
        'You learned Firebolt. Cast it in battle to develop your Magic mastery.',
    ],
    'learning.chapterRead': [
        'Прочитана глава {chapter} из 3. Магические знания укрепились.',
        'You read chapter {chapter} of 3 and strengthened your knowledge of magic.',
    ],
    'learning.fireboltTaught': [
        '{student} изучает Огненную стрелу.',
        '{student} is learning Firebolt.',
    ],
    'learning.prayerRequired': [
        'Сначала изучите молитву этой школы.',
        'Learn this school’s prayer first.',
    ],
    'learning.patronChosen': [
        'Ваш покровитель — {patron}. {domain}.',
        'Your patron is {patron}. {domain}.',
    ],
    'learning.approachTeacher': [
        'Подойдите к живому дружественному учителю.',
        'Approach a living, friendly teacher.',
    ],
    'learning.alreadyKnown': [
        'Эта способность уже изучена.',
        'You already know this ability.',
    ],
    'learning.teacherUnavailable': [
        'Этот персонаж не обучает выбранной способности.',
        'This character does not teach that ability.',
    ],
    'learning.abilityLearned': [
        'Способность изучена. Её можно назначить в свободную ячейку 1–4.',
        'You learned the ability. You can assign it to an open slot from 1 to 4.',
    ],
    'quest.rewardPaid': [
        'Награда за задание: {gold} золотых.',
        'Quest reward: {gold} gold.',
    ],
} as const
