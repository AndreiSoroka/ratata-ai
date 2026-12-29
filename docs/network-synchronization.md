# Network synchronization

Protocol **0.29.0** adds action receipts for held touch input.
Update the client and server together and reload open tabs after
restarting the server. The transport remains WebSocket over HTTP or HTTPS with
negotiated per-message compression. HTTP/3 is optional.

## Connection recovery

A visible page sends a numbered `connection_ping` once a second after
`world_init`. Three seconds without a matching `connection_pong` start one
recovery attempt. A socket close triggers it immediately. Visibility changes
reset the measurement. Motion sampling, rendering and map loading are independent.
A stream of snapshots alone cannot prove that outgoing commands reach the server.

The server sends WebSocket Ping frames and expires silent sockets after five
seconds without a fresh matching Pong, even when gameplay time is paused.
The browser handles these control frames while a tab is hidden. Losing a
connection leaves its hero vulnerable.

With a valid `resumeToken`, the current page can include its single-use
`connectionToken` in `join` to replace its own live socket. Only the joining
client receives the new proof through `world_init`. Keep it in page memory
and omit both tokens from diagnostics and traces. Late commands from the old
socket are ignored. A client with the life token alone must wait for the old
connection to end. On `resume_busy`, the client retries the request on the
same socket within the ten-second join deadline.

## State frames

The server publishes at up to 20 Hz, after applying observer permissions and the
camera viewport plus 15% margin. Inventory, quests and other permitted personal
state are independent of the camera. Each connection owns a separate, detached
JSON baseline: live simulation objects are never used as the retained baseline.

`world_init` carries `streamId`, `seq: 0`, the map and a complete `snapshot`.
Later `snapshot` frames carry `streamId`, `seq` and a complete `snapshot`.
`snapshot_delta` carries `streamId`, `baseSeq`, `seq`, `tick`, `serverTime`,
`stepMs` and an optional `patch`. Each connection compares its authorized view
with its last successfully queued frame. A deliberate omission advances neither
the sequence nor the baseline. The server still simulates every tick.

- Unchanged scenes receive a time update after 250 ms of gameplay time (4 Hz at
  the nominal tick rate). The same rule covers supported cooldowns that count
  down to an unchanged deadline. Timer starts, resets and expiry publish immediately.
- If only neighbors walk at steady speed in a straight line, the server can skip
  one tick (10 Hz). Starts, turns, stops, visibility changes, active attacks,
  the owner's movement and queued stop replies retain the next eligible tick.
- Keyframes, recovery and delivery retries take priority. Events, motion probes
  and connection checks keep their separate schedules. For comparison set
  `GAME_SNAPSHOT_CADENCE=0` on the backend to send every tick with deltas.
  Disabling deltas also disables adaptive publication.

The room shares raw actor lists, ground items, resources, farm plots, construction
plots, public object state and non-owner character data within one synchronous
broadcast. Herb identification, oven and door access, combat visibility, private
state, viewport projection and retained JSON stay specific to each viewer.
Offscreen actors remain eligible for authorized footsteps and effects. The
server can skip their detailed character views after checking visibility and
the extent of casts and attacks. Each socket compares the JSON for characters
and for the rest of the scene separately, reusing only unchanged detached data.

A patch uses these optional operations:

- `set`: new or replaced fields, including explicit `null`.
- `unset`: removed properties; absence differs from `null`.
- `patch`: nested object changes.
- `collections`: arrays keyed by unique string or safe-integer IDs, with `added`,
  `changed`, `removed` and optional complete `order`. Numeric `1` and string `"1"`
  are different IDs. Other arrays are replaced as a field.

The codec validates all operations before publishing the result. Unsafe object
keys are opaque replacement values, never patch targets. Decoding copies only
changed branches, retains the order of arrays and leaves earlier snapshots
unchanged. Development and opt-in test clients freeze decoded trees. Existing
UI, scenes and the agent interface still receive a complete `WorldSnapshot`.

The server advances the baseline only when the socket accepts the frame,
including acceptance into Bun's send queue. A dropped frame does not consume a
sequence number or a new stream. Queue pressure is checked before constructing
an observer snapshot. Reliable action events retain their existing transport.

A change of character identity, map, world epoch or resumed simulation clock
starts a new stream with a full frame at sequence zero. Stream IDs are distinct
across connections and resets within a server process. Full frames are also
sent for recovery and every 30–35 seconds, staggered across connections. A full
frame replaces a delta when its encoding is smaller. Required full frames remain
pending until accepted.

## Recovery and rollback

On a sequence/base mismatch, malformed delta or regressing same-stream clock,
the client retains its last valid snapshot, suspends continuation and sends
`{ "type": "snapshot_resync" }`. It coalesces requests and retries after three
seconds until a full frame arrives. The server coalesces requests too, responds
at most once per second on normal publication ticks, and reprojects current
permissions and viewport. This command works while a joined character is dead
or an exchange is open. Disconnect and socket replacement clear retry timers.

Set `GAME_SNAPSHOT_DELTAS=0` before starting the backend to send only full frames
within the current protocol. Compression and viewport filtering remain enabled. The
flag does not restore compatibility with an older client.

## Server movement input timing

Manual direction changes use trusted server receipt time inside each simulation
step. Press, release and reversal commands split that step into ordered movement
segments; a key held for 30 ms contributes 30 ms of movement. Untimed controller
intentions retain their existing whole-step behavior.

Each segment uses the shared collision and movement restrictions. The server
sums actual traveled distance, retains net displacement as `velocity`, and
finalizes resource recovery, wear, noise and other step effects once. A partial
step ending in a manual stop publishes `movement.continuationUntil` at the stop
time, so its nonzero average velocity does not forecast additional movement.

The transient per-character history is consumed once and cleared by route,
control, life, location and forced-movement transitions. Only the room's allocated
step window is integrated, including its 250 ms stall limit. Equal commands and
equal-time changes are coalesced. Overflow beyond 128 changes discards movement
credit for that window and retains the latest input for the next step.

NPCs and players following routes share the same walking budget. When a step
reaches a waypoint, the server spends any remaining time on the next leg. Each
leg checks doors, collision, pursuit boundaries, chains and cart movement. Floor
hazards, stairs and pond encounters observe each traveled segment, including
turns. A blocked leg ends the step without skipping the waypoint. At 90 pixels
per second a clear route covers 90 pixels in 20 steps of 50 ms.

## Resuming a held stick

While the player steers with the stick, each hotbar action carries a fresh
`actionReceiptId` (32 lowercase hex digits). After dispatch the server echoes
the latest ID only in that player's snapshot stream, including when gameplay
rules rejected the action. The ID confirms processing. Check the actual result
in the character state and events.

The client waits for the matching ID even if the entire action happened between
frames. Once manual movement is available, it sends the held direction once,
without starting a new gesture. This avoids interrupting a pending attack with
an older idle snapshot. A newer action supersedes the pending receipt. Releasing
the stick or losing focus discards it.

## Manual stop correction

A zero-axis `move_input` can carry a `stopCorrection` request with a unique
`id`, the `streamId` and `seq` of a received snapshot, and the displayed
`position` in map pixels. The server validates the request against its eight
most recent sent snapshots and the same character, life, location and manual
movement episode. The request has a 300 ms lifetime measured by the server.
Invalid requests still release movement. One stop can apply one correction.
The connection retains its 128 most recent results for retries.

The server resolves movement and combat before applying a correction and then
updates interaction areas and publishes the snapshot. It validates the remaining
forward movement budget, the recently traveled path for a return, and collisions.
Both directions spend the full distance from a reserve capped at 4 map pixels.
A new identity starts with a full reserve. The reserve gains unused allowance
for actual simulation windows of manual movement, using the existing 250 ms step
cap, and follows the character through reconnects, travel and resurrection.
Active combat in the same location can disable correction, including an
unfinished attack, a projectile or a combat area.

The owner snapshot carries the request ID and `accepted`, `clamped` or
`rejected` as `stopCorrection`. The ordinary character position gives the
resolved point. On release the client captures the last drawn map position and
its snapshot reference, holds that position for up to 300 ms, then reaches the
confirmed position in 100 ms. Repeated stationary frames share that deadline.
Pressing a direction again sends the input immediately. Until the stop reply
or the original deadline, the display holds the released point to avoid replaying
the old velocity. If a single tick contains both directions, the client displays
the confirmed endpoint without extending a displacement that disagrees with the
new input. Stream, map and life transitions clear that state. Death and forced
displacements apply immediately.

After joining, a visible browser sends a `motion_ping` every second. The server
answers that connection with `motion_pong` carrying the probe ID and gameplay time
at receipt. The browser estimates when the server will receive an input by
adding that clock offset to the local monotonic send time. RTT filters samples,
and the offset incorporates the measured delay to the server. The estimate
gradually advances the owner's confirmed manual walking display by up to 100 ms
inside the existing presentation and collision limits.

## Cosmetic movement

`WorldSnapshot.stepMs` is the actual server movement step, from 1 to 250 ms;
initial frames use zero. It is optional only for older local fixtures.
`velocity` is the net displacement per step. Presentation divides by `stepMs` to
obtain the owner's average velocity.

The owner continues the last confirmed movement for at most 200 ms
from the sample's server time, then freezes. Ordinary walking changes to idle
after that limit. The bounded server-clock estimate starts fresh on stream
changes. The first confirmed step from rest appears on the next draw. Taking
over a moving route with the keyboard blends from the existing motion. A
movement key pressed during stun cancels the route immediately. Only keys
still held on recovery can resume walking. Later samples compare both
trajectories at the same playback instant, even before
the first valid RTT estimate. A new snapshot just before each draw can no
longer restart the blend from the previous painted position.

All other characters, including residents, companions and monsters, play between
confirmed snapshots, normally two nominal server ticks behind (100 ms).
When a walking update is late, the client starts increasing that delay gradually
by up to one tick (150 ms total), even before the first sparse sample arrives.
The latest confirmed displacement and step duration locate the start of the
last step after idle or a turn. They hold their last
confirmed point when data runs out and resume at up to 1.5 times normal playback
speed. After a gap longer than 500 ms, playback restarts at the new confirmed
position. An ordinary stop with a server correction
can move the target back along the confirmed path, which plays without an
instant position jump. Combat results arrive immediately.

Owner route playback compares consecutive samples at the same playback time
to avoid losing a frame at each update. Collinear waypoints form one straight
segment. Continuation stops at known solid tiles, map edges, the next turn and
an optional `movement.continuationUntil` deadline. Route arrival, dash and lunge
deadlines come from the movement branch actually executed that tick.
Stuns, death, offline state and life/stance transitions suppress continuation.
Completed blink events mark the next existing character sample as an immediate
snap; first appearances and large corrections also snap. Small corrections blend
over 100 ms, with a speed-dependent threshold and no extension of the horizon.

The body, attached visuals, name, health, selection, mouse targeting and camera
share one displayed position, updated before the camera each frame. Server reach,
collision, damage, visibility and footsteps continue using confirmed state.
Page hiding/resume, map transitions, removal, resync and disposal clear or hold
presentation tracks. No tracks are created from audio-only observations.

Walking slimes use the displayed distance traveled to play all six jump poses
over one 16-pixel stride. Turning preserves the jump phase. A stop or teleport
resets it. Combat and death poses take priority. The sprite animation leaves
ground position, hit detection and footstep timing unchanged.

## Verification

Run `bun run check` for formatting, types, lint, unit/script tests and builds.
Headless Chromium network scenarios are manual:

```sh
bun run test:e2e -- e2e/snapshot-deltas.spec.ts e2e/network-motion.spec.ts e2e/viewport-network.spec.ts --project chromium
bun run test:e2e -- e2e/movement-stop-timing.spec.ts e2e/remote-movement-stop.spec.ts e2e/dash-feedback.spec.ts --project chromium
bun run benchmark:snapshots
```

The benchmark compares full, fixed-rate delta and adaptive delta publication for
1/10 observers, 8/50 visible actors, idle, idle with timers, neighbors walking,
owner walking and combat. Add `--quick` for one observer and eight actors.
It counts compressed payloads
and WebSocket headers, includes periodic keyframes, reports CPU distributions and
memory, and verifies Bun's actual compressed wire behavior separately. Default
enablement requires at least 70% reduction for both idle timers and walking.

The [recorded benchmark](network-snapshot-benchmark.md) saved 95.986–96.864% in
idle-timer and walking cases. Encoding adds CPU work; the report includes both
modes and a shared-process memory measurement with its attribution limit.
