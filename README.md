![Ratata AI Game, with adventurers by a campfire and a ruined bell tower](docs/images/ratata-ai-game.jpg)

# Ratata AI

Ratata AI is a top-down multiplayer fantasy RPG with pixel art that runs in your browser. Play as an adventurer on your own or in co-op over Wi-Fi. Characters can be controlled by players, AI, or scripts. Explore, gather and craft supplies, and use AI chat to talk to NPCs about quests and trades.

## Run locally

### Requirements

- Node.js 24.12 or newer
- Bun 1.4.4
- Codex CLI or Claude Code, signed in on the machine running the backend
- A browser with WebGL 2 support

Install dependencies and start the backend from the repository root.

```sh
bun install --frozen-lockfile
bun run dev:backend
```

Start the frontend in a second terminal from the same directory.

```sh
bun run dev:frontend
```

Open [127.0.0.1:5173](http://127.0.0.1:5173/). See the [playable world guide](docs/playable-world.md) for controls and gameplay.

For Wi-Fi co-op, stop both dev servers and run `bun run dev:lan`. Open [127.0.0.1:4173](http://127.0.0.1:4173/) on the host or `http://<computer-ip>:4173` from another device on the same network.

## Admin and NPC AI settings

On the machine running the backend, open **Advanced settings → Admin** on the sign-in screen to set what happens when the world is empty. To use Admin from port 4173, start with `GAME_LOCAL_ADMIN_ORIGIN=http://127.0.0.1:4173 bun run dev:lan`.

Use **Advanced settings → NPC AI settings** to choose providers, models, and reasoning effort. You can also open [127.0.0.1:3002](http://127.0.0.1:3002/) directly. See the [NPC AI setup guide](docs/npc-ai.md).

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
