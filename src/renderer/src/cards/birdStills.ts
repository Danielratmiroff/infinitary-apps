import {
  BIRD_PATH,
  BIRD_SOLID_PATH,
  BIRD_SOLID_PEN,
  birdAt,
  birdMesh,
} from "../character/glasswingMark";

/** The app's own cards alone name the stage part (`APP_ONLY_PARTS`), so no author's drawing is touched. */
const STAGE_PART = 'data-inf-part="stage"';

/** Any still of one element, its opening tag kept: the host's offsets and the chapters' marks ride it. */
const still = (tag: string, mark = "") =>
  new RegExp(`(<${tag}\\b[^>]*${mark}[^>]*\\bdata-inf-stage-still\\b[^>]*>)[\\s\\S]*?</${tag}>`);
const FIRSTMATE = still("g", 'data-part="firstmate"');
const CREWMATE = still("svg");
const LOOKOUT =
  /<path\b([^>]*data-look="crew"[^>]*\bdata-inf-stage-still\b[^>]*?) d="[^"]*"([^>]*)\/>/;

/** The first mate where the welcome's stage draws it, as wide as the live bird there. */
function firstmateStill(): string {
  const { threads, stars } = birdMesh();
  const pen = (width: number, alpha: number, dash = "") =>
    `style="fill:none;stroke:var(--fg-1);stroke-width:${width};stroke-linecap:round;opacity:${alpha}${dash}"`;
  return [
    `<g transform="${birdAt(263, 88, 92)}">`,
    `<path d="${threads}" ${pen(2.4, 0.3)}/>`,
    `<path d="${stars}" ${pen(4.6, 0.8)}/>`,
    `<path d="${BIRD_PATH}" ${pen(2.6, 0.5)}/>`,
    `<path d="${BIRD_PATH}" ${pen(6, 0.95, ";stroke-dasharray:0 9 0 7 0 12")}/>`,
    "</g>",
  ].join("");
}

const solid = `<path d="${BIRD_SOLID_PATH}" style="fill:none;stroke-width:${BIRD_SOLID_PEN};stroke-linejoin:round;opacity:.8"/>`;

/** The note's working crewmate, in the ember its panel shows it in. */
const crewmateStill = () =>
  `<g transform="${birdAt(16, 16, 24)}" style="stroke:var(--hot)"><path d="${BIRD_PATH}" fill-rule="evenodd" style="fill:var(--hot);stroke:none"/>${solid}</g>`;

/**
 * The welcome's crewmate beside the card. The welcome's script lights it by its stroke alone, so its body is one
 * broad stroke cut to the bird's shape. The cut is an attribute, which a picture of the drawing carries along.
 */
const lookoutStill = (before: string, after: string) =>
  `<g${before}${after}><clipPath id="inf-bird-still"><path d="${BIRD_PATH}" clip-rule="evenodd"/></clipPath><g transform="${birdAt(374, 20, 24)}"><path d="M283 233H742" clip-path="url(#inf-bird-still)" style="stroke-width:300"/>${solid}</g></g>`;

/**
 * A card body's markup (`cardBodyMarkup`) with the still drawings of the app's own first-run cards redrawn as the
 * birds the stage part draws live (docs/card-authoring.md, "The app's own stage"). Only the desktop's mounted frame
 * asks: the saved `body` keeps the drawings it was written with, and the phones draw those. The markup already
 * carries every offset read from the body, so a drawing of another length moves none.
 */
export function withBirdStills(body: string, html: string): string {
  if (!body.includes(STAGE_PART)) return html;
  return html
    .replace(FIRSTMATE, (_, open: string) => `${open}${firstmateStill()}</g>`)
    .replace(CREWMATE, (_, open: string) => `${open}${crewmateStill()}</svg>`)
    .replace(LOOKOUT, (_, before: string, after: string) => lookoutStill(before, after));
}
