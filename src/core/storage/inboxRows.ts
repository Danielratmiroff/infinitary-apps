import { createHash } from "node:crypto";
import type { CrewResponse, ResponseRequest, SavedCrewResponse } from "@shared/crewResponses";
import { SERVED_ORIGINS, type ServedOrigin } from "@shared/servedFrame";
import type { TypedWake, WakeBody, WakeEnvelope } from "../orchestrator/wakes";
import type { RowScrub } from "./outsideDataScrub";

export const INBOX_GRACE_MS = 90_000;
/**
 * The wake-diet coalescing window (interaction P3, WI-13): a first pending
 * wake is held this long for its siblings so near-simultaneous wakes drain as
 * one turn instead of one turn each. Anchored to the oldest pending row's
 * `createdAt` and checked against the clock, not a wall-timer, so a replay's
 * frozen clock coalesces exactly as production's real one does. A captain turn
 * never waits it out - it carries the pending rows with it.
 */
export const WAKE_COALESCE_MS = 3_000;
/** Attempts before a task-lane row escalates (FM_TASK_INBOX_RING_MAX). */
export const INBOX_ATTEMPT_MAX = 3;
/** The most due rows `pending` selects, unless asked for fewer. */
export const INBOX_PENDING_LIMIT = 50;
/**
 * The honest retry's backoff after the nth provider failure of a row (the
 * captain's Q1): 90 s, 3 min, 5 min, 10 min, then every 15 min, forever.
 */
export const INBOX_BACKOFF_MS: readonly number[] = [
  90_000,
  3 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
];
export const INBOX_BACKOFF_CEILING_MS = 15 * 60_000;

export function inboxBackoffMs(failures: number): number {
  return INBOX_BACKOFF_MS[Math.max(failures, 1) - 1] ?? INBOX_BACKOFF_CEILING_MS;
}
/**
 * How many provider failures in a row with the same words make a lane stuck
 * at its provider (INF-3714's direction A, the captain's "after the third
 * identical failure"): the lane stops retrying and keeps its rows. For a
 * task the first mate is told once; for the first mate its own card asks
 * the captain (docs/inbox.md, "Stuck at its provider").
 */
export const STUCK_REFUSAL_LIMIT = 3;
/**
 * How many unexpected ends of the app in a row, with no turn answering
 * between, hold a task lane whose turn ran through them (INF-9988 part 6,
 * docs/inbox.md "A turn the app stops under twice"): the turn itself may be
 * what takes the app down, so it is not run a third time.
 */
export const CRASH_HOLD_LIMIT = 2;
export const FIRSTMATE_RECIPIENT = "firstmate";
/** The supervision session's lane (design B); its owner drains it. */
export const SUPERVISION_RECIPIENT = "supervision";
/**
 * How long an acked wake still counts as the lane's last one (WI-3). Long
 * enough to swallow a replay storm (Sep 14: one stale text re-sent for five
 * minutes), short enough that a real recurrence later is heard again.
 */
export const INBOX_DEDUPE_WINDOW_MS = 5 * 60_000;

/** The content identity of prose (the `content_hash` column of a `{v, text}` row). */
export function inboxContentHash(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

/** The payload's schema version (migration 48): every row carries it. */
export const WAKE_ENVELOPE_VERSION = 1;

/**
 * The content identity a wake is deduped by: `{origin, ref, facts}` for a
 * typed wake (the ref is the lane's, matched by the query), and the text's
 * own hash for prose - so a prose row from before the envelope still
 * dedupes the same prose after it.
 */
export function wakeIdentity(body: WakeBody, origin: ServedOrigin | null): string {
  if (typeof body === "string") return inboxContentHash(body);
  return inboxContentHash(canonicalJson({ origin, facts: newsOf(body.facts) }));
}

/**
 * A report wake's own news, without what it only catches the first mate up
 * on (#2004): the same report made again must still read as the repeat it
 * is, or naming the calls before it would send a wake of its own.
 */
export function newsOf(facts: TypedWake["facts"]): object {
  if (facts.kind !== "report") return facts;
  const {
    reportCall: _call,
    unheard: _unheard,
    endedHold: _hold,
    stopped: _stopped,
    ...news
  } = facts;
  return news;
}

export function encodeWake(body: WakeBody): string {
  return JSON.stringify(
    typeof body === "string"
      ? { v: WAKE_ENVELOPE_VERSION, text: body }
      : { v: WAKE_ENVELOPE_VERSION, facts: body.facts, ways: body.ways },
  );
}

/**
 * A payload column read back as the envelope's body. A row that is not an
 * envelope - prose an older build wrote after this one migrated the table -
 * is read as the prose it is.
 */
export function decodeWake(payload: string): Pick<WakeEnvelope, "v" | "facts" | "ways" | "text"> {
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (isEnvelope(parsed)) {
      return {
        v: WAKE_ENVELOPE_VERSION,
        ...(parsed.facts !== undefined ? { facts: parsed.facts } : {}),
        ...(parsed.ways !== undefined ? { ways: parsed.ways } : {}),
        ...(parsed.text !== undefined ? { text: parsed.text } : {}),
      };
    }
  } catch {
    // Not JSON: prose.
  }
  return { v: WAKE_ENVELOPE_VERSION, text: payload };
}

export function isEnvelope(value: unknown): value is Partial<WakeEnvelope> {
  if (typeof value !== "object" || value === null) return false;
  const envelope = value as Record<string, unknown>;
  if (envelope.v !== WAKE_ENVELOPE_VERSION) return false;
  if (typeof envelope.text === "string") return true;
  const facts = envelope.facts as Record<string, unknown> | null | undefined;
  return typeof facts === "object" && facts !== null && typeof facts.kind === "string";
}

/** JSON with every object's keys sorted, so equal facts hash equal whatever built them. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : entry,
  );
}

export type InboxRow = WakeEnvelope & {
  id: number;
  recipient: string;
  createdAt: number;
  /** Set while a live session holds the row, awaiting the handling ack. */
  deliveredAt: number | null;
  attempts: number;
  lastAttemptAt: number | null;
  /** Task-lane ladder spent: surfaced loudly, retries stopped. */
  escalatedAt: number | null;
  /** Provider failures this row has met since it last went through (the honest retry). */
  failures: number;
  failingSince: number | null;
  /** When the row is next due; null means now. */
  nextAttemptAt: number | null;
  /** Turns serving this row that a quit or crash cut short; each was given its attempt back. */
  cuts: number;
  /** Provider failures in a row this row met with the same words (`STUCK_REFUSAL_LIMIT`). */
  refusals: number;
  /** When its lane stopped retrying, stuck at its provider; null while it is not. */
  stuckAt: number | null;
  /** Unexpected ends of the app in a row that cut a turn serving this row (`CRASH_HOLD_LIMIT`). */
  crashes: number;
  /** Beside `stuckAt`: the unexpected ends that held the lane; null for a lane stuck at its provider. */
  stuckCrashes: number | null;
};

export type ResponseRequestRow = {
  id: string;
  inbox_id: number;
  source_session: string | null;
  source_message: string | null;
  target_task: string;
  target_session: string | null;
  body: string;
  card_json: string | null;
  state: ResponseRequest["state"];
  created_at: number;
};

export function responseRequestOf(row: ResponseRequestRow): ResponseRequest {
  return {
    id: row.id,
    inboxId: row.inbox_id,
    sourceSession: row.source_session,
    sourceMessage: row.source_message,
    targetTask: row.target_task,
    targetSession: row.target_session,
    body: row.body,
    card: row.card_json ? JSON.parse(row.card_json) : null,
    state: row.state,
    createdAt: row.created_at,
  };
}

export type SavedCrewResponseRow = {
  response_id: string;
  request_id: string;
  contributor_task: string;
  contributor_session: string | null;
  status: CrewResponse["status"];
  text: string;
  at: number;
  wake_id: number;
  delivered_at: number | null;
  handled_at: number | null;
  card_message_id: number | null;
};

export function savedCrewResponseOf(row: SavedCrewResponseRow): SavedCrewResponse {
  return {
    responseId: row.response_id,
    requestId: row.request_id,
    contributorTask: row.contributor_task,
    contributorSession: row.contributor_session,
    status: row.status,
    text: row.text,
    at: row.at,
    wakeId: row.wake_id,
    deliveredAt: row.delivered_at,
    handledAt: row.handled_at,
    ...(row.card_message_id !== null ? { cardMessageId: row.card_message_id } : {}),
  };
}

export type Row = {
  id: number;
  recipient: string;
  payload: string;
  created_at: number;
  delivered_at: number | null;
  attempts: number;
  last_attempt_at: number | null;
  escalated_at: number | null;
  failures: number | null;
  failing_since: number | null;
  next_attempt_at: number | null;
  cuts: number | null;
  refusals: number | null;
  stuck_at: number | null;
  crashes: number | null;
  stuck_crashes: number | null;
  ref: string | null;
  origin: string | null;
};

export function originOf(value: string | null): ServedOrigin | null {
  return SERVED_ORIGINS.find((origin) => origin === value) ?? null;
}

/** A row's payload written again through `scrub`, and the identity `revise` gives its body: its facts, or its prose; undefined when nothing in it was due. */
export function scrubbedWake(
  row: Pick<Row, "payload" | "origin" | "created_at">,
  scrub: RowScrub,
): { payload: string; hash: string; replaced: number } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.payload);
  } catch {
    return undefined;
  }
  const done = scrub(parsed, row.created_at);
  if (done.replaced === 0) return undefined;
  const payload = JSON.stringify(done.value);
  const read = decodeWake(payload);
  const body =
    read.facts !== undefined
      ? ({ facts: read.facts, ways: read.ways } as WakeBody)
      : (read.text ?? payload);
  return { payload, hash: wakeIdentity(body, originOf(row.origin)), replaced: done.replaced };
}

export function fromRow(row: Row): InboxRow {
  return {
    ...decodeWake(row.payload),
    id: row.id,
    recipient: row.recipient,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    attempts: row.attempts,
    lastAttemptAt: row.last_attempt_at,
    escalatedAt: row.escalated_at,
    failures: row.failures ?? 0,
    failingSince: row.failing_since,
    nextAttemptAt: row.next_attempt_at,
    cuts: row.cuts ?? 0,
    refusals: row.refusals ?? 0,
    stuckAt: row.stuck_at ?? null,
    crashes: row.crashes ?? 0,
    stuckCrashes: row.stuck_crashes ?? null,
    ref: row.ref,
    origin: originOf(row.origin),
  };
}

export function placeholders(ids: readonly unknown[]): string {
  return ids.map(() => "?").join(", ");
}

/** A cut turn's rows: pending again, the attempt given back, the cut counted (`resetInFlight`). */
// i18n-exempt: SQL, never shown
export const CUT = "delivered_at = NULL, attempts = MAX(attempts - 1, 0), cuts = cuts + 1";
/**
 * A lane held after the app stopped under its turn twice keeps whatever
 * reaches it afterwards, such as the end of a job the crash cut, until a
 * steer, an unstick or a move answers the hold: a turn on it could run what
 * crashed the app again (docs/inbox.md, "A turn the app stops under twice").
 * The rows that held it carry the hold; this keeps the later ones with them.
 *
 * It binds the recipient itself, so a read passes the recipient twice: named
 * from the outer row, the hold was looked up again for every row, each time
 * through the whole lane, and a lane of 13,000 leftovers held the main thread
 * for over ten seconds at each idle-client look.
 */
// i18n-exempt: SQL, never shown
export const NOT_CRASH_HELD = `NOT EXISTS (SELECT 1 FROM inbox held WHERE held.recipient = ?
  AND held.stuck_crashes IS NOT NULL AND held.stuck_at IS NOT NULL
  AND held.delivered_at IS NULL AND held.escalated_at IS NULL)`;

/** The names a wake went out once under about one ref, by their first words (`InboxStore.wokenNames`). */
export const WOKEN_NAMES =
  // i18n-exempt: SQL, never shown to a person
  "SELECT once_key FROM inbox_once WHERE ref = ? AND substr(once_key, 1, length(?)) = ? ORDER BY at, once_key";
