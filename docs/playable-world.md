# Play Ratata AI

<a name="play"></a>

## Quick start

1. Start the game using the [local launch instructions](../README.md#run-locally) and open it in a browser.
2. Set **Interface language** to **English** for the labels used here. Enter a **Hero name** or use **Generate another name**, choose a **Hero background**, and select **Enter game**. You wake up beside the chapel in Novogorod.
3. Try [gathering](play/activities.md#gather-and-plant), visit a [merchant](play/activities.md#trade-and-complete-quests), or ask Mira about the [Bell of Memory](../knowledge/quests/bell.md).

To return to your hero, enter the same name in the same browser before permanent death or a server restart. After you disconnect, the hero stays in the world as a vulnerable Echo and can continue a running scenario. Restarting the server resets the world and its characters.

## Controls

- [Keyboard and mouse](play/keyboard-and-mouse.md) · <a name="speech-bubbles-and-dialogue-keys"></a>[Dialogue controls](play/keyboard-and-mouse.md#dialogue-controls)
- [Touch controls](play/touch-controls.md)

Gamepad and joystick input are currently unsupported.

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
