On desktop, Glasswing is a dotted bird with a hollow crescent, sparse star-and-thread mesh and trailing wisps (`src/renderer/src/character/glasswing.ts`).
It drifts at rest, settles into a listening tilt in 350 ms with a six-second light cycle, lifts its wing while working, and hops and bows to greet.
```jsx
<Firstmate state="idle" size={300}/>       // null state, center stage
<Firstmate state="working" size={64}/>     // docked when a card has focus
```
This historical mock draws the tesseract.
On desktop it remains the effects rig, not the resting character.
Mock states: idle (near-still 4D drift), listening (two counter-rotating hexagons and an inner square that breathe with voice level 0–1) and working (fast double rotation, shimmer and pulsing nodes; `thinking` is a legacy alias).
All transitions are continuous morphs, never cuts.
Canvas-based; colors track CSS vars live, so theme switches re-paint.
