# Ratata AI: playing and operating the prototype

This document covers controls, windows, visual feedback and local operation. The
[world knowledge corpus](../knowledge/README.md) contains the canonical short
in-world descriptions of implemented mechanics, their audiences and verification
sources. NPC dialogue retrieves those articles without keyboard or interface
instructions. [Character development](character-development.md) covers its windows
and debug atlas; [NPC reasoning](npc-ai.md) describes optional model configuration.

The Lands of Novogorod contain 25 surface locations. At backend startup the seed
sets the layout of Novogorod, the Ash refuge in Western Ruins and the sites of
two to four dungeon towers across the region. The pure
`scripts/generate-map.mjs` generator supplies both runtime geometry and the
optional `scripts/generate-world.mjs` file export. Navigation, residents,
resources, interactions and covers use that same map. The server resolves ordinary
character intentions. Eligible NPCs can use a model through an authenticated CLI on
the backend machine. [NPC AI setup](npc-ai.md).
Current world state lives in server memory; restarting the backend begins a new
world session. See [generated city and Bell](generated-city.md) for seed, map
loading, fortifications and shared story rules.

After adding a neighboring surface location, run `node scripts/generate-world.mjs`
to refresh road connections and signs on both maps.

The world and Excalibur Storybook previews render with WebGL2 and pixel-art
filtering. The browser must support WebGL2. Canvas 2D is used to draw source
textures for terrain and effects. If the browser loses its graphics context,
the game rebuilds the renderer while keeping the character connected. If that
attempt fails, «Восстановить графику» starts another attempt.

## Play

Choose a name and a starting background. A new identity awakens on the peaceful
cemetery ground beside the chapel; reconnecting preserves the existing identity
and position. For the first activities, see
[gathering and tools](../knowledge/forestry/chopping.md),
[trade](../knowledge/economy/trade.md) and
[Mira's bell quest](../knowledge/quests/bell.md). Backgrounds supply starting
strengths and knowledge; later learning follows the shared character rules.

The login form starts with a local fantasy name. «Сгенерировать другое имя» replaces it without
submitting; you can also edit «Имя героя» and press «Войти». Half the proposals are short names and
half include a gender-neutral byname. Full names fit the 24-character limit without truncation.
The page language selects a separate Russian or English pool; the page currently uses Russian.
Name selection sends no requests. Its [source and BSD notice](../apps/frontend/src/game/names/README.md)
are included with the frontend build.

Generated names are for new characters. If a name is taken, choose another one.
To return to a hero, use the same browser and accepted name while the same server
session is running. The browser keeps the key needed to resume that hero.
Refreshing an active tab resumes play automatically. The game's exit button
returns to the form and clears automatic entry for that tab.

WASD/arrows move; clicking empty ground walks to a point. **C** toggles sneaking,
**Space** dashes, **I** opens inventory, **P** opens the character window and
**Enter** opens chat. Movement shortcuts use physical key positions, including
with a non-Latin keyboard layout. **M** opens the character's **Map** tab. With
a suitable map in your bag, the minimap shows the known parts of your current
location. Buildings have walkable doors; entering hides their roof.

Road signs show the name of the neighboring location. On the outer boundary,
roads end before the map edge beside a warning about dragons.

Ordinary HUD button focus still permits gameplay shortcuts, including I; Enter,
Space and F confirm the focused button. Actual windows and text fields own their
input. In windows and the inventory, WASD navigates the interface. W and S scroll
focused chat history. Escape performs one operation per press: close the game
menu, handle the current chat/window, cancel a ritual or automated action/target, then open the
menu if nothing remains to cancel. Holding Escape does not advance through these
steps. The menu button beside Inventory also works on touch screens.
**Вернуться в игру** resumes input; **Выйти из игры** returns to sign-in without
abandoning the living identity, including during rescue. The world continues
while the menu is open.

When the last connection leaves, the character stays in the world as a
vulnerable Echo. It walks within three tiles of the departure point for one
minute of game time, then heads to the Three Roads inn in Novogorod. Seeing a
hostile character sends it to the inn early. An active scenario keeps control
until it finishes, when the walk starts at the scenario's final position.
Signing in with the same name resumes control of the same character at its
current position.

The camera can reveal six tiles beyond each map edge. Five layers of pixel stars
drift at different speeds across the black margin as the camera moves. The compact
character panel has an ellipsized nickname, accessible Spark/Echo and speech
icons, and resource bars. Full names remain available in accessible headings and
tooltips. Temporary action notices appear at the top center for five seconds;
repeated snapshots do not extend them. Lasting quest, inventory and party facts
remain in their windows. Gold and item condition are shown in the inventory.

## Dungeons

Follow the wind to a stone tower and walk through its open doorway to reach the first floor. The short
staircase in the brick arch leads back to that tower. Walk through the open
edge of a stone staircase to move between floors. The entrance can face any
of the four directions.
Procedural dungeons have one to five floors. Small crypts have at least two.
Each world seed places at least one small crypt and one large dungeon, with up
to two medium dungeons. A large dungeon can contain medium and small floors,
and a medium dungeon can contain small floors. The entrance can use a smaller
layout, and at least one floor matches the dungeon's overall size. Each floor
has its own room count and layout. Rooms range from 3×3 to 30×30 tiles and
connect via corridors. Compact rooms are most common, followed by standard
rooms and spacious halls. A few seeded layouts favor halls.

The world seed assigns each floor an encounter profile. Skeleton floors
have many skeletons and a few traps, trap floors have many spikes and weak
tiles with a few skeletons, and mixed floors have a share of both. The
generator favors changes in profile between floors. The profile and floor size
set separate budgets for monsters and traps. The overall dungeon size sets the
strength of skeletons and secret-room guards. Each regular monster spends one
point, and trap points yield 15 percentage points more placements per floor
after the first, up to 160% on the fifth floor. Unused points can open extra
starting constellation stars for the regular monsters on that floor. The
Game / Dungeons overview in Storybook shows both sizes, the budgets, the
remaining points and the generated enemy, trap and chest positions. Enable the
secret reveal control to include guarded chests hidden behind breakable walls.

Some rooms have a second staircase set into the floor, away from the regular
stairs. You can enter it from any side. It leads to a separate one-tile ascent
set into the wall of the lower floor. Each route returns to its own landing.
When a cave has room for a shortcut, one additional staircase skips a floor.
It can give one floor three descents. The matching ascent skips the same floor
on the way back. Automatic travel between floors follows the ordinary stairs.

Spacious halls can contain a separate walled chamber with a row of stone
columns. Wooden doors guard those chambers and some corridors, including routes
to stairs. Open them from either side. Skeletons can open unlocked doors while
following a route.

On the third floor, stepping in front of one seeded closed door can play a
scream if you are alone in the cave. A second living player character or a
companion on any floor silences it. The scream plays once per approach, with
no distance falloff. Opening the door during playback raises the volume from
80% to 100%. The door stays silent after its first opening.

Some floors hide extra rooms behind ordinary-looking masonry. Listen for a
draft within two tiles as you walk along the wall or stop nearby. Melee strikes,
arrows and damaging spells can open a passage. A secret room may hide another
wall. Two skeletons guard a shared chest in the last room. Opened passages,
remaining loot and permanent defeats persist for the world session, including
when you leave a floor or refresh the browser.

Rooms and corridors can contain traps. Spike plates leave room to walk around
them. A corridor can have a concealed weak tile if the passage stays open
around the pit and there is a safe landing one floor down. Within three tiles,
the stone crackle is louder as you walk past and quieter while you stand.
Walls block the crackle. While you can hear it, the cave wind plays at one
third of its usual volume.
A heavy enough creature breaks the tile by stepping onto it. An untargeted
melee strike can also break the tile directly ahead. The pit stays open for the world session and drops
creatures onto the corresponding spot one floor down. An unexpected or forced
fall deals 30 base physical damage. Stepping into an open pit deals 20. Physical
protection applies to both. The debug dungeons with two or three floors have
signs next to the weak tiles.

Hidden floor spikes leave holes visible once triggered. The first strike
deals 50 base physical damage and later strikes deal 40. The tile re-arms
after 30 seconds and strikes again if a character is still standing on it.
Each plate has its own cooldown. Generated caves use extra spikes when a
weak tile would have no safe landing, including on the deepest floor.

In procedurally generated dungeons, fat zombies can appear in spacious rooms on mixed floors from the second floor onward.
They have 800 base health. Their slow melee hit pushes
surviving targets away and drains up to 25 extra energy when it moves them.
Each starts with part of the Heavy Flesh constellation unlocked. A killing
blow against a living enemy opens one more star. Fat zombies leave a Zombie
heart in their bodies, and hostile skeletons
leave a Bone. Loot the trophy within a minute to keep that enemy down for the
world session. Otherwise, it rises where it fell with half its maximum health.

General merchants in Novogorod sell torches for 3
gold and lanterns for 10. Equip one in the inventory's Light slot. Both cast
light farther ahead of you, with lanterns reaching farther than torches.
Press F near a lit wall torch from the room side to take it. It goes into
your Light slot if free, or into your bag if you already have a light equipped.
The floor immediately underfoot is faintly visible in the dark. Light reveals
the stone exit along with the surrounding masonry as you approach it.
Darkness affects the rendered scene. Server reach and line of sight use the
usual rules.

The City Portal spell opens a two-way portal between the dungeon and Novogorod.
A pursuing monster that sees you cross can use the same portal while it lasts.

## Finding the game rules

- [World travel](../knowledge/world/travel.md), [movement](../knowledge/world/movement.md) and [danger](../knowledge/world/danger.md).
- [Resources](../knowledge/body/resources.md), [bags](../knowledge/inventory/bag.md), [containers](../knowledge/inventory/containers.md) and [repair](../knowledge/equipment/repair.md).
- [Trees](../knowledge/forestry/chopping.md), [planting](../knowledge/forestry/planting.md), [brushwood](../knowledge/forestry/brushwood.md), [stone](../knowledge/mining/stone.md) and [farming](../knowledge/farming/wheat.md).
- [Blueprints](../knowledge/construction/planning.md), [construction](../knowledge/construction/work.md) and [deeds and keys](../knowledge/construction/access.md).
- [Crafting](../knowledge/crafting/making.md), [orders](../knowledge/crafting/orders.md), [trade](../knowledge/economy/trade.md) and [worker requests](../knowledge/work/requests.md).
- [Combat](../knowledge/combat/attacks.md), [ranged attacks](../knowledge/combat/ranged.md), [magic](../knowledge/combat/magic.md) and [training](../knowledge/combat/training.md).
- [Learning](../knowledge/development/learning.md), [practice](../knowledge/development/practice.md) and [constellations](../knowledge/development/stars.md).
- [Prayer schools](../knowledge/faith/schools.md), [rescue](../knowledge/life/death-rescue.md), [resurrection](../knowledge/life/resurrection.md), [graves](../knowledge/life/graves.md) and [purification](../knowledge/life/purification.md).
- [Conversation](../knowledge/social/conversation.md), [exchange](../knowledge/social/exchange.md), [companions](../knowledge/social/companions.md), [parties](../knowledge/social/party.md) and [contracts](../knowledge/quests/contracts.md).
- [Theft](../knowledge/law/theft.md), [city justice](../knowledge/law/justice.md) and [absolution](../knowledge/law/absolution.md).

## Inventory, containers and interaction menus

**Q** toggles self-selection. **Tab** cycles nearby visible non-hostile
characters, recoverable bodies and objects. **E** cycles hostile characters.
Both cycle from nearest to farthest. **Shift+Tab** and **Shift+E** reverse the
respective order. **F** performs the selected target's
sole action directly or opens that target's choices. Without a selection, it uses
the nearby interaction in the facing direction. Menus consume gameplay keys and
release held movement. Arrows or W/S select a row, F/Enter/Space activates and
Esc closes the owning window. The key that opens a menu does not activate its
first row; holding confirmation does not repeat it.

Face a storage container and press F to inspect it. The backpack is on the left and
shared contents on the right. Left/right arrows switch sides; up/down or W/S
selects a row; F confirms the transfer. Use **Забрать всё** for the available bulk
transfer. Jugs, tubs, dressers, barrels and crates each show their capacity and
which items fit. The full bag does not prevent inspection. Escape closes the chest or
standalone inventory even after a background click. Lost reach, travel, death or
disconnect closes an inspection. For a body choose **Обыскать**; its window also
offers **Взять золото** and accepts no deposits.

The inventory shows **Золото**, including zero, and **Прочность** as percentage,
points and a bar for equipped, selected or keyboard-focused equipment. Broken
items are marked as needing repair. Item action and focus shortcuts are described
below with the hotbar.

Putting on or taking off body armor takes 3 seconds, boots take 2, and weapons and
portable lights take 1. Replacing a piece takes twice as long. The previous piece
stays equipped until the change completes. Follow the timer in the inventory or
on the game screen. Movement, damage or **Отменить переодевание** interrupts the
change. Nearby players can hear clothing and gear being handled.

Nearby signs show their name while faced, or while standing on their footprint.
Press F to read the authored details. Turning or moving away hides the hint.
Wells, troughs, cave springs and eligible small pond shorelines offer a drinking
action. Wells and troughs restore up to 65 energy, cave springs 75, bare ponds
40, and ponds with plants 30. Each drink also restores 3 satiety to living
characters, even at full energy. Drinking from a pond with
plants carries a 95% poison risk, compared with 10% at a bare pond. Wells are safe
to drink from. Pond poisoning lasts five minutes and appears in the effect strip.
Some vegetated ponds have submerged rocks with animated ripples.
Cave springs on mixed floors can attract up to three slimes across a generated dungeon. A defeated slime
returns after ten minutes. They can follow stairs up to two floors from their
home floor while staying inside the same dungeon.

## Gathering, planting and farming controls

Equip a suitable tool in the inventory, then click a resource or select it and
press F to start approaching and automatic work. Manual movement, Esc, another
command, equipment changes, damage, stun, death, disconnect or travel stop that
work. It also stops when the tool, energy, space or access is insufficient.
Cancellation never substitutes another source or resumes by itself. Adult trees
fall after two units of wood and leave a shorter log after four. The same action
continues to harvest the log. It grows moss after five minutes without a hit.
A stump has its own clearing action. Approach a farm bed and press F to sow or harvest.

Assign **Саженец** to any hotbar slot with Shift plus the slot key, then click or
press that slot to select a plot. The binding remains when the bag is empty.
Arrows move the selection, F/Enter or clicking confirms, and Esc cancels. On a
phone the first touch selects; the next touch or hint button confirms. The future
trunk is gray while checking or forbidden and yellow only after the authoritative
preview accepts it. Invalid confirmation keeps selection open with a short
reason. Confirmation starts ordinary walking to the plot. F on a growing sapling
shows growth information and **Срубить без добычи**. Exact outputs and timings
belong to the relevant professional knowledge articles.

## Planning and building a home

Open **P → Ремесло → Чертежи**. Start with **Изба** or **Двор без дома**.
Under **Библиотека чертежей → Дома Новогорода**, select any of the eleven
city plans and click **Загрузить** to edit a copy. A copy includes the house
and furnishings. The chapel copy includes its paths, fence and six decorative
headstones. Spawn points, the tower, service roles and quest objects stay in town.

The cottage example is a 5×5 house on a 6×6 plot, with a window, bed and
chest. Its full estimate is 20 wood, 2 stone, 4 brushwood and 1 fiber.
A small yard with a chest is a quicker first project and needs only 2 wood.

1. Set the plot size, add a house if wanted, and adjust its size, offsets,
   wall material, roof colour and south entrance. A plot has 3–20 cells per
   side and up to one rectangular house, at least 4×4. Leave a route from each
   room to the entrance and space to use the furniture.
2. Choose a piece and click a cell, or focus the grid and use the arrows and
   **F** or **Enter**. To move an item, choose it and then its destination. Use the eraser,
   undo and roof preview to check the layout. The estimate updates as you edit.
   Save locally or download a JSON copy. Importing a plan restores the design.
3. Go outside Novogorod on the surface. Stand by the intended plot boundary,
   select yourself or a nearby client, then choose **Выбрать место**. Move the
   projection with the mouse or arrows. Red cells show obstructions. Clear
   the proposed footprints and keep roads, travel edges, entrances and other
   plots free. **Esc** returns to the editor. Confirm with **F** or **Enter** when the
   server accepts the location. A client must accept nearby before receiving
   the deed. Leave a free bag slot for it.
4. Approach the new marker and open **P → Ремесло → Открыть смету**. Choose
   **Внести материалы** to transfer needed supplies from your bag. Anyone may
   make deliveries or build. Bring enough for the next piece, then select
   the marker with **Tab** and press **F** to work. If nothing can be built,
   **F** opens the estimate. The character walks to each work spot. Keep the
   path clear and let the timed actions finish. To pause, stop work or move
   manually. Completed pieces stay in the world.

**Planning** counts the first roof, storage, garden bed and workshop milestone
per project for its author, even when others do the building. The whole plot
counts toward the size limit. A new planner can mark out 36 cells. At 1, 3, 6,
10 and 15 milestones the limit rises to 64, 100, 144, 225 and 300. Level 1
unlocks cabinets, dressers and locks, level 2 ovens and furnaces, and level 3
stone walls. Advanced pieces can wait on site until the planner qualifies.

**Building** rewards completed work. A piece initially takes 2 seconds and
costs 4 base energy. At 4 and 30 pieces, the time falls to 1.6 and 1.2 seconds.
At 12 and 60 pieces, the base cost falls to 3 and 2 energy. Both branches
belong to the Artisan constellation.

**Remodeling and stopping work.** Carry the deed to the marker and choose
**Перестроить** to change partitions, furniture or the yard. Plot size, house
exterior, windows and entrance stay fixed. Moving storage keeps its contents.
Empty it before removal and finish active work before moving a station. Use
**Забрать остаток** for surplus supplies. Cancelling a partial build leaves the
installed pieces and releases unspent supplies for collection. Approving an
updated plan resumes construction. Before the first piece, cancel and collect
any remaining supplies to release the land.

**Access.** Handing over the deed transfers editing rights. Lost deeds cannot
be reissued. Use **F** at a new entrance lock with the deed to claim the first
key. Once issued, the lock stays in place during remodeling. Close the door
before locking it. Copying a matching key costs 1 iron.
Anyone inside can release the bolt or spend 1 iron to replace the lock and
receive a new key. Replacing the lock invalidates all old copies. Keep a
spare outside. If the door is locked, nobody is inside and every key is lost,
the deed alone cannot restore access.

Plots, completed buildings and their contents last for the current server
session. Saved blueprints remain in this browser after a world restart. All
eleven Novogorod buildings use the same blueprint geometry and start complete.
City services, residents and the Bell belong to the authored city.

## Satiety, baking and freshness

Living players, residents and creatures start with 100 satiety and lose 5 points
per minute of gameplay. At zero they die through the normal death and revival
rules. The world pause stops hunger. A disconnected character still present as
an Echo gets hungry while the world runs. Travel and reconnect keep the current
satiety. Resurrection restores at least 30 points and an ordinary respawn
restores 100. Undead and training dummies have no satiety meter.

The HUD shows your satiety. The necromancer Savva starts with Astral Satiety, a
passive star of Ash. A surviving skeleton within five tiles of him in the same
location pauses the loss of satiety, regardless of whom it serves. The loss
resumes at the same value when the last nearby skeleton leaves or dies.

Enter Elisey's bakery in Novogorod and press F at the bread oven. Choose one to three portions of a single recipe. Bread costs three grain per portion, and every batch uses two wood in addition to the ingredients. A batch takes 50 seconds of gameplay and rolls a 50% chance of success separately for each portion. You can start with a full bag and leave while it works. Successful portions go to your bag together when you're alive, nearby and have enough space. Otherwise they stay in the oven. For the first 60 seconds after completion the original baker can collect while alive, including after resurrection. Anyone within reach can collect after that. If all portions burn, the oven is free for a new attempt. Spent ingredients and fuel are used up regardless of the result.

Three successful portions unlock Cooking in the Artisan constellation and raise the chance to 75%. A living baker gains one practice point per successful portion. Further practice can raise success to 90%, shorten a batch to 40 seconds or double the shelf life of that baker's oven output. The recipe stars branch independently. Bitter buns also require the Herbalist's Healing Pair star. Charm buns require Herbalist.

| Food           | Ingredients              | Recovery          | Satiety      | Shelf life |
| -------------- | ------------------------ | ----------------- | ------------ | ---------- |
| Bread          | 3 grain                  | 35 HP             | Fills to 100 | 30 min     |
| Rusks          | 1 fresh bread            | 20 HP             | +50          | 5 h        |
| Apple pie      | 2 grain, 2 apples        | 50 HP             | +65          | 45 min     |
| Bitter bun     | 3 grain, 2 healing herbs | 75 HP             | +50          | 30 min     |
| Charm bun      | 3 grain, 2 magical herbs | 40 HP and 40 mana | +50          | 30 min     |
| Road flatbread | 2 grain, 3 common herbs  | 40 energy         | +60          | 2 h        |

Apples restore 15 satiety and last two hours. Freshness uses the server's wall clock in bags, containers, on the ground, at the bakery and inside the oven. It keeps running while the world is paused. Check the item tooltip for remaining freshness. **Discard** destroys spoiled food. Living characters can eat for satiety, health, mana or energy when the food can replenish that resource.

When the Bell is active, Elisey buys and sells all six kinds of baked goods at changing market prices. Savva sells and buys apples. A customer receives the freshest available items. The city buys food with at least half its shelf life remaining. Elisey takes orders for bread, rusks and apple pies. The city refunds the deposit if an order burns through all three attempts, spoils before pickup, or loses its baker permanently.

At 25 satiety or less, residents eat fresh, unreserved food from their own bag first. In their home city they can take a portion from the shared warehouse when their bag has no available food. The hungriest residents eat first, and the soonest-expiring portions go first. A resident may eat again whenever their satiety falls to 25. The market reports food actually consumed and spoiled in the last ten minutes. Elisey bakes up to three loaves every 75 seconds when the bread stock is below 24 and dries surplus bread into rusks. He and the smith draw fuel from the same stock above the shared wood reserve. The lumberjack brings back apples from timber trips to nearby orchards.

## Trading, contracts and rescue windows

Friendly character interactions open their reachable choices. **Покажи товары**
opens a separate shop; the return button or Escape goes back to dialogue. Until
the city Bell is active, purchases, sales, repairs and artisan order placement or
collection are unavailable to customers, including through old windows. The
municipal farmer can deliver grain, the baker can stock the warehouse, and the
town smith can repair issued worker tools without charge while the Bell is
silent. Conversation, quests, Sister Vera, self-crafting and ordinary work remain
available. Artisans
have **Купить** and **Заказать**; Ignat also has **Ремонт**. An order confirmation
shows its deposit and remaining payment, and its status shows material shortage,
queue or readiness. See [orders](../knowledge/crafting/orders.md) and
[Ignat](../knowledge/settlements/novogorod/ignat.md) for the underlying rules.

While the Bell is silent, ask Mira about the city order. The first successful
delivery of three slime hearts prepares the Bell. If someone else finishes it
first, you keep your hearts. Enter the chapel and interact with the Bell to
activate it. Worlds that start with the Bell ringing already have Kaplya.
See [the Bell](../knowledge/quests/bell.md).

Before accepting a quest choose **Вся награда сдающему** or **Поровну группе**
(the default). Check the [reward rules](../knowledge/quests/rewards.md) before
you decide. The journal shows active quests and paid shares. The party window
shows presence and contribution. Near the issuer, say **«квест готов»** and
confirm with **Сдать**. For [worker requests](../knowledge/work/requests.md),
use **Передать трофей и доложить** first and claim the reward after the worker
returns.

A selected grave offers inspection. Attack and use **Упокоить могилу** from the
action bar. Its segmented ring shows shared purification progress. Bind known prayers with
Shift+1–4; resurrection is a mode of the appropriate prayer, without a separate
hotbar action. The preview shows earned information, targets and actual costs.

During rescue, **Начать сначала** voluntarily ends the current identity and opens
character selection after final death is confirmed. It does not transfer the old
identity's inventory, skills or orders to the new one. Read the [rescue](../knowledge/life/death-rescue.md)
and [death](../knowledge/inventory/corpses.md) articles before choosing.

## Law and city actions

Use **C** to sneak, approach a living character and choose **Попытаться украсть**
through F. A witnessed attempt can make **Позвать стражу** available to the victim.
Near a city guard, eligible evidence provides **Пожаловаться на …**. These are
different actions: an urgent call and a formal complaint. Near Sister Vera, choose
**Отпустить грехи** to inspect the available absolution action and its price.
The [theft](../knowledge/law/theft.md), [justice](../knowledge/law/justice.md) and
[absolution](../knowledge/law/absolution.md) articles describe their consequences.

## Movement sounds and keyboard interaction

The game menu has a **Без звука** toggle for music, footsteps and all event/UI sounds. Normal play saves this preference in the browser. `?test=1`, `?mute=1` and builds started with `VITE_GAME_AUDIO_MUTED=1` force silence before the first playback, regardless of saved settings; sound cannot be enabled within those sessions. Muting immediately stops current voices, and unmuting normal play resumes music at its authored volume while retaining the current footstep surface map.

**NPC voice** starts enabled and remembers your choice. Master mute and silent sessions also mute NPC speech.

Footsteps come from the hidden authored `Footstep surfaces` Tiled layer. Grass and soil use soft clips, stone uses dry concrete steps and wooden interiors use wood steps, with three variations per material. Slimes retain their own hopping sound. Audible footsteps include other living characters in the current location and fall off quadratically, with a normal walking range of 240 world units. Sneaking is quieter with shorter range; dashing is louder and carries farther. Movement must actually change position; standing against a wall, death, map changes and large snapshot jumps do not produce fake steps. Each playing voice has its own gain and the mixer limits simultaneous steps; hiding the page or stopping the game clears them.

The context action menu follows the focus and activation conventions in [W3C APG Menu Button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/) and [Menu](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/). The broader idea of one nearby action key is also present in [Stardew Valley controls](https://stardewvalleywiki.com/Controls); Ratata uses F for the context action.

## Cartography

Speak to Nestor in Novogorod to learn cartography and buy paper, quills and
ink. Trained cartographers see nearby survey points. Approach a point and
press **F** or choose **Survey area** in the Map tab. After three different
views the area appears on the sheet. For a dungeon, use **Sketch room**
while standing in a new room. Traversed corridors and stairs connect rooms as
you add them. The progress of a survey belongs to the individual sheet.

Anyone carrying a map can read it with **M** or inspect the current location
on the minimap. Trained readers also see their own position on surveyed
ground. The regional sheet covers up to 25 locations, and each dungeon has
its own sheet containing its floors. You can add surveys to a purchased map.
Practice opens faster surveying, the ability to work with two views, and the
ability to copy or combine compatible maps. Copies are independent items.

Nestor's archive begins with Novogorod and two nearby locations. He quotes
and pays for areas and dungeon rooms the archive still lacks, then keeps the
sheet. Any player can order a copy of the archive for a region or one
dungeon. Pay a deposit, then return to claim the copy with the balance and
space in your bag. Maps and the shared archive last for the current server
session.

## Routes, markers and scenarios

Click empty ground to replace the current walking route. **Shift+click** appends
another numbered destination, up to 32. Each marker disappears only after actual
server-confirmed arrival; remaining numbers stay stable. The server first tries
the exact click. If it cannot reach it, it chooses the nearest reachable cell
within two tiles and moves that numbered marker to the accepted destination.
An impossible new point is rejected with a notice and preserves the old route
and numbering. Appending validates the next segment without rebuilding the
current path. If an accepted route becomes blocked, the active marker and HUD
show a server-owned countdown. Ten seconds without progress cancels the entire
remaining route with one notice; stun and action locks freeze that budget.
These temporary routes are separate from the pathfinder's intermediate cells,
saved N markers, scenario destinations and interaction reach rules.

Press physical **N** to remember your current place. The game menu's **Метки** window
also offers **Поставить здесь** and lists personal markers with their location names.
It supports renaming and deletion. Personal markers are separate from physical
maps and remain with their owner. Markers, scenario definitions and current runs live only in
server memory, attached to the current identity. Rejoining and resurrection retain
them; permanent death, abandoning that life or restarting the world removes them.

Open **Сценарии** from the game menu. In **Готовые**, choose a template and create
a personal copy. Fill in your own markers and settings, then save and start it
from **Мои**. The builder and pseudocode edit the same definition. Before saving,
the game validates actions, targets, selected steps and sequences, and owned
markers. This release replaces the previous scenario format. Old scenarios and
runs do not carry over.

A scenario has a main route and optional reactions that start named action
sequences. Choose one pass, a fixed number, or a continuous repeat. Each pass starts
at least five server gameplay seconds after the preceding start. When the main route
ends early, reactions remain armed until the end of that window. If a reaction
matches, the first one in display order wins and skips the remaining route steps.
Only one reaction can run per pass, and the next pass starts with a fresh route.
A reaction can optionally post a private notification.

For example, create a marker at a grove and another at a chest, then copy
**Лесоруб**. The route goes to the grove, gathers wood, and unloads the batch.
Unloading the acquired batch includes items that merged into an older stack.
Its full-bag reaction can unload all matching items in the backpack. Equipment
stays equipped. You can also react to a visible enemy, a nearby friendly character,
a selected ripe plot, or the result of a specific main-route step. The **Следовать
за дружественным персонажем** template uses the normal Follow command when the
executor sees a nearby friend and is not already following anyone.

```text
repeat forever
main {
}
sequence "Следовать" {
  follow reaction_target
}
on friendly_nearby(5 tiles) while not_following -> "Следовать"
```

Movement can optionally use a normal dash along an available route segment.
An ability step selects a learned ability and a supported target. The server checks
perception, reach, costs, cooldowns and consent at execution. Movement and work
report blocked paths and unavailable targets. The run keeps its own saved steps
and marker coordinates, so changing the copy in your library does not change
the active run. Explicit object selections retain their location. A helper's
latest completed or stopped result remains available to its customer after the
helper returns to its normal routine.

Use **Пауза**, **Продолжить** and **Остановить** in the scenario panel or active-run
controls. Manual movement, a replacing click or a manual combat action pauses the
scenario. World Escape pauses it after any owning window has closed. Opening a
window, hiding the page and releasing held movement do not cancel a scenario.
After disconnect, the character remains in the world as a vulnerable Эхо and
continues the run. Rejoining returns control to the same identity. Temporary death
suspends execution; resurrection resumes only after revalidating the current step.

## Искра, Эхо and companions

**Искра** marks a character currently controlled by a person or a model.
**Эхо** follows local routines or an assigned scenario. Even a speaking slime
can be an Эхо. For NPCs the interface shows **Модель** or **Сценарий**.

After you disconnect, your hero leaves the party but remains visible and
vulnerable as an Эхо and can continue a running scenario. Follow the
[sign-in instructions](#play) to return to that hero.

Press **Enter** to speak in **Рядом**. A selected character takes priority. With no selection, a name at the start addresses all nearby characters with that name. An unaddressed remark can reach every nearby character. A speaking NPC with an available model may take a turn and answer or stay silent. Select a nearby resident and press **F** for **Шёпот** and their available services. Mira's **Городские дела** opens the city quest and report, and **Обращения работников** shows the clerk's published requests. [Companionship](../knowledge/social/companions.md) and [routine work](../knowledge/work/routines.md).

Use **F** on a nearby guild representative to take an offered contract and choose who shares its reward. View active contracts in **P → Квесты**. Use **F** on a nearby player to invite them or answer their invitation, and use **Покинуть отряд** in the party panel to leave.

Mira, the necromancer Savva, Kaplya, Leia and Bran can use AI to choose
activities. Other residents can use it when addressed. See
[NPC reasoning, readiness and world modes](npc-ai.md).

Routine gathering and farming use the same scenario movement and work actions as assigned jobs. Danila finishes felling a tree before returning to the merchant with the logs and any collected brushwood. When the timber reserve is sufficient, he takes a break at the plaza, by the shop or near the guild. When the city needs more wood, he delivers any logs still in his bag before heading back to the grove.

Agafya uses the same town rest stops when the grain warehouse reaches its target of 66. She starts with Full Sheaf and works toward 36 grain per five-minute shift while the city needs grain. She can deliver the whole available batch up to warehouse capacity, even if it exceeds the amount requested. If she has less than the warehouse needs, she may finish collecting her current batch before selling. She keeps one grain for municipal seed exchange when she has no seeds. Field workers with no food in their bag head back for a meal at 35 satiety or less and retain their assignment.

When danger blocks work, Danila, Gordey or Agafya reports to Mira. After the quest holder requests turn-in, the worker returns to the original worksite, checks safety with a real profession action and reports back before the reward is available. Guard, artisan, companion and hostile strategies retain their server-owned policies.

Прохор and Дарья wander the city streets. Players can ask Kaplya, Leia and Bran
for companionship. They can decline an order or be busy with an earlier promise.

A conversation can pause a resident's work until the last visitor leaves.
Walking away, losing sight of the resident or an urgent threat can interrupt it.

## External agent MCP

The optional native stdio MCP server controls eligible NPCs through the same authoritative intentions. It does not edit their coordinates, HP or inventory. Start the backend with a `GAME_AGENT_TOKEN`, then launch the MCP process with the same token:

```sh
GAME_AGENT_URL=http://127.0.0.1:3000 GAME_AGENT_TOKEN=your-local-token-at-least-24-characters bun scripts/agent-mcp.mjs
```

Use `ratata_observe` with an optional `locationId` for a location or `actorId`
for the NPC's own view. Use `ratata_act` with an `actorId` and a `decision`.
The [MCP adapter](../scripts/agent-mcp.mjs) lists supported commands and fields.
The URL must be local and the matching token must
contain at least 24 characters. Without a backend token the HTTP agent routes
are disabled. See [agent playtesting](agent-playtesting.md) for commands and
results, [character control](../openspec/specs/character-control/spec.md) for
lease expiry and `wait`, and [inventory](../openspec/specs/inventory/spec.md)
for private container access. The bridge leaves global Codex settings untouched.
The browser's `window.__ratataTest` controls a player independently.

## Hotbar, target focus and combat feedback

The four 48px action slots reset for each new character identity. Slot 1 starts with basic melee attack. Ranger starts with Quick Shot and Sniper Shot in slots 2 and 3, Arcanist with Spark and Barrier, and Cleric with Prayer in slot 2. Vanguard starts with slot 1 only. The panel tries to place each newly known active ability in the first free slot once per character. If all slots are full, the ability stays available for manual assignment. Clearing a slot keeps it empty until a new ability fills it or you assign something manually. Reloading the same tab keeps that character's assignments in the current world.

Use Shift+1–4 to choose basic attack, a known ability, a kind of food, or clear a slot. A second press on the same ability slot within 300 ms enables server repetition. Use Esc or manual movement, including clicking the ground, to stop it. Choosing a different action replaces it. Held keys do not repeat. Only one slot repeats at a time. The food slot retains the chosen icon when its bag supply runs out. Each use selects a fresh instance of that food when it can restore a resource. The active slot has an outline and ↻ marker and shows what it is waiting for.

Focus supplies a preference to each hotbar action. A forward attack can still start while a friendly character, yourself or an unrelated object is in focus. Prayers with an incompatible preference follow their own recipient priorities. Cooldowns, resources, action locks and eligibility checks still apply.

Each prayer considers a suitable explicit focus first. With an absent or unsuitable preference, the priority depends on the school:

- **Coal Mother** revives an eligible fallen party member, then heals the party member or caster with the lowest remaining health percentage. Other eligible allies follow in the same order. Learned Punishment, an eligible grave and a manual-only ward follow when there is no need for aid. A suitable explicitly selected grave takes priority.
- **Nameless Wanderer** chooses the nearest eligible ally who is missing energy, then the caster. A manual cast can start the Road Song even with full energy. While it lasts, the song speeds up energy recovery for the caster and eligible nearby allies. The primary recipient is also eligible for the closing gift.
- **Blind Archivist** chooses the nearest eligible ally who is missing mana, then the caster if they are missing mana. Recipients need a refillable mana pool.
- **Keeper of Ash** chooses the nearest eligible fallen undead ally, then the nearest wounded undead ally, then the wounded caster if undead. The learned Brand can then choose a nearby eligible enemy. An eligible explicitly selected enemy can receive the Brand directly.

Distance breaks ties within a priority, then character or grave ID. Every repeated prayer chooses anew before it starts and waits if no useful recipient or effect is available. The Road Song repeat waits until an eligible participant within its range needs energy. Changes to focus affect the next cast. A prayer already underway keeps its resolved intent and can still be interrupted by normal gameplay. Escape and manual movement end repetition. An ordinary manual prayer with no eligible effect can become devotion.

Once learned, the Coal Mother's Punishment adds damage to nearby eligible undead, including allies. It spends 5 mana per target from the mana left after the main miracle, starting with the nearest undead. It can also cast on its own when nobody needs help. The hotbar shows the expected target and prices, and the world outline and warnings show where Punishment can hit allies.

Basic attack can approach a valid target and swing once when in range and ready. The slot can acquire the nearest visible living enemy when there is no focus. An incompatible focus stays in place and the character swings forward, so an ordinary strike can hit a hidden wall or miss if there is no contact. A selected eligible grave or training dummy can still be attacked. A swing already in progress resolves using its original aim and the normal combat rules.

Repeated basic melee waits for enough energy for a full strike. While the slot shows that wait, press the same key or click the slot to request one weak strike. The repeat stays active and waits for energy again after the strike. Repeated paid abilities show whether they are waiting for energy or mana and resume once they can pay the cost.

An empty human weapon slot uses the permanent backup knife; the hotbar calls it
«Удар ножом». Equipping a sword or axe changes that label. A broken equipped
weapon blocks the attack until removed or repaired. All backgrounds share the
same ordinary attack rules. Learned Blade techniques can be assigned like other
abilities. «Глухая оборона» toggles once per press and highlights its slot without
an automatic-repeat marker; leaving it remains possible during its reentry
cooldown. The status explains its movement and casting restrictions. Earned combo
stacks are shown only to their owner. Attack animation phases and training guides
consume server timing and geometry; client animation does not decide a hit.

Quick Shot, Sniper Shot, Spark, Skeleton Strike and offensive Blade techniques turn toward a compatible selected target and approach until the attack can reach. The first press starts one attack. A double press keeps attacking the target. Without a compatible focus, these abilities fire or strike in the facing direction. Quick Shot spends 10 energy and pauses movement for 200 ms of aim. The Moving Shot skill at Arrow mastery level 4 lets the archer keep walking at ordinary speed while aiming and releasing. Economical Shot reduces the cost to 8 energy. Hold Target gives the next Quick Shot against the same target 10% more damage if it lands within three seconds of a useful Quick Shot hit. Sniper Shot can aim at a visible enemy or training dummy. A walking command interrupts its aim and keeps the spent energy and cooldown. The server supplies the hit geometry and release timing used by the world guides and effects. [Ranged attacks](../knowledge/combat/ranged.md) · [Magic](../knowledge/combat/magic.md)

Click **×** to clear an assigned slot, or press Shift+1–4 and choose **Очистить слот** in the assignment dialog. Clearing removes the binding, keeps all items in the inventory and returns keyboard focus to the game world.

The hotbar uses the same dark frame as the player HUD. Active slots use a light face with a dark icon, cooldowns are shown in seconds, and bound consumables show their count on the bottom edge, including zero. Inventory and the game menu sit below the hotbar. On narrow screens, the adventure shortcuts get their own row as well.

In the inventory, focus an apple's slot and press Shift+1–4 to bind it directly; Enter is not required. After selecting the apple with Enter or a click, the same shortcuts and numbered assignment buttons also work. The inventory stays open and keeps keyboard focus; assigning a slot does not eat the apple. Close the inventory with Esc, then press the slot's number to eat it.

Use arrows to move between inventory cells and Enter or F to open and confirm item actions. When equipping, consuming or transferring removes the selected item from the bag, keyboard focus returns to the same cell, even if it becomes empty. Continue with the arrows without reopening the inventory. A rejected action keeps its current menu and focus.

Tab cycles non-hostile targets, including training dummies and interactive objects. E cycles hostile characters. The selection radius is the greater of 12 map tiles and the longest learned ability range plus three tiles. Targets must also intersect the camera viewport and pass existing concealment rules. The same limit applies to mouse and party-panel selection. Changing the selected target can cancel or redirect a targeted repeat. Prayer repetition uses the new preference on its next cast. F opens the selected reachable target's actions, or uses the facing interaction when there is no selected target. Any friendly reachable character offers **Следовать**. Friendly targets use a circle and shield, hostile targets a diamond and crossed swords. Objects retain gold corners. Manual movement, stun, death, window focus loss and Esc cancel automatic control. Follow can continue across adjacent locations using ordinary movement. Menus consume gameplay keys and release held movement.

The party panel puts the crowned leader first, shows names and health with a thin bar without numeric text, and marks distant, offline or fallen members. Incoming invitations offer acceptance/refusal; pending invitations cannot be sent back to their sender.

Arrows and blue-violet sparks use the ability's server windup and selected target. Prayers show distinct Hearth flame, Road wind, Lantern constellation and Grave broken-ring motifs. Healing labels name HP, energy or mana; resurrection has a three-second casting arc and rising completion mark. Only confirmed damage or absorption creates a harmful wave and victim flares. Barriers have facets and crumble when their authoritative state ends. Stun displays **СТАН 0.9** from authoritative remaining time.

Cached Canvas graphics and bounded Excalibur ParticleEmitter bursts share a conservative 32-view scene budget: eight damage reactions, twelve transient spell/status effects, six barriers and six stun labels. Particle reservations never exceed 192. Scene changes and disposal clear effects; reduced motion preserves readable labels and stationary marks while suppressing travel, expansion, shake and particles.

Melee and skeleton strike arcs begin at the same world anchor as the attacker's hit zones, without the torso offset used by spell effects. They point toward the authoritative target, falling back to facing for an untargeted swing. Their initial position and heading stay fixed for that swing. Reduced motion keeps the same direction. The curved swing remains ordinary combat feedback. Yellow hit rectangles, directional corridors for Quick Shot, Sniper Shot and Spark, and harmful prayer geometry appear only to a living connected observer inside a map-authored training yard, clipped to its interior. Leaving, dying, disconnecting or changing maps clears them.

Novogorod's wooden training pen is placed with the current city layout and connected to the streets; use its observed building landmark rather than fixed coordinates. It retains its three-tile entrance on the west. Its stationary wood-and-straw construct uses shared character combat: select it with a click or E and use ordinary attacks or auto-attacks. Hits measure calculated damage without reducing HP, stunning, granting practice or generating rewards; weapon durability, energy and mana costs still apply. Prayers do not damage wood. Attacks from outside use the same reach and line-of-sight checks, but do not grant the yard's numeric feedback.

Combat feedback uses server-assigned grey «Промах»/«Слабый удар», light yellow «Удар», orange «Добротный удар» and red «Критический удар». Criticals take priority over weakened energy and raw-roll thirds. Exact damage on the dummy is visible from inside its yard; other combat hides amounts. Protocol 0.12.0 retains HP/MP/EN as rounded-down integer percentages without current or maximum amounts unless the observer has the server-only `exactCombatNumbers` capability. This applies to the observer's own character too. Hidden healing, absorption, barrier reserves and recovery notices do not reveal amounts. Private `resourceChecks` tell the acting identity whether an action has enough resources; commands still revalidate their actual costs. Zero-capacity resources are distinguished from empty refillable bars. Private character sheets show approximate bands; Life and Magic stars independently earn precise self-resource knowledge. Raw combat stats and hidden graph state are not sent to other observers. The local character's overhead HP bar stays hidden.

## Speech bubbles and dialogue keys

Each NPC reply appears once in an opaque ivory bubble anchored to the visible speaker. Its tail uses the bubble's measured height, including short replies; edges clamp to the viewport and long text scrolls within a maximum 360px width. Choices and shops stay in their accessible panel without repeating the paragraph. Signs retain their readable text.

From dialogue choices, **PageUp/PageDown** focuses and scrolls the speech text. **Tab/Shift+Tab** cycle between the replies and bubble; **Esc** closes the owning dialogue even after clicking the background. The same opening key does not activate the first reply. The active reply remains until the conversation closes, loses reach or its speaker disappears. Ambient speech expires and never returns from an old receipt. Every new authoritative reply, including repeated equal text, has its own speech receipt; snapshot reads retain that receipt. Personalized NPC replies are visible only to their intended recipient.

## Run locally

```sh
bun install --frozen-lockfile
bun run start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173/) on the host or
`http://<host-ip>:4173` on another device on the same network. The frontend
uses port `4173` and the backend uses port `3000`. Run `bun run start --local-only`
for access from this computer only. See [launch options](../README.md#launch-options)
to choose a different address or ports.

Use `bun run dev:backend` and `bun run dev:frontend` in separate terminals for
development. To preview a build, use the backend bundle and frontend preview.

```sh
bun run build
GAME_MAP_ROOT="$PWD/apps/frontend/public/game/map" bun dist/backend/index.js
# In a second terminal
bun run --cwd apps/frontend preview
```

The built client uses the same default ports. Set `GAME_WORLD_SEED` before
launching the backend to reproduce a city layout. Without a seed, startup chooses
one at random. Maps are served from `/world/maps/:serverEpoch/:locationId.json`.
The client receives `world_init` before loading the current map; a new epoch
reloads it even at the same location. Static tilesets and images remain under
`/game/map`. If loading fails, use **Повторить загрузку карты**. World state,
contracts, Bell state and characters remain in memory and reset on restart.

## Proving ground

```sh
bun run start --debug
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173/) on the host or
`http://<host-ip>:4173` from a device on the same network. Add `--local-only` to
keep the proving ground on this computer. The proving ground runs with scripted
NPCs and resets on restart.

On the debug entry screen, choose a human, slime, skeleton or fat zombie.
Humans can pick a background. Skeletons start with an old sword. Slimes and
fat zombies start with their natural attacks. To compare characters, exit to
the entry screen and use a new name for each one. To continue a character,
use its existing name and type in the same browser. Reloading a game in
progress resumes that character while the server session lasts.

The 50×50 surface has open edges and movement stops at the map boundary.
Signs point to an open training yard with a practice dummy, Savva's refuge,
Zlata's herb garden, the Bell, the merchants and five cave entrances. The eastern
side has four ponds and a small grove with both trunk widths, apple trees and pines.
The southwest storage area has a chest and all five furniture containers for testing transfers. The oven supply crate holds twelve grain stacks, apples, three kinds of herbs and fuel. The neighboring crate holds more fuel, for twenty logs across the two crates. Elisey has separate grain and wood in the city warehouse.
South of the herb garden, approach a stone and click it, or select it with Tab
and press F. The experience stones can be used repeatedly, granting exactly
enough XP for the next level in their respective constellations.
Use the Slime and Undead stones to advance those paths. The Heavy Flesh stone
opens one available star per use for a fat zombie. Compare attack reach and
timing at the dummy, then use the Combat Cave to test against moving enemies.
A slime can select a nearby wild herb and press F to eat it. Press F at a body
to open its actions, then choose Devour body. Stay still for five seconds to
finish the meal and gain Slime experience. A body restores 50 satiety and a wild
herb restores 15. Eating another character's body can
end that character's chance to be revived.
The debug-only Mega Merchant sells ordinary stock for zero gold, including
bones and the three slime hearts for Mira's Bell delivery. Whisper to Mira to
accept and turn in «Сердца для колокола памяти». The regular shop opens after
the Bell rings. Elisey bakes for the warehouse from the city's finite grain supply and opens public sales when the Bell rings. The four kinds of plants regrow in ten seconds.
The Combat Cave has one floor with four labeled doors. From left to right, the doors lead
to a sword-wielding skeleton, a fat zombie, a slime and an unarmed skeleton.
The three fixed exploration caves have signs by their final floors' hidden walls. Attack a
wall to open the secret and find its guarded chest. The Generated Cave to the right of the
Combat Cave has five procedural floors with the maximum room count for each floor's size.
The one-room cave also has a sign beside a concealed spike plate for testing.

Set `GAME_DEBUG_LOOT_SEED` before `bun run start --debug` to reproduce the Generated Cave
and the additional chest items in the fixed caves. The same seed also reproduces the debug oven's sequence of baking rolls. The default is `ratata-debug`.
Run `bun run test:e2e:debug` for headless Chromium playthroughs.
Run `RATATA_DEBUG_CORPSES_ONLY=1 bun run test:e2e:debug` separately to verify that the
Fat Zombie's corpse survives travel and that the zombie returns after a minute
when its heart is left in the corpse.
Set `RATATA_DEBUG_TEST_HOST` to the host's LAN IP to exercise that address.

## Agent test interface

Open `http://localhost:4173/?test=1`. This opt-in mode works in the production build and exposes a compact panel and `window.__ratataTest`. It has no teleport, damage or inventory bypass. Commands go through the same validated WebSocket protocol as ordinary play.

For autonomous playtesting, use `observe()` to discover targets and candidate commands, `navigate({ targetKey })` to approach them, `travel(direction)` to cross observed exits, and `act` / `waitFor` to inspect outcomes. These methods use the existing player connection. Navigation returns a measured terminal status; `act` receiving a newer snapshot is not a server success acknowledgement. See [AI playtesting interface](agent-playtesting.md) for the API, cancellation rules and a complete quest workflow.

```js
await window.__ratataTest.join('Explorer', 'ranger')
const state = window.__ratataTest.getState()
await window.__ratataTest.moveFor({ x: 1, y: 0 }, 500)
window.__ratataTest.send({ type: 'move_to', target: { x: 680, y: 728 } })
window.__ratataTest.send({ type: 'interact', targetId: 'npc_merchant_1' })
window.__ratataTest.send({
    type: 'gather',
    nodeId: 'a node ID from the snapshot',
})
window.__ratataTest.send({
    type: 'companion_request',
    targetId: 'npc_princess_1',
    request: 'talk',
})
window.__ratataTest.send({
    type: 'learn_skill',
    skillId: 'fireball',
    targetId: 'npc_scholar_1',
})
window.__ratataTest.send({ type: 'pray' })
window.__ratataTest.inventory(true)
window.__ratataTest.stop()
```

`getState()` returns a detached snapshot including current location, player, resources, quest, notices and final-death status. The interface is absent without `?test=1`. Timing, ownership, proximity, inventory capacity, costs, kills and lifecycle remain server-authoritative.

## Verification

Backend tests cover combat reach, map connectivity, crossings, isolated locations, quest credit, reward duplication, gathering/crafting, progression, resurrection/permadeath, atomic theft, private outcomes and bounded crime reactions. Frontend tests cover controls, theft interactions, hit presentation and movement cleanup.

The pre-commit hook uses `lint-staged` to check formatting and lint only staged files. Run `bun run check` separately for repository-wide formatting, types, lint, unit/script tests and builds. When gameplay or UI behavior changes, run the affected browser E2E scenarios manually, for example `bun run test:e2e -- e2e/social-exchange.spec.ts`. Documentation and formatting changes do not require browser runs.

The ordinary food economy test simulates one hour of city work for each Bell state. Run `RATATA_FULL_CITY_BALANCE=1 bun run test:backend -- tests/food-economy-balance.test.ts` to extend both simulations to six hours. Both durations use real worker routes, harvests, oven batches, stock accounting and resident meals.

`bun run test:e2e` runs the full standard headless Chromium suite. `bun run check:full` combines `bun run check` with that suite for an explicitly requested full verification. App browser runs start a fresh test world on backend/frontend ports 3500/5500. Plain `playwright test` also defaults to Chromium; other browser projects require an explicit selection.

Additional suites run manually from the repository root:

- `bun run test:e2e:firefox` — standard game scenarios in Firefox.
- `bun run test:e2e:webkit` — standard game scenarios in WebKit.
- `bun run test:e2e:graves` — desktop and mobile grave lifecycle scenarios, each in a separate fresh world.
- `bun run test:e2e:storybook` — Storybook visual checks.
- `bun run test:e2e:engine` — a fresh Vite harness on port 5600 for real Excalibur rendering, loading and audio.
- `bun run test:e2e:all` — all three browsers, grave lifecycle scenarios and Storybook checks.

App and grave suites do not reuse existing servers. `E2E_BACKEND_PORT` and `E2E_FRONTEND_PORT` change the app pair; grave scenarios use the next ports, 3501/5501 by default. Grave artifacts and reports are retained separately as `graves-desktop` and `graves-mobile`, so disconnected actors, earlier deaths and encounter age from one viewport cannot alter the other. Run either grave viewport alone with `bun run --cwd apps/frontend test:e2e:graves:desktop` or `test:e2e:graves:mobile`. All gameplay actions use ordinary validated commands; long ritual scenarios wait for the real server deadline.

## References

- Wildermyth: persistent consequences of choices — https://wildermyth.com/guide/
- Caves of Qud: faction reputation — https://wiki.cavesofqud.com/wiki/Reputation
- AI Dungeon: reusable world/character context — https://help.aidungeon.com/faq/story-cards

## FOnline references and future direction

Reviewed on 2026-11-06. The newer official FOnline2 wiki describes action-based skill growth and a 20% training advantage for tagged skills: weapon skills grow through NPC kills, Medicine through treatment, Repair through repair/restoration/crafting, and Barter through NPC trade. This is useful inspiration for distinct practical professions; this game's sword practice remains tied to damaging hits. Character creation combines origins, attributes, perks and traits. Some FOnline traits forbid equipment; those restrictions are not part of our intended classless builds. Sources: [current Skills](https://wiki.fonline2.com/index.php/Skills), [creation and origins](https://wiki.fonline2.com/index.php/Races#Character_Creation), [Perks](https://wiki.fonline2.com/index.php/Perks), [Traits](https://wiki.fonline2.com/index.php/Traits).

Versions matter. The legacy FOnline2 skills page explicitly describes its 2013-era list, level-awarded skill points, books, usage-based Barter/Scavenging, and theft from players with cooldowns and town restrictions. The newer Skills list does not establish current player-theft rules. FOnline: Reloaded is a separate game whose Steal page explicitly excludes players and their followers. Treat these as separate references, not one current ruleset. Sources: [legacy FOnline2 Skills, including Steal](https://fonline2.com/wiki/Category_Skills.html#Steal), [Reloaded Steal](https://fonline-reloaded.net/wiki/Steal).

Design direction, rather than implemented features:

- Backgrounds and aptitudes can change starting strengths or practice rates; every character build must retain a path into every learnable branch. Social and noncombat careers should have useful actions of their own: negotiation, trade, repair, exploration and perception.
- Theft now uses the shared implementation described above. Future city laws can add independent witnesses, fines, restitution and local reputation; the current rules implement temporary defense, formal blacklisting and paid absolution.
- Future cities can use the separate warehouse and consumption model now implemented for Novogorod, producing reasons to travel, trade, escort caravans and take personal contracts. Markets and routes belong to world data. The 25 existing locations form a test region; additional cities and intercity transport are not implemented.

Terrain borders use connected atlas quadrants, including diagonal concave corners at road junctions and pond shores. Final generation removes isolated pond fragments smaller than a coherent 3×3 area before creating water interactions and collision metadata.
