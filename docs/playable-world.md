# Play Ratata AI

<a name="play"></a>

## Quick start

1. Start the game using the [local launch instructions](../README.md#run-locally) and open it in a browser.
2. Enter a **Hero name** or use **Generate another name**, choose a **Hero background**, and select **Enter game**. You wake up beside the chapel in Novogorod.
3. Try [gathering](play/activities.md#gather-and-plant), visit a [merchant](play/activities.md#trade-and-complete-quests), or ask Mira about the [Bell of Memory](../knowledge/quests/bell.md).

## If the connection drops

If the browser reports a closed connection, the game immediately tries once to reconnect you to the same hero without reloading the page. If the connection stays open but stops answering, the visible tab starts the same recovery after three seconds. Returning from a hidden tab starts a fresh check.

Keep the game page open during recovery. It can replace its own connection immediately. After a reload, the server may need up to five seconds from the last reply to release an unresponsive connection. A healthy connection in another tab keeps control.

The game waits up to 10 seconds for the server to confirm your return. If the attempt fails or the connection drops again within 15 seconds of the map becoming ready, choose **Reconnect** to try again. If another tab controls your hero, leave the game there first.

Choose **Back to sign-in** at any time to stop waiting. This keeps a valid saved key for a later sign-in in the same browser. Enter the same hero name to return. If the key is missing or rejected, the game takes no further action until you choose how to sign in. Permanent death ends that life. Restarting the server resets the world and its characters.

While disconnected, your hero stays in the world as a vulnerable Echo. A running scenario can continue and your hero can fall. Your party keeps your place and crown for 10 seconds after the server detects a disconnect. If you return later, you need a new invitation. Choosing to leave the game releases your place immediately. Returning on the same page shows the current world and keeps your hotbar assignments and chat history. Old notifications stay dismissed. Wait for the map to load and check what happened before repeating an action. If only the map or graphics fail, use the retry button shown for that problem.

## Controls

- [Keyboard and mouse](play/keyboard-and-mouse.md) · <a name="speech-bubbles-and-dialogue-keys"></a>[Dialogue controls](play/keyboard-and-mouse.md#dialogue-controls)
- [Touch controls](play/touch-controls.md)

Physical gamepads and hardware joysticks are currently unsupported.

## Gameplay

- <a name="hotbar-target-focus-and-combat-feedback"></a>[Combat, hotbar and prayers](play/combat.md)
- [Exploration, dungeons and maps](play/exploration.md)
- [Inventory, gathering, building, trade and quests](play/activities.md)
- [Routes, markers and scenarios](play/routes-and-scenarios.md)
- [World knowledge](../knowledge/README.md)

## Tools and testing

- <a name="run-locally"></a>[Launch from a terminal](../README.md#run-locally). See [launch options](../README.md#launch-options) for network access and custom ports.
- [Browser console and playtesting](agent-playtesting.md) for controlling a test player with `?test=1`.
- [Proving ground](agent-playtesting.md#proving-ground) for trying creatures, combat and dungeons in a test world.
- [NPC AI setup](npc-ai.md#run-locally) for running NPCs with Codex CLI or Claude Code.
- <a name="external-agent-mcp"></a>[External agent MCP](npc-ai.md#external-agent-mcp) for observing and controlling eligible NPCs.
- <a name="verification"></a>[Verification commands](../apps/frontend/README.md#run-end-to-end-tests-with-playwright) for developers.
