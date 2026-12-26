# NPC reasoning through Codex CLI or Claude Code

Mira, the necromancer Savva, Kaplya, Leia and Bran can choose ordinary character
intentions through Codex CLI or Claude Code. Merchant Savva, Zlata, Mila, Nestor,
Aren, Tikhon, Ignat, Sister Vera and Elisey use the model for addressed dialogue
and recommendations about their own services. The backend owns the event queue,
controller lease, action results and session memory. Model calls run outside the
simulation tick.
Every resulting action still uses `GameCharacter` and the shared authoritative
movement, collision, conversation and life-cycle rules.

Mira, Kaplya and Vera receive a server-owned role and one authored backstory when
the world is created. Their own selected identity is supplied directly on every
model turn, separately from speech style and searchable world articles. See
[NPC identities and backstories](npc-identities.md) for selection seeds, privacy,
identity after death and the optional real-model dialogue check.

## Run locally

Install and authenticate one CLI under the user account that runs the backend.

- **Codex CLI** uses `codex` on `PATH`. Sign in with `codex login`. [Codex CLI setup](https://learn.chatgpt.com/docs/codex/cli).
- **Claude Code** uses `claude` on `PATH`. Sign in with `claude auth login`. [Claude Code setup](https://code.claude.com/docs/en/quickstart).

Start the game from the repository root.

```sh
bun run start
```

The backend verifies actual structured model replies before starting the world.
It checks Codex and Claude together. Without a saved choice it uses Codex when
Codex passes and Claude otherwise. Set `GAME_AI_PROVIDER=codex` or
`GAME_AI_PROVIDER=claude` to check only one CLI.

### Choosing providers, models and reasoning

The separate Vue admin app serves **Advanced settings** at <http://127.0.0.1:4174/>.
The entrance screen links directly to the page when the game is opened on
localhost. The **AI settings** section lists both CLIs with their check status. Each one
can be switched on, given a model and a reasoning effort. **Use NPC configuration**
keeps each NPC's authored effort, such as the necromancer's fast `low`.
With several providers on, NPCs are split between them in roster order, so one
character always talks through the same model. A change applies to the next NPC
turns before or after the world starts, triggers a new check of the changed CLI,
and is saved to `.cache/ratata-npc-ai/selection.json`
(`GAME_AI_SELECTION_FILE` overrides the path). A provider whose check fails gets
no NPCs while another enabled provider works.

The admin app and API bind to `127.0.0.1` by default. Start everything with
`bun run start`. For separate development use `bun run dev:admin` and
`bun run dev:backend`. Keep `GAME_ADMIN_UI_PORT` (default `4174`) and
`GAME_AI_SETTINGS_PORT` (default `3002`) consistent across commands.
`--admin-port` overrides the UI port. The API root redirects to the UI.
The game and Host Admin API keep their own ports.

To share provider settings on a trusted network, explicitly set
`GAME_AI_SETTINGS_HOST=0.0.0.0` and visit the host's LAN address on the UI
port. Anyone who can reach this address can change provider settings.
`--local-only` disables sharing. World controls and inspection require a
direct loopback connection and local Host. The diagnostics API also requires
the exact admin Origin, including the configured port.

During startup the
entrance screen shows the check in progress or **AI is unavailable. Retrying.** The backend
retries a failed check after 30 seconds and allows players to join when the checks
succeed.

The CLI signs in through its own authentication flow on the backend machine.
For hosted use of Claude Code, Anthropic requires players to authenticate with
their own eligible credentials. [Anthropic's terms for running Claude Code in a product](https://code.claude.com/docs/en/legal-and-compliance#can-customers-offer-claude-code-in-their-products).

### Inspecting NPC decisions

1. Open **Characters** and find a resident or mob by name or server ID. The URL
   identifies the NPC and tab. Pausing automatic refresh only affects the display.
   [Characters](http://127.0.0.1:4174/#/characters)
2. Use **Knowledge** to read the permitted catalog. **Preview AI search**
   runs the game's passage and memory ranking in a disposable index. It
   shows lexical and available local semantic scores without calling a
   dialogue provider, changing memory or spending a turn. The catalog
   includes material that may never have been sent to a model.
3. Choose **Start recording** before speaking to a character in the ordinary
   world. **Decision history** shows the captured input, retries, structured
   replies and server outcomes. **Prompt** separates the current instructions
   from each recorded call. The scripted proving ground (`--debug`) has
   no model calls.
4. In **Relationship matrix**, rows are observers and columns are subjects.
   Choose a cell to read both directions, known incidents and links to the NPCs'
   conversations. [Relationship matrix](http://127.0.0.1:4174/#/relationships)

Recording starts off. The world retains up to 50 turns per NPC within a
shared 32 MiB in-memory limit, evicting the oldest entries first. Stopping
prevents new turns from being recorded. Already recorded turns can still
receive the server outcome of an action in progress. Clearing the log leaves
game memory intact. Restarting the world discards all recordings. Recorded input and memory can contain
private in-game conversations. Keep copied JSON private.

### Talking to NPCs

The model writes substantive answers in Nearby, Whisper and the conversation
panel. Selecting quests, reporting a skeleton or selling herbs requires a
validated model decision. A matching phrase alone cannot start any of these
actions. An NPC may independently call for help, warn listeners or report a
world event. Danila, Gordey, Agafya, Rada, Prokhor and Darya only hum when
addressed directly. They make no dialogue calls. The offline proving ground
has no model-driven quest conversations.

Mira sees a short city summary with the food available to residents, hunger,
starvation deaths within 20 game minutes, recent guard sightings, worker
requests and the current Bell state. Her low-stock call covers one to three
fresh, unreserved portions. Empty stock has a separate call. Each listener
can hear each level once until stock rises above three. Personal impressions
come from the relationship matrix in the NPC-to-speaker direction.

Run `bun run npc:city:dialogue --provider=claude --case=mira-summary` for a
single turn with a hungry resident and a recent death. Use `--case=mira-details`
for a `city_status` lookup or `--case=mira-personal` for two listeners with
different histories, each receiving a private answer via `personal_quests`.
Use `--provider=codex` to repeat each check with OpenAI. These checks use the
real provider in an isolated generated world and consume model quota.

Speak within 80 world units and line of sight. Selection addresses one character, and
a name without selection addresses everyone nearby with that name. Use the fuller
names **Merchant Savva** and **Necromancer Savva** to distinguish them. Unaddressed
speech reaches nearby listeners. A speaking NPC can take a model lease for the
turn and decide whether to reply in **Nearby**. Active AI NPCs can also react to a
confirmed combat hit they witnessed nearby, at most once a minute. These reactions
use the background model budget and yield to conversation. An NPC explicitly
agrees before accepting or replacing an errand. Use chat or the interaction menu
to ask Kaplya, Leia or Bran to follow.
Q toggles selection between yourself and no target.
If a conversation ends before the answer, the NPC and nearby characters who
can see both participants observe the departure. Their social snapshots show
the participants and time. The same facts reach an AI character on its next
scheduled request. The observation describes the contact and leaves speech
with its original audience.

Use **Whisper** within 48 units for a private conversation. **Trade with** opens a
voluntary two-sided offer and the same private chat. Real unequipped items, stack
quantities and integer gold remain in bags until both participants confirm one
revision. Gifts are allowed. Enter in chat sends text; it never confirms a deal.
Changed offers/resources clear confirmations; death, disconnect or lost reach
cancels without transferring anything. Other players cannot read the offers or
private conversation. Conversations do not steal the receiver's keyboard focus.

The subprocess runs in a disposable directory with model tools and session
persistence disabled. It receives a compact earned observation through stdin and
returns a structured decision.

## External agent MCP

The optional stdio bridge lets an external MCP client observe and control eligible NPCs through ordinary server-validated actions. An active exclusive controller lease takes precedence.

1. Set the same `GAME_AGENT_TOKEN` of at least 24 characters in the backend and MCP process environments. Start the backend with the [local launch instructions](../README.md#run-locally). The backend enables its agent routes only with a valid token.
2. Configure the MCP client to launch the adapter from the repository root. Set `GAME_AGENT_URL` to the backend's loopback address if you use a custom port.

    ```sh
    GAME_AGENT_URL=http://127.0.0.1:3000 bun scripts/agent-mcp.mjs
    ```

3. Use `ratata_observe` with an optional `locationId` for a location view or `actorId` for an NPC's own view. Submit `actorId` and `decision` to `ratata_act`.

See the [adapter](../scripts/agent-mcp.mjs) for tool schemas and the [character control specification](../openspec/specs/character-control/spec.md) for lease and release rules. To control a player through the browser, use the [playtesting interface](agent-playtesting.md).

## World mode and Admin access

On the machine running the backend, follow **Advanced settings** from the
entrance screen and open **World settings** under **World overview**. Select whether new autonomous calls
wait for a connected player, the whole world continues while empty, or the whole
world pauses while empty. The default waits for players before starting
autonomous model calls. A full pause preserves remaining gameplay durations for
the next successful join. The setting lasts until the server process restarts.

The browser editor uses direct loopback access on the settings port. Local
processes can read and change the mode there without a terminal code. Keep the
settings listener out of proxies and tunnels.

Existing API clients can use the dedicated loopback Admin listener,
`http://127.0.0.1:3001` by default. It issues sessions at `POST /admin/session`
for `http://127.0.0.1:5173` and `http://localhost:5173`. Set
`GAME_LOCAL_ADMIN_ORIGIN` to allow a different local client origin and
`GAME_LOCAL_ADMIN_PORT` to change the listener port.

For remote API access, configure `GAME_ADMIN_ORIGIN` with the exact HTTPS client
origin and get a session through `POST /admin/code`. Both kinds of session use a
bearer token with `GET` and `PUT /admin/world-mode`. Serve the backend using
`GAME_SERVER_TLS_CERT` and `GAME_SERVER_TLS_KEY`,
or terminate TLS at a trusted proxy. In the latter case, bind `GAME_SERVER_HOST`
to a private backend interface and set `GAME_ADMIN_TLS_PROXY_IP` to the proxy's
actual private peer address. Configure the proxy to overwrite
`X-Forwarded-Proto` with its connection scheme. Keep the dedicated loopback
Admin port off the proxy.
The code rate limit uses the socket peer, so a proxy shares a peer limit.

The server prints a four-character code on interactive startup. Type `admin-code`
in that terminal to generate another. On Windows, start the backend in an
interactive terminal if you need a code. The background command uses a private
Unix socket and is unavailable on Windows. On Linux and macOS, run
`bun run admin:code` with the control socket path printed at startup, using the
backend's OS account. For the built backend, use `bun dist/backend/adminCode.js`
with the same path. The code lasts two minutes, works once and expires after
five failed entries. The Admin session lasts 30 minutes.

## Configuration

Edit [`apps/backend/config/npc-ai.json`](../apps/backend/config/npc-ai.json).
Settings apply after a backend restart. For a built backend, rebuild after changing
the bundled default configuration. To select an external configuration file,
set its path when starting the backend.

```sh
GAME_AI_PROVIDER=codex GAME_AI_CONFIG=/absolute/path/npc-ai.local.json bun run dev:backend
```

`GAME_AI_CONFIG` overrides model settings and limits for the authored roster.
Relative paths resolve against the backend process's current working directory
(`apps/backend` when started through `bun run dev:backend`). During automatic
selection each provider uses its own defaults and the overrides from the file.
Set `GAME_AI_PROVIDER` if the overrides target a specific CLI or model.

| Setting                       | Default                                 | Meaning                                                                |
| ----------------------------- | --------------------------------------- | ---------------------------------------------------------------------- |
| `defaults.cliPath`            | `codex` or `claude`                     | Executable path or name found through `PATH`                           |
| `defaults.model`              | `gpt-6-luna` (Codex), `sonnet` (Claude) | Model used for every invocation                                        |
| `defaults.reasoningEffort`    | `medium`                                | Reasoning effort. Claude Code uses `max` when configured with `ultra`. |
| `defaults.serviceTier`        | `default`                               | Codex speed setting with optional `fast` tier                          |
| `defaults.timeoutMs`          | `60000`                                 | Maximum time for one CLI response                                      |
| `limits.maxCallsPerMinute`    | `20`                                    | Shared rolling-minute call limit                                       |
| `limits.maxCallsPer10Minutes` | `100`                                   | Shared rolling ten-minute call limit                                   |
| `limits.maxCallsPerHour`      | Unset                                   | Optional additional rolling-hour call limit for existing overrides     |
| `limits.maxDecisionsPerTask`  | `12`                                    | Maximum model decisions for one task                                   |
| `limits.reviewIntervalMs`     | `60000`                                 | Mira's regular autonomous review interval                              |
| `limits.retryDelayMs`         | `5000`                                  | Delay before the single retry of a failed call                         |

An optional `npcs` entry has `actorId` and `settings` overriding the
global model settings. This Codex configuration keeps Mira on the default timeout
and gives Kaplya a shorter one.

```json
{
    "defaults": {
        "model": "gpt-6-luna",
        "reasoningEffort": "medium",
        "serviceTier": "default"
    },
    "npcs": [
        {
            "actorId": "npc_magic_slime_1",
            "settings": { "timeoutMs": 45000 }
        }
    ]
}
```

The CLI account needs access to the configured model. Interactive turns have a
60-second total budget, including queue time and any retry. A technical
failure allows a single retry of the failed step after the configured delay
(default five seconds), subject to the original deadline, contact and quota.
A terminal failure has a system status. Deliberate silence ends the turn quietly. A room stop aborts pending CLI processes. Death,
identity replacement and cancellation invalidate late replies.

## Current character behavior

- **Savva** searches the Western Ruins for traces of three dead guards. His refuge
  is chosen by the world seed. A local controller continues walking, fighting or
  withdrawing while a model turn is in flight. The model selects an available
  plan from an observer-scoped summary. Savva keeps a session journal, including
  a favorite skeleton and occasional remarks drawn from accepted decisions.
  An accepted combat reply can include a short line in the same call. The model
  can choose to hunt a visible hostile slime and earn ordinary combat experience.
- Savva has a separate limit of eight model calls per rolling real hour and two per
  fight, with at least 30 seconds of game time between combat calls. Peaceful reviews require
  completed activity and are spaced at least five minutes apart. Player health
  is observed at the usual precision and remains scoped to visible players.
- Savva can order three allied skeletons. Skeletons pursue wild slimes when
  ordered to hunt them. Ash can restore an undead ally, raise a temporary
  skeleton, or transfer the caster's experience to strengthen an ally. Savva's
  lich heart is permanently sealed at his refuge. See [life and death](../openspec/specs/character-lifecycle/spec.md)
  for how his return differs from a caster's heart bound to a chest.
- Savva eats his own food or looks for nearby apples when hungry and safe.
  Astral satiety protects him near living skeletons. He gathers no spare supplies.
- **Mira** reviews authorized city stock, actual worker requests and worker idle
  reasons. She can inspect residents, walk through the city and offer validated
  quests to connected players. Her autonomous routes stay inside the city.
  She remembers idle review results so workers can resume their routines.
- **Kaplya** converses and accepts peaceful errands. For a merchant errand she
  physically enters the shop, interacts, retains observed offers, returns and
  answers. Kaplya can follow between locations after consent. It flees visible
  enemies and tries to walk back to Novogorod when its leader dies.
- **Leia** supports allies with the Wayfarer's Prayer while walking.
- **Bran** keeps his sword if a visible enemy can already hit him. With a bow
  drawn, he can shoot at close range and select another arrow type when his
  current supply runs out. If he lacks energy or arrows, he tries to make room
  to switch to melee. After an interrupted swap he can dash away and stow the
  bow to use his knife. With a full bag, he needs time to swap the bow for
  his sword. He holds his position when ordered to guard.
- During follow and help orders, companions [eat and gather apples](play/activities.md#eat-and-bake)
  through the local controller. They can start a detour within three tiles of their leader,
  walk up to six tiles for one target and spend up to four seconds including the shake.
  They abandon the trip if the leader leaves the map or gets more than ten tiles away.
  Taking damage interrupts gathering and delays the next apple search by five seconds.
  Kaplya finishes an ongoing meal under the usual slime rules.

For model leases and limits on companion orders, see
[character control](../openspec/specs/character-control/spec.md).

## Quest proposals and rewards

See [quest contracts](../openspec/specs/quest-contracts/spec.md) for invitations,
revisions, progress and hand-in, and [quest rewards](../openspec/specs/quest-rewards/spec.md)
for funding, distribution and retries.

The model uses `quest_propose` for delivery, visit or inspection objectives.
Hunts use `deliver` with the actual trophy. The server counts unreserved items
in the current leader’s bag and rechecks them when the player confirms.
Each order consumes its own items. The guild and Bell both accept slime hearts.
For a grain request, use `quest_board_offer` with a current order ID and revision
only if a matching delivery is available. Use `worker_quest_propose` with a request from `city.requests` for a
worker's report. The clerk and guild read the same requests. A direct reply to
a fresh player request can include `replaceOffer: { offerId, revision }` to
replace the issuer's own pending offer. Do not send this field during an
autonomous review. The player sees one current offer and can have several
different active contracts.

For a manual check, ask for work, negotiate the terms in **Whisper**, then choose
**Accept**. Find the accepted contract in **Quests**. Approach its issuer, say
**“Quest complete”** and review the confirmation before pressing **Turn in**. For a
worker request, report the trophy first. After the worker verifies safety and
returns, Mira approaches the eligible leader or solo player in town and settles
the contract automatically. Only a successful payment triggers her announcement. See [testing quest actions](agent-playtesting.md#quest-reward-choices-and-worker-requests).

## Observations and action results

Observations filter distance, line of sight and building interiors. A retained
merchant fact records when it was observed. Mira's city ledger is an explicit
role permission. Private replies recheck the recipient before delivery. A moving
requester is located through earned observations and the last known meeting
position. When a model inspects a worker, the server closes only the inspector's
dialogue and preserves the worker's route. Check the worker's activity and
reported reason for a pause before proposing an intervention.

The coordinator runs one model turn at a time per room. Player requests take
priority over autonomous reviews. For travel it waits for actual arrival or an
explicit blocked, cancelled or failed result before selecting another step.
Conversation memory, tasks and learned facts last only for the current world
session and reset for a replacement identity.

## Feedback and operating cost

The CLI prints `NPC AI CLI` telemetry with character ID, model, elapsed time,
outcome, input JSON bytes, instruction file bytes, CLI response schema bytes, and available
token usage. For Claude, the instruction file includes the schema. Usage is retained
even when a completed model reply fails local validation. Telemetry omits prompt text
and credentials. The admin prompt tab shows the role template. A recorded turn
shows the exact instructions, schema and compact JSON sent to the CLI, including
the blocks selected for that turn.

The coordinator appends local feedback to
`apps/backend/logs/npc-ai.jsonl` (ignored by Git). Each versioned JSONL entry has
`worldSessionId`, `at`, `actorId`, `taskId`, a bounded `request`, `category` and
`source`. Categories distinguish model feedback, completed/rejected/failed actions, provider
errors and task limits. `source: "model"` identifies a model's interpretation;
`source: "server"` identifies a validated rejection or runtime result. Entries can
also include an action summary, reason and action receipt ID. Logging is bounded
and deduplicated so repeated identical feedback does not flood the file.

The model may return up to four diagnostics alongside its next lawful action:

```json
{
    "kind": "uncertain",
    "capability": "merchant_information",
    "detail": "The merchant is not visible yet; this does not prove that the service is missing.",
    "attempted": "Approach the observed shop entrance and inspect again."
}
```

Diagnostic kinds are `missing_capability`, `blocked` and `uncertain`.
`capability` is limited to 100 characters; `detail` and `attempted` to 400 each.
An absent controller intention is different from an absent engine mechanic, and a
refused action can simply reflect personality, ownership, reach or stale state.
Use these records to identify useful improvements to tasks, controller commands
and scripts after checking the server evidence. Feedback does not edit code,
create new tools or override game rules automatically. The model is instructed to
try bounded lawful alternatives and report honest failure if none remains.

Diagnostics stay in the server log. Only the reply's ordinary speech reaches the
conversation, preventing a second technical explanation from being spoken ahead
of the character's answer. Speech still checks reach and visibility. Successful
alternatives receive server-authored action receipts in the log, so a claimed
attempt can be compared with its actual outcome.

## Verification

Deterministic tests use a substitute provider and ordinary validated commands for
the merchant walk, earned information, return and private reply. They also cover
Mira's response to real city changes, leases, stale replies, cancellation,
ownership, privacy and provider failures. Browser checks remain headless.

A live local check with `gpt-6-luna`, reasoning `medium`, verified a private
conversation, Kaplya's physical merchant errand (arrival, interaction and return
receipts), and a voluntary gift of her existing food through a revision-confirmed
exchange. Server snapshots confirmed the transferred instance and exchange receipt.
These observations are separate from deterministic tests; model behavior and
latency vary. The world and its agreements remain process memory only.

## Communication and negotiation

Public conversation does not take over the movement controller: following or an
accepted route continues while the CLI prepares a conversational response. An
explicitly accepted `wait` order persists after the call ends. By default the
companion stays until asked again; explicit “until I return” arms a return rule
only after its owner actually leaves. “Show me the guild” can use a guide intent
against a known building, gate or location key; arrival still requires real navigation.
Regional guides select known adjacent lands, walk to a reachable exit, cross through
ordinary travel, and wait for the requester after each crossing. They use observed
positions rather than hidden player coordinates. An expected crossing preserves the
task; arrival, final obstruction and timeout terminate it once. Ordinary `follow`
uses the shared companion controller rather than repeated model waypoints.

Dead NPCs abort queued/in-flight work and stop using AI. Revival never resumes an
old task or delayed result; a fresh player request or a newly eligible proactive
opportunity may start a new turn.

The room tracks model calls over rolling windows of one and ten minutes of real
time. The default totals are 20 and 100 calls, including follow-ups, repairs and
retries. Background work can use at most two thirds of each total, which gives
13 and 66 calls by default. An explicitly configured hourly limit also applies.

At 30% or less of the ten-minute total remaining, ordinary background work waits
unless a living connected player is within 240 world pixels of its NPC in the same
location. The distance restriction lifts when 40% is available again. Task
deadlines continue while waiting, and direct conversation and accepted player
errands retain priority.

At the minute limit, a fresh message may wait up to ten seconds for a call slot
if at least ten seconds will still remain before the original reply deadline.
Requests blocked by a longer window receive an immediate private status. Nearby
typing and thinking dots show the status of pending player replies.

Trade offers have separate proposal revisions and exact request acknowledgements.
A partner update cannot discard a local draft. Only submitted terms are visible
to the partner, and both sides confirm the global deal revision. Empty inventories
or offers do not justify closing negotiation: an NPC can receive a gift or decline
terms while leaving the window open. Changes still clear both confirmations and
atomic settlement retains the real item identities/condition and wallet rules.

Workers keep reachable separate waiting places around the current clerk and
follow a moving Mira through ordinary navigation. Their inspection and selected
target status use the actual work intent, incident stage, worksite and last action
receipt. AI inspection closes only its own dialogue and cannot hold the worker.

## Character memory and model-chosen knowledge retrieval

Each NPC has its own server-owned `conversationId`. It covers everyone that NPC
actually heard, including its own speech and private whispers. A different NPC
never reads this store. NPC-to-NPC communication creates a new attributed hearing
record only when ordinary location, distance and line-of-sight rules permit it;
recording hearing does not enqueue a model reply to every overheard sentence.

People are keyed by server character identity, not nickname. Summaries are retained
for more than 100 interlocutors without the former 32-person eviction. Logout and
resurrection keep the same identity; replacing a permanently dead identity creates
a new mind for that new character. Other NPCs archive the previous identity’s conversations without assigning them to its namesake; see [memory and initiative](npc-memory.md). All conversation history and quest state remain in server memory and
are lost when the world restarts. There is no database or provider-session resume.

The normal context carries a current-person summary, recent messages, relevant
memories and authoritative contract facts. A model may request deeper recall with
JSON rather than a CLI tool:

```json
{
    "informationRequest": {
        "type": "deep_memory",
        "personId": "known-character-id"
    },
    "decision": null,
    "speech": null,
    "taskAcceptance": "none",
    "companionOrder": null
}
```

Claude and Codex use the same structured `informationRequest`. Choose one
of `deep_memory`, `knowledge_search`, `savva_persuasion`, `{"type":"city_status"}`
or `{"type":"personal_quests","intent":"turn_in"}`. Use `progress` to check a
journal, `turn_in` to submit work and `offer` to ask for a contract. The server
determines the location, role, living speaker and permitted data. A city lookup
returns `cityStatus` with authorized details.

Mira gets priority for the same public message among nearby listeners.
Her lookup is scoped to the current speaker and message, even in a crowd.
Only `observation.contracts.issuerQuests` supplies the speaker’s contracts.
The lookup requires whisper range and makes the reply private even for an
empty journal. Losing contact cancels delivery. Choose `quest_turn_in_request`
for one matching ready contract, ignoring unrelated open offers. For an explicit
delivery with missing items, the same action shows the shortage. Use
`quest_clarify` for several matching contracts. The player confirms any transfer.
Run `bun run npc:city:dialogue --case=mira-hunt` to check model decisions
in a separate synthetic world with two players, Mira, Kaplya and the baker.

There are at most two model decisions per input. A technical failure can add
one physical attempt, for a maximum of three calls charged to the rolling
budget. A retry of the final step reuses its lookup or persuasion result.
A lookup cannot accompany speech, memory changes, task acceptance or a game action. A second lookup is
rejected. `informationResults` supplies the summary and relevant
chronological excerpts with source IDs. An unknown identity returns `not_known`
without checking whether some hidden live character exists. Model tools, files,
MCP, shell and external web access remain disabled.

The same optional second invocation can instead correct an internally inconsistent
reply, such as movement without explicit task acceptance or a lookup mixed with
speech. `replyCorrection` carries
only an internal reason and the attempted command; the model may willingly accept,
replace, decline or remove the action. It cannot search again during correction.
A lookup and a correction cannot both consume a second decision. Invalid drafts are neither
spoken nor remembered, and exhausted correction is terminal rather than queued as
a provider retry. `taskConsent` communicates allowed acceptance values across public
and private channels without revealing another speaker or task.

The CLI usually receives the six newest addressed spoken records for the actual
interlocutor and up to four additional relevant records with distinct IDs. The
current utterance, character summary, active task and verified results stay in
the projection. Server memory retains older conversations for deep lookup. Public speech remains public; its server-only addressee attribution does not open a whisper. A peaceful inspection uses ordinary movement and earns fresh, bounded
`scouting` facts after arrival: visible targets, position, location and observation time.
Building interiors remain hidden until the actor enters. Return/report uses the
requester's last earned position; unseen absence is never proof of global absence.
The observations remain in the NPC's own memory if a report cannot be delivered.
Terminal guide timeouts finish the old task; successful guides allow one closing
reply and cannot restart under the same request. Private request statuses identify
the original request to its author.

For a Nearby broadcast, the model also receives up to three public replies to that same message, in the order it heard them. Each reply names its speaker. A later listener can add a new observation, ask a question or leave the answer to someone else.

Each speaking NPC receives a server-only [speech profile](npc-speech-styles.md)
once per world: one to three compatible traits and a tone. `GAME_NPC_SPEECH_SEED`
makes the choice reproducible. It affects phrasing without granting knowledge,
changing consent or modifying game rules; even the liar tells mechanics and action
outcomes truthfully. The same own profile is supplied on initial, lookup and
correction calls.

Manual checks, excluded from automatic suites:

```sh
bun run npc:style:dialogue
bun run npc:city:dialogue --case=shortage
bun run npc:city:dialogue --case=shortage-starvation
bun run npc:scout:dialogue
bun run npc:offers:dialogue --wait-ms=180000
bun run npc:navigation:dialogue
```

The style and city dialogue checks apply no model decisions. The city shortage cases run in isolated rooms and print Mira’s and Leia’s replies for review. Check that they speak from their own knowledge and that any later reply adds something to the exchange. The scout check starts an isolated world,
joins through the ordinary player protocol, walks to Kaplya and asks him to inspect
the tavern and return. All movement and observations use shared validated rules;
it does not teleport characters or alter the running local world.
The offer check waits for two real workers to publish requests before asking Mira
to replace an offer. Autonomous city reviews are silent fixture responses; only
the player dialogue uses the real model. No incidents are forged and no quest is
accepted. If the natural world does not publish two requests before the deadline,
the command exits with status 2 (`not-ready`), rather than claiming a pass.

A final reply may contain `personMemoryUpdate` with `personId`,
`throughMessageId`, `sourceMessageIds` and up to 2,000 characters of conversational
summary. Only the current person's own recorded messages can support an update;
watermarks must move forward. Such summaries are fallible recollections of speech,
never proof of quest acceptance, movement, property transfer or payout. The server
contract ledger always takes precedence. Raw archives cap at 64 MiB per NPC;
compacted dialogue is labelled as such and retains a per-person source summary.
Whisper transcripts and personal contract details stay within their original
pair. Public dialogue excludes private summaries, including during retrieval.

The canonical [world knowledge corpus](../knowledge/README.md) contains short Russian
Markdown articles, grouped by subject. `knowledge/catalog.json` is the single authoring
source for IDs, file paths, audiences, aliases, parent links and development checks.
Markdown contains only a heading and in-world prose. Their bodies explain the world without keys,
menus, commands or developer instructions. General articles explain possibilities;
professional supplements supply exact quantities. For example, every character can
explain chopping with an equipped axe or sword, while a lumberjack additionally knows
the actual yields and tool costs. A speaker must not invent quantities absent from
its supplied knowledge, observations or attributed memories.

The server derives audiences from the actual character: creature type, archetype,
profession, learned abilities/doctrine, explicit settlement membership and stable
personal identity. Visiting or spawning in town, changing appearance, acquiring a
model lease or becoming a Spark does not by itself grant local or expert knowledge.
The outer `audiences` list is OR; an inner list requires every atom (AND). Unknown
audiences, malformed metadata, duplicate IDs and missing parent/source/check links
fail validation. Personal corpus documents never enter another character's search;
an owner may nevertheless recount them through ordinary speech, which creates an
attributed record in the listener's own memory.

The first model call receives no retrieved articles. Its `knowledgeScope` summarizes
only the character's permitted subjects and expertise, without a list of article IDs,
secret titles or technical metadata. The model can answer a greeting or thanks directly,
or request an application-level search:

```json
{
    "informationRequest": {
        "type": "knowledge_search",
        "query": "Какие услуги оказывает кузнец Игнат?"
    },
    "decision": null,
    "speech": null,
    "taskAcceptance": "none",
    "companionOrder": null
}
```

The query must contain 1–300 nonblank characters; actor IDs, paths, audiences and
caller-selected result limits are not accepted. The scheduler binds the search to
the current server-owned character and mind. It searches only permitted articles
and that character's own memory, rechecks grants after asynchronous embedding work,
then supplies the query and results in `knowledge` for the final model call.
The second call cannot ask for more information. This uses the existing NPC JSON
protocol; it does not enable CLI tools or expose an MCP server to the model.
Punctuation is not a router: an implicit request such as «подскажи где кузнец» can
require a search, while «как дела?» may not. Unknown world rules should be looked up
before being stated. Current observations and already supplied conversation facts
can support a direct answer without a lookup.

Search supplies up to six complete articles within 4,000 text characters. Professional
supplements can include their permitted parent article. Aliases improve search but
are omitted from the model context, along with access rules, source paths, test
links and numerical assertions. The corpus is immutable until backend restart and
is packaged only with the backend, never as public client assets. Production reads
one validated `dist/backend/knowledge.json` artifact on startup; development reads
the source catalog and its listed Markdown once. Queries do not reread article files.

Geography, building entrances, normal workshop catalogues and personal discovered
stars remain projections of authoritative definitions. Current prices, stock,
positions, deity mood and contract state require the character's earned observation.
Sister Vera has a dialogue-only advisor configuration; her ordinary cleric controller
still handles aid and resurrection. Theology is general; individual constellation
details come only from the speaker's currently unlocked stars. Reading or explaining
a passage grants no ability, teaching right, ownership, control or private sky access.

Run `bun run knowledge:check` to validate the corpus and compare its `facts` assertions
with actual game definitions and rule functions. Each article links its implementation
and behavioral checks; these authoring references are not model input. Backend unit
tests and builds perform the offline checks without loading native models or calling
an inference API. Update the article and its checks together when a rule changes.

### Preparing local embeddings

Use Node 24 or newer alongside Bun 1.4.4. Install workspace dependencies normally,
then run once from the repository root:

```sh
bun run knowledge:prepare
```

This downloads the fixed `761b726` revision of
`Xenova/multilingual-e5-small` into ignored `.cache/ratata-models/`. A manifest records
checksums. `GAME_EMBEDDING_MODELS` can select another local model directory, and
`GAME_EMBEDDING_NODE` can select the Node executable. Neither is an inference API
key. The worker checks local hashes and disables all remote model loading during
play. CPU ONNX inference runs in one managed Node subprocess, outside the Bun game
tick, using q8 weights, mean pooling, normalized 384-dimensional vectors and the
model's `query:` / `passage:` prefixes.

Knowledge and owner-memory retrieval combine vector similarity with name/text
matches. Only granted passages are ranked; grants are rechecked
after asynchronous retrieval. The bounded indexing queue defers excess work while
lexical search continues. Missing Node, missing/corrupt model files and worker
failure report a diagnostic and preserve structured and lexical answers. NPC dialogue
instructions are selected by role and turn. Advisor and necromancer dialogue use a
smaller decision schema. Both CLIs pack market rows, known places and navigation
targets into tables with named columns, retaining prices, quantities and exact
route options. They aim
for 24 KiB of input JSON by dropping unrelated targets and extra memories first. If more space is needed they keep the
newest dialogue ahead of older messages and keep retrieved passages whole. Protected
task, route and current transaction data may exceed the target. The CLI rejects
input JSON above 64 KiB.

`bun run build:backend` copies the separate Node worker entry and model settings to
`dist/backend` and compiles the source corpus into `knowledge.json`. Keep installed backend workspace dependencies and the prepared
model directory with the deployment. Model weights are not bundled into JavaScript.
Unit tests inject deterministic embeddings; they never download or load native
models. Run `bun run knowledge:smoke` after editing corpus content for real local
Russian retrieval, vector dimensions, normalization and corpus token-length checks.
It uses the prepared tokenizer to verify every complete article and its aliases
fit the worker's 384-token budget, including the passage prefix and special tokens.
The worker tokenizes explicitly before inference; no pipeline option is relied on
to enforce that limit. Smoke checks report summary metrics without full vectors or
private article bodies. Live model dialogue checks remain manual and separate from
automatic checks. `bun run knowledge:dialogue` exercises the actual model-chosen
lookup path, including a direct thanks reply, an implicit question without `?`,
ordinary and professional tree knowledge, and an observed merchant question. Its
isolated room never applies returned game decisions.

### Persistent article-vector cache

Stable authored articles and reference entries reuse vectors from ignored
`.cache/ratata-knowledge/vectors.json` across backend restarts;
`GAME_EMBEDDING_CACHE` can select a different writable file. Each key hashes the
actual embedding text, including aliases, together with the model profile: model
and revision, prepared-file checksums, tokenization and prefix settings, q8 weights,
pooling, normalization and dimensionality. An access-only metadata change can reuse
the same vector; the server still evaluates the current audiences on every search.

Missing or changed passages are embedded and stored automatically. Writes merge
existing entries under a file lock and replace the snapshot atomically. Invalid
format, mismatched profiles, malformed vectors and unavailable cache storage produce
a diagnostic and leave retrieval usable through recomputation or lexical fallback.
Unit tests use injected providers and temporary cache files, never the real cache.

Player queries, conversation archives and current personal star discoveries are not
stored in this file. A new search query still needs its own embedding. The cache
persists derived computations only; character minds, contracts, possessions and the
world itself remain in process memory.

## Shared initiative and autonomous activities

See [invitation dialogue](npc-quest-invitations.md) for model responses,
greetings, grammatical self-reference and manual dialogue checks.

All configured AI characters use one coordinator, scheduler, command validator and
`GameCharacter` simulation. Personality, movement scope, speech, consent, combat
and knowledge remain separate data; no activity controller branches on a particular
character ID. The same command check supplies model capabilities and validates
execution. Forbidden drafts can use the shared second invocation for a generated
refusal. No scripted refusal or acceptance is spoken on behalf of an AI character;
when correction/model availability is exhausted, only the private UI status changes.
Scripted controllers retain their authored responses.

With `proactive` enabled (the default), a visible connected human may receive a
model-written greeting on the first conversation or after ten minutes without an
addressed exchange. Delivery, not merely observation, advances the pair’s clock.
Greetings are background work, yield to incoming requests, and do not create tasks
on the player’s behalf.

After five continuous free minutes with a connected human on the same map, an AI
controller may choose a short peaceful activity in its current location. A retained
follow/wait/guard promise, scenario, conversation, exchange or action prevents this.
The server presence condition exposes no unseen player data. Episodes last at most
three model decisions or 120 seconds, and reset the five-minute idle interval when
finished. A new player request or disappearance of the last local player interrupts
only this background episode. Rest is a valid choice; ordinary action validation,
call budgets, timeouts and cancellation still apply.
