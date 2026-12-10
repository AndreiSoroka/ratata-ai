# Routes, markers and scenarios

[Back to the player guide](../playable-world.md)

## Queue a walking route

1. Click open ground to start or replace a route.
2. Use **Shift + click** to append destinations. The waypoints show the order your character will visit them.
3. Watch the numbered waypoints disappear as you arrive. If a click cannot be reached exactly, the destination may move to nearby reachable ground. If nothing nearby is reachable, the existing route is kept. If a route becomes blocked, the HUD shows a countdown before it cancels.

## Save a place

1. Stand where you want to leave a private marker and press **N**. You can also open **Markers** in the game menu and choose **Place here**.
2. Open **Markers** to rename or delete your saved places. You can use them as destinations in scenarios.

See [routes in the world](../../knowledge/world/routes.md) and [exploration and maps](exploration.md).

## Run the Lumberjack scenario

1. Equip an axe and save two markers, one within sight of trees and one within sight of a chest with room for wood. Choose positions with a clear path between them.
2. From the game menu, open **Scenarios → Ready-made scenarios** and select **Lumberjack**. Set **Work marker**, **Storage marker** and **Quantity**, then choose **Create a copy**.
3. In **My scenarios**, set **Repeat** to **Once** for a trial run. Choose **Save**, set **Who runs it** to **My character**, and choose **Run**.
4. Watch **Scenario progress** as your character walks to the grove, gathers wood and deposits the wood gathered on the run. If the backpack fills, the scenario can unload all matching wood from the backpack at the chest.

Use **Builder** or **Pseudocode** to adjust your saved scenario. A scenario can run once, several times or indefinitely. Optional reactions run their assigned sequence and skip the remaining main route for that pass. If several reactions match, the first one in the list runs. Edits take effect the next time you start the scenario.

## Pause or stop a run

- Use **Pause**, **Resume** or **Stop** in the scenario panel or the active-run controls.
- Moving manually, clicking to replace the route or attacking manually pauses your run. **Esc** can pause it once any open window has closed.
- A disconnected character remains vulnerable as an Echo and can keep running the scenario. Rejoin to take control. Temporary death suspends the run, and resurrection rechecks the current step before it continues. Saved markers and scenarios last until permanent death or a backend restart.
