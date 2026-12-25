# Combat, hotbar and prayers

[Back to the player guide](../playable-world.md)

## Set up the hotbar

1. Press **Shift + 1–4**, or click or tap an empty slot to open its picker. To change a binding, right-click the assigned slot or use **×** and open the empty slot again.
2. Choose your basic attack, a learned ability, food or a sapling. To bind food from the inventory, focus it and press **Shift + 1–4**, or select it and use a numbered assignment button.
3. Use **1–4** or the matching on-screen button to activate the slot. **Clear slot** in the picker also removes the binding.

## Weapons and hands

Open the inventory with **I**. Both hands are shown together. A long sword, heavy sword, bow, slingshot or staff occupies both. Check what will return to your bag before switching. Make room if you need to stow two items. A shield in the second hand adds physical armor. An amulet fits either hand, with one amulet at a time. Light has its own slot.

Short swords strike faster, dueling swords have a better chance to hit critically, and heavy swords stun more often. A long sword reaches farther and covers a wider area, hitting one opponent per ordinary swing. Use Blade techniques for groups. The old sword has one fifth of a simple sword’s durability.

When Bran guards a post with his sword drawn, he can step up to one tile from the post to hit an enemy that can already strike him there. He returns when the enemy withdraws.

Melee is disabled while holding a ranged weapon, wand, staff or amulet in the main hand. Remove it to use the backup knife. Casting and praying work without equipment. A wand or staff boosts damaging spells. A fire wand boosts fire spells only. A matching amulet raises the chance of an answer from the deity of the prayer you cast, including resurrection. The item loses durability on a completed attempt even if the prayer fails.

## Sneaking and shooting

A new Ranger starts with a two-handed slingshot. Use **Quick Shot** to fire a free pebble. Craft a replacement with three brushwood. Equip a bow and carry arrows for **Sniper Shot**. Both shots work with any bow once learned. Short bows trade reach for speed, long bows trade speed for reach and damage, and hunting bows improve critical chance.

Buy arrows in batches of ten or craft ten with one wood. Add one iron for iron-tipped arrows that deal two extra base damage. Select a stack in the bag and press **Use** to choose a type. If you try to switch during an attack or its recovery, you get a notice and keep your previous selection. Try again once the attack ends.

The arrows cell shows the remaining usable count across stacks. Auto-repeat stops when that supply runs out. Select the other type to continue. Bran can choose another type from his own bag. A released shot wears the weapon and spends one arrow with a bow, even on a miss. Interrupting the draw saves both.

Press **C** to sneak. Choose a target, check your bag or cancel your aim safely. Both shots reveal you when the arrow leaves the bow, even on a miss. A melee swing, counterattack, spell, prayer or dash reveals you as it starts. Listen for noisy actions such as knocking, chopping, mining or changing gear. Getting caught stealing also reveals you. After the action, get out of every enemy’s sight and press **C** again. There is no extra wait.

At Arrow level 4, Moving Shot lets you walk at 40% speed during the 200 ms Quick Shot draw. Full speed returns at release. Pause between shots to pull away from a skeleton. Sneaking still requires stopping to shoot.

At Stealth level 6, reach level 4 in each relevant skill to keep sneaking through repeated actions. Arrow or Blade covers weapon attacks, Magic covers offensive spells and control, and any prayer school covers all prayers. You can still sneak during a prayer that permits walking. Losing a required level suspends that benefit until you recover it.

A skeleton normally sees seven tiles. On open ground it hears casting and prayer up to eight tiles away and a projectile launch up to twelve. Walls dampen sound. Enemies can investigate a sound for up to four seconds, even if a star kept you hidden. Move away before they get close enough to spot you.

## Aim and repeat

- Click a visible target or press **E** to cycle through nearby hostiles. Use **Tab** for non-hostiles and objects. Basic attack can pick the nearest visible enemy when you have no target.
- Quick Shot, Sniper Shot and Spark can move you into range before a single attack or a repeat. The projectile flies straight toward your selected visible target, even diagonally. If the target moves out of range while you aim, the shot falls short. With an incompatible selection, directional attacks use your facing and keep your selection.
- Firebolt and Greater Fireball can aim at a target beyond their reach. The projectile flies toward it and explodes on first impact or at maximum range. The blast can still reach the target. Walls block the blast.
- Activate a repeatable attack or prayer slot twice quickly to start **Auto-repeat**. The **↻** icon shows which slot is repeating. Press **Esc**, move manually or use a different action to end the repeat.
- If a repeating melee attack is waiting for energy, activate its slot once for a weak hit. The repeat then waits for enough energy for a full strike.
- If your equipped weapon is broken, remove or repair it before using it again. A human with an empty weapon slot uses a backup knife.

See the [keyboard and mouse guide](keyboard-and-mouse.md), [ranged attacks](../../knowledge/combat/ranged.md) and [magic](../../knowledge/combat/magic.md).

## Recover mana and energy

A new Arcanist starts with 70 mana. Each **Spark** costs 6 mana and 5 energy. At full speed you can cast **11 Sparks** in a row and have 4 mana left, even if some miss. Auto-repeat waits for enough resources, then fires again. Press **Esc** to stop repeating. Once Spark is ready again, rest for 10 seconds to reach 24 mana, enough for four more shots.

Humans naturally recover **2 mana and 6 energy per second** at rest, or **1 mana and 3 energy per second** while moving, before bonuses. Spending either resource pauses its recovery for one second. Each has its own timer. Paying for a dodge or parry restarts the energy timer. Losing energy to an enemy hit or trying an action you cannot afford leaves the timers alone.

- **Spark**, **Firebolt** and **Greater Fireball** also block mana recovery until their cooldowns end. If you cast Spark while a fire spell is cooling down, wait for both. Prayers only cause the one-second pause when they cost mana.
- **Barrier** stops mana recovery while active. Channeling **Chains** or opening a **Portal** also stops it. Allow one second after the last mana spent sustaining Chains or opening the Portal.
- After a **dash**, energy starts returning one second after your last movement in the dash. Walking or sneaking during that second is fine. Pushing against a wall without moving does not extend the pause.

For immediate help, an **Enchanted bun** restores up to 40 mana and a **Trail flatbread** restores up to 40 energy. [Drinking water](exploration.md#drink-water) and direct prayer gifts also work during a recovery pause. **Marching song** boosts energy recovery once the pause ends.

## Fighting around Chains

When Chains bind a target at the moment of impact, melee hits (including counters), arrows, Spark and fire blasts **always score a critical hit**. The attacker’s critical multiplier applies to the highest base damage roll, even under Calming Light. Overlapping fields grant this benefit only once. Dodging, parrying, armor, resistances and Barrier still work. Chains leave poison, prayer and trap damage unchanged.

Both sides are vulnerable. If a warrior and a skeleton are bound together, either can land a critical hit on the other. You stand still to channel your own Chains, but only another caster’s Chains can bind you. **Freedom for the party** makes living party members immune to your Chains.

## Prayer target priorities

A prayer uses a suitable selected target first. If your selection is unsuitable or empty, each prayer has its own order.

- **Coal Mother** uses **Prayer** or **Woven prayer** to revive the nearest eligible fallen party member, then heal the party member or caster with the lowest health percentage. The same revive-then-heal order follows for other allies. **Punishment**, grave cleansing and a manually cast ward follow. A suitable selected grave takes priority.
- **Nameless Wanderer** uses **Wanderer’s prayer** on the nearest eligible ally who needs energy, then the caster. A manual cast can start **Marching song** at full energy. The song speeds energy recovery for the caster and eligible nearby allies. Its closing gift can restore energy to the chosen recipient.
- **Blind Archivist** uses **Prayer of clarity** on the nearest eligible ally who needs mana, then the caster if they need mana. The recipient needs a refillable mana pool.
- **Ash Guardian** uses **Prayer of ashes** to revive the nearest eligible fallen undead ally, then heal the nearest eligible wounded undead ally, then the wounded caster if undead. The learned **Ashen seal** can then target the nearest eligible enemy. It can also use an eligible enemy you select.

Within the same priority, ties favor the nearer target. With **Last light** active, the Coal Mother's healing starts with the caster. Learned **Punishment** can also hit nearby allied undead and spends remaining mana after the main miracle. Check the hotbar preview for costs and warnings.

Every repeat chooses again before starting and waits for a useful target or effect. **Marching song** normally waits until an eligible participant within range needs energy. With **Hunger recedes**, it repeats even at full energy as long as you can pay for each cast. Changing the selection affects the next cast. The current cast keeps its intended target and can still be interrupted. A manual prayer without an eligible effect can become devotion.

### Hunger during Wanderer’s prayer

Unlock **Hunger recedes** from the root to pause your hunger while reciting the prayer. The song starts as soon as you pay for the cast, even if the Wanderer later refuses the gift. Interruptions and gaps between casts consume food normally.

The next star, **Shared respite**, pauses hunger for everyone within sight in the song’s area, including enemies. Enemies gain no energy. The base radius is 48 pixels. **Bard’s craft** doubles the area. Leaving the song ends the protection. Check the apple icon in your active effects.

See [prayer schools](../../knowledge/faith/schools.md) and [resurrection](../../knowledge/life/resurrection.md).

## Try an attack on the training dummy

1. Enter Novogorod's fenced training yard and select the wooden dummy with a click or **Tab**.
2. Use an attack from the hotbar. Stand inside the yard to see exact hit damage and attack guides. In ordinary combat, hit labels such as **Weak hit** and **Critical hit** show the result.
3. Check energy, mana and weapon condition between attempts. The dummy stays intact, and practice hits grant no experience or rewards.

See [training](../../knowledge/combat/training.md) for what the dummy can measure.
