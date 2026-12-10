# My Game Ratata: Game Concept

## What We Are Building

My Game Ratata is a new top-down fantasy RPG built from scratch. The older
`my-ai-world-dragonat` project is used only as product and technical context:
no gameplay code, assets, maps, or implementation details are copied into this
repository.

The intended result is a playable client/server RPG prototype where players
move through a 2D world from a top-down camera, interact with NPCs and hostile
creatures, fight in real time, and eventually participate in a deeper world
simulation with character memory, reputation, AI-driven behavior, and shared
domain contracts between frontend and backend.

## Product Direction

The game should feel like a living pixel-art fantasy world rather than a static
combat demo. The first milestones should prioritize a small but coherent loop:

- a player can join the world, move, and see their character on a map;
- the backend is authoritative for gameplay-critical state;
- the frontend renders a responsive top-down scene and HUD;
- NPCs and hostile creatures can exist in the same world model as players;
- combat, health, energy, mana, stun, attack zones, respawn, and chat-like
  messaging are treated as domain systems, not one-off UI behaviors;
- shared contracts define network and gameplay state so frontend and backend
  cannot silently drift apart.

## Technical Direction

The Bun and TypeScript server runs one simulation for players, residents and
creatures. Vue presents the interface and Excalibur renders the world. Shared
contracts describe network messages, [creatures](../contracts/src/creatures.ts)
and [world data](../contracts/src/world.ts). Tiled maps supply terrain, collision
and interaction metadata.

See the [repository instructions](../AGENTS.md) for architecture and tooling.
The [gameplay specifications](../AGENTS.md#openspec-and-game-rules) describe
the expected outcomes of actions, including failures and retries.

## Current playable scope and knowledge

The current region is the Lands of Novogorod, with a central city and increasingly
dangerous surrounding locations. It includes movement and travel, combat,
inventory and shared containers, resource work, planting and farming, crafting,
finite markets and workshop orders, personal and guild contracts, companionship,
learning, prayer, rescue and permanent death. The bell story supplies an initial
activity alongside residents' own needs.

The [world knowledge corpus](../knowledge/README.md) supplies the explanations
residents can give in conversation. A resident's profession, beliefs and experience
shape what they can explain. Learning about a skill in conversation does not
teach it. Current observations and personal memories belong to each character.
The server keeps the world in memory for the running session.

See [playing the game](playable-world.md), [character development](character-development.md)
and [NPC reasoning setup](npc-ai.md).

## Storybook Game Gallery

The frontend includes a Storybook gallery for inspecting early game visuals in
isolation. The first gallery layer focuses on character sprite sheets rendered
through Excalibur:

- all current character sheets are visible together;
- each character can be inspected by action, direction, and frame;
- frame selection is exposed as a Storybook slider;
- animations can be played in place through Excalibur;
- left-facing variants are rendered by flipping the right-facing frames, matching
  the source sprite-sheet convention.

Only visual reference assets were copied from the old prototype. The old game
runtime, combat UI, HUD implementation, maps, and gameplay code were not ported.
Those interfaces should be rebuilt here from the new contracts and domain model,
then added to Storybook as separate stories once their own components exist.

## Interface and presentation

Vue owns accessible windows, text, inventory, dialogue, knowledge and party UI.
Canvas owns the map, characters, target highlights and bounded cosmetic effects.
The selected UI target is the target rendered in the world; input ownership and
cleanup prevent focused windows or hidden pages from leaking gameplay controls.

See [hotbar and target focus](playable-world.md#hotbar-target-focus-and-combat-feedback),
[dialogue controls](playable-world.md#speech-bubbles-and-dialogue-keys), and the
[character window and atlas](character-development.md). These controls belong to
the client guide and are not supplied as NPC world knowledge.
