import { ASTRAL_SATIETY_STAR } from '@my-game-ratata/contracts'

import { ashSkeletonHealingText } from './constellationAshStars'
import type { StarText } from './constellationEnglishText'

export const constellationEnglishAsh: Readonly<Record<string, StarText>> = {
    [ASTRAL_SATIETY_STAR]: [
        'Astral Satiety',
        'Your satiety stays the same while an active skeleton is within five tiles.',
    ],
    'prayer_grave.root': [
        'Prayer of ashes',
        'Call on the Ash Guardian to heal yourself or an undead ally. Healing another skeleton draws on your HP.',
    ],
    'prayer_grave.revive': [
        'Return from ashes',
        'Bring back a fallen undead ally whose soul has not yet left this world.',
    ],
    'prayer_grave.heal_power1': [
        'Bone stitch',
        'Ordinary healing is 15% stronger.',
    ],
    'prayer_grave.heal_power2': [
        'Woven bones',
        'Ordinary healing is another 15% stronger.',
    ],
    'prayer_grave.heal_power3': [
        'Whole frame',
        'Ordinary healing is another 15% stronger.',
    ],
    'prayer_grave.heal_chance1': [
        'Answer from ashes',
        'The chance of ordinary healing rises by 3 percentage points.',
    ],
    'prayer_grave.heal_chance2': [
        'Voice from ashes',
        'The chance of ordinary healing rises by another 3 percentage points.',
    ],
    'prayer_grave.skeleton_heal1': [
        'Bone exchange I',
        ashSkeletonHealingText(1)[1],
    ],
    'prayer_grave.skeleton_heal2': [
        'Bone exchange II',
        ashSkeletonHealingText(2)[1],
    ],
    'prayer_grave.skeleton_heal3': [
        'Bone exchange III',
        ashSkeletonHealingText(3)[1],
    ],
    'prayer_grave.heal_radius1': [
        'Whisper through the wall',
        'The healing radius grows by one tile. Obstacles still block targets.',
    ],
    'prayer_grave.heal_radius2': [
        'Distant call',
        'The healing radius grows by one more tile.',
    ],
    'prayer_grave.heal_walk': [
        'Silent footfall',
        'You can recite the healing prayer while walking at a normal pace.',
    ],
    'prayer_grave.heal_second': [
        'Two names',
        'If you have enough mana, you heal a second wounded ally for 5 mana.',
    ],
    'prayer_grave.revive_chance1': [
        'Catch the echo',
        'The chance of bringing back a fallen ally rises by 5 percentage points, up to 95%.',
    ],
    'prayer_grave.revive_chance2': [
        'Hold the echo',
        'The chance of bringing back a fallen ally rises by another 5 percentage points, up to 95%.',
    ],
    'prayer_grave.revive_chance3': [
        'Call by name',
        'The chance of bringing back a fallen ally rises by another 5 percentage points, up to 95%.',
    ],
    'prayer_grave.revive_hp1': [
        'Strong thread',
        'Return from ashes restores another 10 percentage points of maximum HP.',
    ],
    'prayer_grave.revive_hp2': [
        'Interweaving',
        'Return from ashes restores another 10 percentage points of maximum HP.',
    ],
    'prayer_grave.revive_hp3': [
        'Whole thread',
        'Return from ashes restores another 10 percentage points of maximum HP.',
    ],
    'prayer_grave.revive_focus1': [
        'One breath',
        'Return from ashes takes 150 ms less time.',
    ],
    'prayer_grave.revive_focus2': [
        'Short word',
        'Return from ashes takes another 150 ms less time.',
    ],
    'prayer_grave.revive_radius': [
        'Hand from afar',
        'The radius of Return from ashes grows by one tile.',
    ],
    'prayer_grave.raise': [
        'Raise skeleton',
        'Raise a temporary allied skeleton from suitable remains.',
    ],
    'prayer_grave.orders': [
        'Sentry’s word',
        'You can give orders to three allied skeletons.',
    ],
    'prayer_grave.tame': [
        'Tame skeletons',
        'Bind an unclaimed skeleton. You can have up to three permanent servants.',
    ],
    'prayer_grave.donate': [
        'Gift of ash',
        'Give a skeleton 70 experience from your current Ash progress and increase its base health by 10%.',
    ],
    'prayer_grave.sacrifice': [
        'Ash sacrifice',
        'Give a skeleton 200 experience from your total Ash experience and increase its base health by 20%.',
    ],
    'prayer_grave.raise_slot1': [
        'Double watch',
        'You can raise two servants at once.',
    ],
    'prayer_grave.raise_slot2': [
        'Triple watch',
        'You can raise three servants at once.',
    ],
    'prayer_grave.raise_time1': [
        'Long shift',
        'A servant lasts 15 seconds longer.',
    ],
    'prayer_grave.raise_time2': [
        'Until dusk',
        'A servant lasts another 15 seconds longer.',
    ],
    'prayer_grave.raise_time3': [
        'Until the stars rise',
        'A servant lasts another 15 seconds longer.',
    ],
    'prayer_grave.raise_hp1': [
        'Bone frame',
        'A new servant appears with another 10 percentage points of maximum HP.',
    ],
    'prayer_grave.raise_hp2': [
        'Sturdy frame',
        'A new servant appears with another 10 percentage points of maximum HP.',
    ],
    'prayer_grave.raise_focus': [
        'Quick assembly',
        'The raising rite takes 300 ms less time.',
    ],
    'prayer_grave.brand': [
        'Ashen seal',
        'Direct the prayer against one visible hostile target.',
    ],
    'prayer_grave.exhaustion1': [
        'Withering bolt I',
        'The bolt drains health, mana and energy. If the Ash Guardian answers, their maximums drop by 20% for 30 minutes.',
    ],
    'prayer_grave.exhaustion2': [
        'Withering bolt II',
        'The curse reduces maximum health, mana and energy by 30%.',
    ],
    'prayer_grave.exhaustion3': [
        'Withering bolt III',
        'The curse reduces maximum health, mana and energy by 70%.',
    ],
    'prayer_grave.omen1': [
        'Mark in the ashes',
        'You see a hint of the Ash Guardian’s mood.',
    ],
    'prayer_grave.omen2': [
        'Readable signs',
        'You can see the Ash Guardian’s mood.',
    ],
    'prayer_grave.omen3': [
        'Will of the Guardian',
        'You can see the current chance that the Ash Guardian answers a healing prayer.',
    ],
    'prayer_grave.omen4': [
        'Time of change',
        'You can see when the next mood change is due.',
    ],
    'prayer_grave.dash': [
        'Ashen step',
        'After successful healing, your next dash within 8 seconds costs 5 less energy.',
    ],
    'prayer_grave.mana': [
        'Price of mercy',
        'Successfully healing an ally other than yourself restores 2 mana once every 15 seconds.',
    ],
    'prayer_grave.heart': [
        'Lich’s heart',
        'Bind a heart to a chest to return after ten minutes with 70% of your experience.',
    ],
}
