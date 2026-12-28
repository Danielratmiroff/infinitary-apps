import { FIRST_CREWMATE_BODY } from "@shared/firstCrewmateNote";
import { WELCOME_BODY } from "@shared/welcome";
import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";
import { withBirdStills } from "./birdStills";

type Element = ReturnType<typeof DomUtils.getElementsByTagName>[number];

const stills = (html: string): Element[] =>
  DomUtils.findAll(
    (node) => node.attribs["data-inf-stage-still"] !== undefined,
    parseDocument(html).children,
  );
const find = (name: string, value: string, html: string): Element => {
  const [found] = stills(html).filter((node) => node.attribs[name] === value);
  if (!found) throw new Error(`No still marked ${name}="${value}"`);
  return found;
};
const paths = (still: Element) =>
  DomUtils.getElementsByTagName("path", still).map((node) => node.attribs.d ?? "");

/** The tip of the bird's raised rim, where its outline starts. */
const BIRD = /^M283 122C/;
/** The old wireframes are straight strokes only. */
const curved = (d: string) => BIRD.test(d);

// The approved interface design draws the desktop card stills as Glasswing and rewrites no saved body.
describe("the desktop's bird stills", () => {
  it("draws the welcome's first mate and crewmate as birds, with their chapter marks", () => {
    const drawn = withBirdStills(WELCOME_BODY, WELCOME_BODY);
    const before = stills(WELCOME_BODY);
    const after = stills(drawn);
    expect(before.flatMap(paths).some(curved)).toBe(false);
    expect(paths(find("data-part", "firstmate", drawn)).some(curved)).toBe(true);
    expect(paths(find("data-look", "crew", drawn)).some(curved)).toBe(true);
    // The welcome's script finds each still by these marks and shows or lights it per chapter.
    const marks = (nodes: Element[]) =>
      nodes.map(({ attribs: { d: _, ...marks } }) => JSON.stringify(marks));
    expect(marks(after)).toEqual(marks(before));
  });

  it("leaves the crewmate's body to the stroke the welcome's script lights it by", () => {
    const crew = find("data-look", "crew", withBirdStills(WELCOME_BODY, WELCOME_BODY));
    const own = DomUtils.findAll(
      (node) => /(^|;)\s*stroke:/.test(node.attribs.style ?? ""),
      [...crew.children],
    );
    expect(own).toEqual([]);
  });

  it("draws the first crewmate note's still as a bird in its own box", () => {
    const [before] = stills(FIRST_CREWMATE_BODY);
    const [after] = stills(withBirdStills(FIRST_CREWMATE_BODY, FIRST_CREWMATE_BODY));
    expect(paths(before as Element).some(curved)).toBe(false);
    expect(paths(after as Element).some(curved)).toBe(true);
    expect(after?.attribs).toEqual(before?.attribs);
  });

  it("changes nothing outside the stills, and nothing on a card without the app's stage", () => {
    const outside = (html: string) => {
      const document = parseDocument(html);
      for (const node of DomUtils.findAll(
        (n) => n.attribs["data-inf-stage-still"] !== undefined,
        document.children,
      ))
        DomUtils.removeElement(node);
      return DomUtils.getOuterHTML(document);
    };
    for (const body of [WELCOME_BODY, FIRST_CREWMATE_BODY])
      expect(outside(withBirdStills(body, body))).toBe(outside(body));
    const authors = '<svg data-inf-stage-still viewBox="0 0 9 9"><path d="M0 0L9 9"/></svg>';
    expect(withBirdStills(authors, authors)).toBe(authors);
  });
});
