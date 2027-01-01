/**
 * The captain's words for the third delivery choice: "we have one feat branch
 * locally and these sub tasks can merge changes into it ... remote only gets
 * one feat branch merge request". These are the plan shapes the whole-chain
 * test does not reach.
 */
import type { PlanPart } from "@shared/planParts";
import { describe, expect, it } from "vitest";
import { storyShape, withStories } from "./storyParts";

const part = (id: string, needs: string[] = [], extra: Partial<PlanPart> = {}): PlanPart => ({
  id,
  title: id,
  goal: `${id}.`,
  kind: "implement",
  needs: needs.map((on) => ({ on, moment: "approved" })),
  ...extra,
});

const plan = (
  parts: PlanPart[],
  extra: { careful?: string[]; asks?: string[]; steps?: { id: string }[] } = {},
) =>
  withStories(
    { parts, steps: extra.steps ?? [] },
    {
      repoOf: (each) => each.repo ?? "meter",
      oneRequest: (repo) => repo !== "notes",
      planKey: "INA-7",
      intoOf: (each) => each.into,
      title: "Correct the meter",
      careful: extra.careful ?? [],
      changes: (extra.asks ?? []).map((id) => ({ id, autonomy: false })),
    },
  );

const needsOf = (result: ReturnType<typeof plan>, id: string) =>
  result.parts?.find((each) => each.id === id)?.needs.map((need) => `${need.on} ${need.moment}`);

describe("a plan where its project opens one request per story", () => {
  it("lets research between two sub-tasks read the first on the feature branch", () => {
    const look = part("look", ["a"], { kind: "research" });
    const result = plan([part("a"), look, part("b", ["look"])]);

    expect(needsOf(result, "look")).toEqual(["a merged"]);
    expect(needsOf(result, "story")).toEqual(["a merged", "b merged"]);
    expect(result.stories && storyShape(result.stories, look)).toEqual({
      into: "feat/story-ina-7",
      runs_on_ask: "this-mac",
    });
  });

  it("names the last task and its branch apart from a step called story", () => {
    const result = plan([part("a"), part("b", ["story"])], { steps: [{ id: "story" }] });

    // The sub-task still waits on the captain's step, not on the last task.
    expect(needsOf(result, "b")).toEqual(["story approved"]);
    expect(needsOf(result, "story-2")).toEqual(["a merged", "b merged"]);
    expect(result.stories?.branch.get("story-2")).toBe("feat/story-ina-7-2");
  });

  it("moves what waited on a sub-task, and its yeses, to the last task", () => {
    const result = plan([part("a"), part("b"), part("site", ["a"], { repo: "notes" })], {
      careful: ["b"],
      asks: ["a"],
    });

    expect(needsOf(result, "site")).toEqual(["story approved"]);
    expect(result.careful).toEqual(["story"]);
    expect(result.changes).toContainEqual({ id: "story", autonomy: false });
  });

  it("refuses stories that wait on each other across projects", () => {
    const result = plan([
      part("a"),
      part("x", ["a"], { repo: "gauge" }),
      part("b", ["x"]),
      part("y", ["b"], { repo: "gauge" }),
    ]);

    expect(result.refused).toContain("wait on each other");
  });

  it.each([
    ["one change part", [part("a"), part("look", ["a"], { kind: "research" })]],
    [
      "a project without the choice",
      [part("a", [], { repo: "notes" }), part("b", [], { repo: "notes" })],
    ],
  ])("leaves the plan as it is with %s", (_name, parts) => {
    const result = plan(parts);

    expect(result.parts).toEqual(parts);
    expect(result.stories?.branch.size).toBe(0);
  });
});
