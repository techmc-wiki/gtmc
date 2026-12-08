# Directing a Ponder scene

A Ponder scene is a **teaching animation**, not a showcase. The viewer should be able to explain
the mechanic back to you after one watch. Everything below serves that.

## 1. One idea, one causal chain

Write the lesson as a causal chain:

```
initial state  →  action  →  visible consequence  →  why it matters
```

If a beat does not advance that chain, cut it. Examples:

- "A lever powers dust, which lights a lamp." (input → transmission → output)
- "Breaking this block updates the observer, which fires the piston." (cause → event → effect)
- "The hopper pulls items from the chest into the furnace." (flow → destination)

A common failure is showing a whole machine, then highlighting parts without showing the flow
between them. The viewer sees labels, not a mechanism. Animate the **transfer**: the item
moving, the signal traveling, the shaft turning, the block changing.

Scenes longer than ~10 seconds (200 ticks) usually contain two ideas. Split them into two
storyboards; the host can present them in sequence.

## 2. Staging: control the eye

The viewer looks at motion first, contrast second, text last. Stage in that order.

- **Establish the whole subject once.** Plate, then the build. Do not start with a detail the
  viewer cannot locate.
- **Reveal in causal order.** Input side first, then the transmission, then the output, if that
  is the order of the explanation. If the lesson is "these two parts interact", reveal both
  together and focus the interaction point.
- **One focus at a time.** An outline, a text, or a moving section. Two simultaneous outlines
  compete; one wins arbitrarily.
- **Keep the path short.** Place text near the subject (`placeNearTarget`) and point the
  connector at the part being discussed. Avoid text in the opposite corner from the action.
- **Do not cover the change.** If a block is about to update, move the text away from it or
  time the text after the change.
- **Leave the final state visible.** The last frame is the answer. Do not fade out the subject.

A useful test: pause at each keyframe, blur your eyes, and ask what the brightest/most moving
thing is. If it is not the thing the text is about, restage.

## 3. Timing: 20 ticks per second

| Beat | Ticks | Feel |
|---|---|---|
| flick / particle | 2–4 | instant emphasis |
| quick change | 5–10 | snappy |
| entrance / fade | 10–15 | deliberate |
| readable action | 15–25 | one beat |
| text read | 40–60 | comfortable |
| consequence hold | 30–50 | lets it land |
| camera turn | 30–60 | slow, informational |
| scene | 80–200 | one idea |

Rules of thumb:

- After an action, hold at least **15–20 ticks** before the next text or move. The viewer needs
  to see the result before being told about it.
- A text window needs its full duration visible. `showText(60)` + `idle(60)` is the default;
  don't schedule another text inside that window.
- Fades are 15 ticks by default. Overlapping a fade with the next idle is fine; overlapping two
  texts is not.
- Camera rotation is the slowest move. Rotate once, for a reason, and hold after.
- If the scene feels rushed, add holds, not more actions. If it feels slow, remove a beat, not
  ticks from the holds.

### Easing you actually have

- Section fade: quadratic in/out over the instructed duration.
- Section move/rotate: linear interpolation over the instructed ticks.
- Camera Y: exponential chase; it settles rather than snapping.
- AABB chase outline: 50% per tick.

There is no arbitrary cubic-bezier control. Get smoothness from duration and spacing, not from
easing curves. Related objects can start 2–4 ticks apart; that reads as a stagger without
custom easing.

## 4. Motion vocabulary

Use the runtime's moves; do not fake motion with many one-block changes.

- **Fade in place** (`showSection`): default reveal. Direction sells where the blocks come from.
- **Fade into a group** (`showSectionAndMerge`, `glueBlockOnto`): assembly. Use when a new part
  attaches to something already on screen.
- **Independent section** (`showIndependentSection`): a part that will move, rotate or hide.
- **Move** (`moveSection`): a part sliding into position. 8–15 ticks is enough; 0 snaps.
- **Rotate** (`rotateSection`): a part turning around a configured pivot. Set the pivot at the
  joint, not the center of the bounding box, or it will swing wrong.
- **Hide** (`hideIndependentSection`, `hideSection`): removal. Fade out, don't just disappear.
- **Break** (`destroyBlock`, `incrementBlockBreakingProgress`): destruction with crumbs; the
  staged version is for "watch this take damage".
- **Item drop** (`createItemEntity`): a physical consequence. Give it a small sideways motion
  and let gravity do the rest.
- **Camera turn** (`rotateCameraY`): reveal the other end of the chain.

Combine at most two moves in one beat. "The section moves while the camera rotates while the
particles fire" is noise.

## 5. Text is a caption, not a script

- **2–6 words.** One clause. "Power enters here", "The lamp lights up", "Observer fires".
- Write the **claim**, not the label. "Input shaft" is a label; "Power enters here" is a lesson.
- One text at a time. If two labels are needed, show them in sequence with a hold between.
- Use color semantically and consistently across the whole scene set.
- Localize every string the host displays. Missing a language is a bug, not a fallback.
- The transcript fallback is built from text windows in time order. If the text alone does not
  tell the story, add a beat, not more adjectives.
- Numbers must be real and verifiable. Never invent a tick count, rate or ratio on screen.

Text placement:

- `pointAt` + `placeNearTarget` for anything near an edge.
- `independent(y)` only to resolve a collision; it pulls the text to the top band.
- Avoid placing text over the block that is about to change.
- Outline + text should share a color (`colored` does this).

## 6. Color and emphasis

Palette semantics:

| Palette | Meaning | Use |
|---|---|---|
| `white` | neutral | default labels |
| `red` | input / danger / redstone | power source, error, destruction |
| `green` | success / output | lit lamp, completed action |
| `blue` | information | geometry, structure, neutral focus |
| `input` | input port | cyan |
| `output` | output port | amber |
| `slow` / `medium` / `fast` | speed | only for speed comparisons |

Do not use color as decoration. A viewer learns the mapping in the first scene and expects it in
the next. If everything is green, nothing is.

Emphasis hierarchy: moving section > outline > text > particle. Spend the strongest emphasis on
the thing the lesson is about. Do not outline the whole build "for context"; the plate and the
structure already provide context.

## 7. Rhythm and holds

A scene has a pulse: establish (slow) → focus (still) → action (fast) → consequence (still) →
settle (slow). The still beats are what make the fast beat readable.

- Do not put an action on every beat. Let the viewer breathe.
- Do not start the next text on the same tick the previous one disappears.
- End on a stable frame with the final state visible.
- Keyframes belong on the beats a viewer would want to rewatch: the focus, the action, the
  consequence. Do not keyframe every idle.

## 8. Slop checklist

Before showing the scene, check for:

- [ ] Every section fades in at once at the start.
- [ ] Camera rotates without revealing anything new.
- [ ] More than one outline or text at a time.
- [ ] Text repeats what is visible ("This is a lever").
- [ ] Particles on every block change.
- [ ] The scene ends before the last text can be read.
- [ ] The final frame is mid-fade or empty.
- [ ] A section moves without a configured pivot and swings from its corner.
- [ ] A block change happens during a text, hidden behind it.
- [ ] The same entrance timing for every object, with no causal order.
- [ ] Generic copy that would fit any block ("Introducing", "Next-level", "Seamless").
- [ ] Invented numbers or rates.
- [ ] More than one idea in one scene.

If any box is checked, change the staging, not the colors.

## 9. Review checklist

For each keyframe:

1. Is the subject of the text the most salient thing on screen?
2. Is the text readable at the host's default stage size, in both themes?
3. Does the connector point at the right block, and not through another block?
4. Is the consequence visible without the caption?
5. Is there enough hold to read the frame before the next beat?

For the whole scene:

1. Can you state the lesson in one sentence after one watch?
2. Does seeking to the middle reconstruct the same state?
3. Does the transcript alone tell a coherent story?
4. Does the final state persist?
5. Is anything on screen that does not serve the lesson?

## 10. Two beat sheets

### Short reveal (4 s / 80 ticks)

| Ticks | Action |
|---|---|
| 0 | title, base plate |
| 10 | build fades down |
| 20 | hold |
| 20–80 | outline input + text "Power enters here", keyframe |
| 60 | hold |
| 80 | mark finished |

### Mechanism (8 s / 160 ticks)

| Ticks | Action |
|---|---|
| 0–15 | title, plate, build fades in |
| 15–35 | hold; input side is visible |
| 35–85 | outline input + text + control hint, keyframe |
| 85–105 | action: lever flips, wire tints, dust |
| 105–145 | outline output + text "The lamp lights up", keyframe |
| 145–160 | camera turns to the output, hold, finish |

Notice that the camera turn comes **after** the consequence, to confirm it from another angle,
not before the viewer knows what to look for.
