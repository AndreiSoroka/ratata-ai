# Keyboard and mouse

[Playable world guide](../playable-world.md) · [Touch controls](touch-controls.md)

## In the world

| Input                         | Action                                                             |
| ----------------------------- | ------------------------------------------------------------------ |
| `W` `A` `S` `D` or arrows     | Move                                                               |
| `C`                           | Toggle sneak after acting, out of enemy sight                      |
| `Space`                       | Dash                                                               |
| `Q`                           | Select yourself or clear self-selection                            |
| `Tab` / `Shift+Tab`           | Cycle visible non-hostile targets and objects, forward or backward |
| `E` / `Shift+E`               | Cycle visible hostile characters, forward or backward              |
| `F`                           | Interact                                                           |
| `1`–`4` / `Shift+1`–`Shift+4` | Use or assign the corresponding hotbar slot                        |
| `I` / `P` / `M`               | Open **Inventory**, **Character** or **Map**                       |
| `N`                           | Save a personal marker at your feet                                |
| `Enter`                       | Open **Nearby** chat or send your message                          |
| `Esc`                         | Cancel or open the game menu                                       |

World letter shortcuts use physical key positions. Forward target cycling starts with the nearest eligible target. `F` uses a reachable selected target. With no selection, face the target first. The interaction either runs directly or shows the available actions.

Scroll chat history with the wheel or scrollbar. Drag across a message to select it and press `Ctrl+C` (macOS `Cmd+C`) to copy. You can still move or press `Enter` to open the chat input after selecting text. Clicking the history while typing saves your draft until you press `Enter` again.

`Esc` handles one layer per press, even if you hold the key. It closes the game menu if open. Otherwise it exits active chat or closes the current window. In the world, it cancels an equipment change first if one is underway. It can then interrupt a cast, stop an action repeat or route, pause a running scenario, or clear the target. When nothing remains to close or cancel, `Esc` opens the game menu.

Click empty ground to walk there. `Shift+click` adds a waypoint. Click a visible character to select it or double-click to approach and open its actions when reachable. Click a harvestable resource to approach and start gathering after equipping any required tool. See [routes and scenarios](routes-and-scenarios.md) and [world activities](activities.md).

Click a hotbar slot to use its action, click an empty slot or right-click a slot to assign it, and click **×** to clear it. See [combat and the hotbar](combat.md).

## Menus and inventory

- After a [connection loss](../playable-world.md#if-the-connection-drops), the game tries to reconnect once. Use `Tab` or the arrow keys to select **Reconnect** or **Back to sign-in**, then press `Enter`. You can also click either button. `Esc` keeps the connection dialog open.
- Use `↑`/`↓` or `W`/`S` to move through a menu. Confirm with `F`, `Enter` or `Space`. Press `Esc` to close it.
- In **Inventory**, navigate with the arrow keys or `W` `A` `S` `D`. Move left from the first column of your bag to reach **Equipped**. On a narrow screen, you can also move up from the top row. Use `F` or `Enter` to inspect a slot, then confirm **Unequip** to return its item to your bag. Press `Shift`+`1`–`4` on a focused food item to bind it to a hotbar slot.
- Select an amulet in the bag to choose **Main hand** or **Off hand**. Check which items will return to the bag before changing weapons. A lock on the off hand means you are holding a two-handed weapon.
- Select an arrow stack and choose **Use** to set your ammunition. The **Arrows** cell shows how many of that type remain across all stacks. Auto-repeat stops when they run out. Choose another type to resume shooting.
- Tap `F` to open a container and focus the first item that fits. If none fits, the window selects gold, an available backpack item or the close button, in that order.
- Use `←`/`→` or `A`/`D` to switch sides, then `↑`/`↓` or `W`/`S` to choose an item. Tap `F` or press `Enter` or `Space` to transfer the selection.
- Hold `F` for half a second as you open the container or while it is open to **Take all**. Each stack moves only if it fits in full. You can also click **Take all**.
- To pass the crown, click **Transfer leadership** next to a party member and confirm their name. Press `Esc` to cancel. See [party and quests](activities.md#trade-and-complete-quests).
- In the game menu, press `Esc` to resume, `P` for **Character** or `I` for **Inventory**. **Leave game** returns to sign-in. The world keeps running while the menu is open.

## Dialogue controls

Approach a character and use `F` to open their actions. Choose **Whisper** for a private conversation when available.

To address one NPC in **Nearby** chat, select them or start the message with their name. An insult, sincere thanks or an apology for a recent insult can affect that NPC’s personal opinion of you.

In **Nearby** chat, characters who hear the same question can respond or leave room for someone else to speak. A character can build on a reply they actually heard. While a character prepares an answer, the indicator appears above them. Chat history records spoken replies and errand outcomes.

- Use `↑`/`↓` or `W`/`S` to choose a reply. Confirm with `F`, `Enter` or `Space`.
- Use `Page Up`/`Page Down` to focus and scroll the speech bubble. `Tab` and `Shift+Tab` move between the dialogue choices and the bubble.
- Press `Esc` to close the dialogue. If you have opened the shop, `Esc` returns to the conversation first.
