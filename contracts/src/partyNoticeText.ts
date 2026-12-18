export const partyNoticeLines = {
    'party.actorUnavailable': [
        'Живой искатель приключений должен быть в игре, чтобы принять решение.',
        'You must be alive and in the game to make this decision.',
    ],
    'party.findNearby': [
        'Пригласи другого живого игрока поблизости в своей локации.',
        'Invite another living player nearby in your location.',
    ],
    'party.findWithinRange': [
        'Пригласи другого живого игрока в своей локации на расстоянии до {range} кл.',
        'Invite another living player in your location within {range} tiles.',
    ],
    'party.alreadyMember': [
        'Этот искатель уже состоит в группе.',
        'This adventurer already belongs to a party.',
    ],
    'party.invitePermission': [
        'Приглашает только лидер; в группе не больше четырёх участников.',
        'Only the leader can invite players. A party can have up to four members.',
    ],
    'party.invitationUnavailable': [
        'Приглашение недоступно или истекло.',
        'The invitation is unavailable or has expired.',
    ],
    'party.memberDeclined': [
        '{player} отклонил приглашение в группу.',
        '{player} declined the party invitation.',
    ],
    'party.invitationDeclined': [
        'Ты отказался от приглашения.',
        'You declined the invitation.',
    ],
    'party.membershipChanged': [
        'Состав группы изменился. Попроси новое приглашение.',
        'The party changed. Ask for a new invitation.',
    ],
    'party.personalContractActive': [
        'Сначала заверши свой личный договор, чтобы не потерять его.',
        'Finish your personal contract first so you do not lose it.',
    ],
    'party.memberJoined': [
        '{player} присоединился к группе.',
        '{player} joined the party.',
    ],
    'party.joined': [
        'Ты вступил в группу по собственной воле.',
        'You chose to join the party.',
    ],
    'party.left': [
        'Ты покинул группу. Награда делится между участниками группы на момент сдачи.',
        'You left the party. Rewards are shared among the members at turn-in.',
    ],
    'party.guildLeaderOnly': [
        'Договор принимает и сдаёт лидер группы.',
        'The party leader accepts and turns in contracts.',
    ],
    'party.transferUnavailable': [
        'Передача лидерства недоступна. Проверь состав отряда.',
        'Leadership transfer is unavailable. Check your party roster.',
    ],
    'party.leaderChanged': [
        'Теперь отряд возглавляет {player}.',
        '{player} now leads the party.',
    ],
    'party.guildContactRequired': [
        'Подойди к живому представителю гильдии в пределах видимости.',
        'Approach a living guild representative within sight.',
    ],
} as const
