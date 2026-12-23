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

# Start the game
bun run start
```

The frontend listens on port `4173` and the backend on port `3000`. Both bind to `0.0.0.0` by default for local network access. Press Ctrl+C to stop the game.

- On the host: [http://127.0.0.1:4173](http://127.0.0.1:4173/)
- On another device: `http://<computer-ip>:4173`
- Controls and gameplay: [Playable world guide](docs/playable-world.md)
- [Diagnosing multiplayer lag](docs/network-diagnostics.md) explains how to compare players in the server's automatic `apps/backend/logs/network.jsonl` log.

## Advanced settings

Open **Advanced settings** on the sign-in screen or visit the local admin app. **World overview** controls the empty-world policy, and **AI settings** manages providers, models and reasoning effort. Use **Characters** to read each NPC's knowledge and memory, and **Relationship matrix** to compare how two characters see each other. Start recording before the conversation you want to inspect. [Local admin app](http://127.0.0.1:4174/) · [NPC AI setup guide](docs/npc-ai.md#inspecting-npc-decisions)

The game and admin app start in English. Each app remembers its own **Interface language** setting.

The admin app runs alongside the game. The Host Admin API stays on port `3001`. The settings and diagnostics API uses port `3002`, whose root redirects to the admin app.

## Launch options

Combine flags as needed, for example `bun run start --debug --local-only`. Choose either `--host` or `--local-only` when setting the bind address.

| Command                                                  | Effect                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `bun run start`                                          | Start the regular game with Wi-Fi access.                                       |
| `bun run start --local-only`                             | Allow connections only from this computer, including to Advanced settings.      |
| `bun run start --host 192.168.1.10`                      | Bind the frontend and backend to the specified address.                         |
| `bun run start --backend-port 3100 --frontend-port 4200` | Set the backend and frontend ports.                                             |
| `bun run start --debug`                                  | Start the proving ground with scripted NPCs and a choice of playable creatures. |
| `bun run start --help`                                   | List the available flags.                                                       |
| `bun run start --admin-port 4201`                        | Change the admin UI port, sign-in link and allowed API origin together.         |
| `bun run dev:admin`                                      | Run the standalone admin UI against a separately started backend.               |
| `bun run dev:backend`                                    | Run the backend alone and restart it on source changes.                         |
| `bun run dev:frontend`                                   | Run the frontend alone with hot reload.                                         |
| `GAME_WORLD_SEED=123 bun run start`                      | Generate the regular world with seed `123`.                                     |
| `GAME_AI_PROVIDER=codex bun run start`                   | Use one NPC AI provider. Set `GAME_AI_PROVIDER=claude` to use Claude Code.      |

When running the dev commands in separate terminals with a custom backend port, pass the same `--backend-port` to both.

## Local checks

Run `bun run check` from the repository root for formatting, specifications, translations, types, lint, tests and builds. Browser tests run separately.

Git checks out text files with LF on Windows and macOS. Existing working copies may still contain CRLF. The formatting check accepts either consistent line ending in each file. Editors and `bun run format:fix` use LF. You can keep your global Git settings.

## Gameplay specifications

The [OpenSpec guide](AGENTS.md#openspec-and-game-rules) links to the rules and
their test scenarios. Run `bun run openspec list --specs` to see current coverage
or `bun run check:specs` to validate specs and proposed changes.

## License

This project is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).
See [NOTICE](NOTICE) for the copyright notice. For commercial licensing, contact
[Andrei Soroka](https://github.com/AndreiSoroka).

Third-party assets and dependencies are governed by their respective licenses.
See the [asset credits](docs/asset-credits.md) for included assets.
