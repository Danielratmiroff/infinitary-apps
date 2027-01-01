/**
 * The captain's ask for the third delivery choice: "keeping sub tasks
 * locally, and when the main task is created we have the option to open the
 * MR". These are the plan shapes the whole-chain test does not reach.
 */
import type { PlanPart } from "@shared/planParts";
import { describe, expect, it } from "vitest";
import { storyShape, withStories } from "./storyParts";

const part = (id: string, needs: string[] = [], extra: Partial<PlanPart> = {}): PlanPart => ({
  id,
  title: id,
  goal: `${id}.`,
  kind: "implement",
  needs: needs.map((on) => ({ on, moment: "merged" })),
  ...extra,
});

const plan = (parts: PlanPart[], careful: string[] = [], asks: string[] = []) =>
  withStories(
    { parts, stepNeeds: { sign: ["a"] } },
    {
      repoOf: (each) => each.repo ?? "meter",
      oneRequest: (repo) => repo !== "notes",
      title: "Correct the meter",
      careful,
      changes: asks.map((id) => ({ id, autonomy: false })),
    },
  );

const needsOf = (result: ReturnType<typeof plan>, id: string) =>
  result.parts?.find((each) => each.id === id)?.needs.map((need) => `${need.on} ${need.moment}`);

describe("a plan where its project opens one request per story", () => {
  it("lets research between two sub-tasks read the first, not the request", () => {
    const result = plan([
      part("a"),
      part("look", ["a"], { kind: "research" }),
      part("b", ["look"]),
    ]);

    expect(needsOf(result, "look")).toEqual(["a merged"]);
    expect(needsOf(result, "story")).toEqual(["b approved"]);
    // Or the first sub-task's commits never reach the request.
    expect(result.stories && storyShape(result.stories, part("b", ["look"]), (id) => id)).toEqual({
      internal_step: true,
      delivery_ask: "local-only",
      branch_from: "a",
    });
  });

  it("keeps a step between two sub-tasks on the first, under any step's name", () => {
    const result = withStories(
      {
        parts: [part("a"), part("b", ["story"])],
        stepNeeds: { story: ["a"] },
        steps: [{ id: "story" }],
      },
      {
        repoOf: () => "meter",
        oneRequest: () => true,
        title: "Correct the meter",
        careful: [],
        changes: [],
      },
    );

    expect(result.stepNeeds).toEqual({ story: ["a"] });
    expect(needsOf(result, "story-2")).toEqual(["b approved"]);
    expect(
      result.stories && storyShape(result.stories, part("b", ["story"]), (id) => id),
    ).toMatchObject({ branch_from: "a" });
  });

  it("moves what waited on a sub-task, and its yeses, to the last task", () => {
    const result = plan(
      [part("a"), part("b"), part("site", ["a"], { repo: "notes" })],
      ["b"],
      ["a"],
    );

    expect(needsOf(result, "site")).toEqual(["story merged"]);
    expect(result.stepNeeds).toEqual({ sign: ["story"] });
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
    expect(result.stories?.last.size).toBe(0);
  });
});
