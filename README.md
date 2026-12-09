![Ratata AI Game, with adventurers by a campfire and a ruined bell tower](docs/images/ratata-ai-game.jpg)

# Ratata AI

Ratata AI is a top-down multiplayer fantasy RPG with pixel art that runs in your browser. Play as an adventurer on your own or in co-op over Wi-Fi. Characters can be controlled by players, AI, or scripts. Explore, gather and craft supplies, and use AI chat to talk to NPCs about quests and trades.

## Run locally

### Requirements

- `Node.js` 24.12 or newer
- `Bun` 1.4.4
- `Codex CLI` or `Claude Code`, signed in on the machine running the backend
- A browser with `WebGL 2` support

Run the commands from the repository root.

```sh
# Install dependencies
bun install --frozen-lockfile

# Start the backend
bun run dev:backend

# Start the frontend in a second terminal
bun run dev:frontend
```

For Wi-Fi co-op, stop both dev servers and run `bun run dev:lan`.

- Local game: [http://127.0.0.1:5173](http://127.0.0.1:5173/)
- Wi-Fi game on the host: [http://127.0.0.1:4173](http://127.0.0.1:4173/)
- Wi-Fi game from another device: `http://<computer-ip>:4173`
- Controls and gameplay: [Playable world guide](docs/playable-world.md)

## Advanced settings

On the machine running the backend, open **Advanced settings** on the sign-in screen or go directly to [http://127.0.0.1:3002](http://127.0.0.1:3002/). Use **Настройки мира** to set what happens when the world is empty and **ИИ для NPC** to choose providers, models, and reasoning effort. See the [NPC AI setup guide](docs/npc-ai.md).

## Launch options

Set these variables before the backend command, for example `GAME_WORLD_SEED=123 bun run dev:backend`.

| Variable                                              | Effect                              |
| ----------------------------------------------------- | ----------------------------------- |
| `GAME_WORLD_SEED=123`                                 | Generate the world with seed `123`. |
| `GAME_AI_PROVIDER=codex` or `GAME_AI_PROVIDER=claude` | Limit the game to one AI provider.  |

## License

This project is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).
See [NOTICE](NOTICE) for the copyright notice. For commercial licensing, contact
[Andrei Soroka](https://github.com/AndreiSoroka).

Third-party assets and dependencies are governed by their respective licenses.
See the [asset credits](docs/asset-credits.md) for included assets.
