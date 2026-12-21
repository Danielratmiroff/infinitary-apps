The first mate character — in the app, the Glasswing bird (dotted outline, hollow crescent, sparse star-and-thread mesh, scattered wisps) in idle, listening, working and greet, dissolving into a continuously-animating 4D tesseract of lines and dots for every other effect; this mock still draws only the tesseract, which is the effects rig the app keeps.
Its motion reflects state.
```jsx
<Firstmate state="idle" size={300}/>       // null state, center stage
<Firstmate state="working" size={64}/>     // docked when a card has focus
```
Historical mock: the app now draws the Glasswing bird as the body in idle, listening, working and greet (`src/renderer/src/character/glasswing.ts`); the tesseract, hexagons and eyes below are the mock's, and survive in the app only as the effects rig behind the other effects.
States: idle (near-still 4D drift), listening (TARS-style shapeshift: the tesseract flattens into two counter-rotating concentric hexagons + an inner square that breathe with the voice — pass level 0–1; this mock predates the app, whose listening rings stand still in the app icon's pose while their light breathes slowly), working (fast double rotation + shimmer + pulsing nodes; "thinking" is a legacy alias).
All transitions are continuous morphs, never cuts.
Canvas-based; colors track CSS vars live, so theme switches re-paint.
