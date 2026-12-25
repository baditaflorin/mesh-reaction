import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ClockSync,
  type MeshConfig,
  type YRoom,
  ConfettiLayer,
  Leaderboard,
  createClockSync,
  useConfetti,
  useNamedPeer,
  usePerPeerValue,
  useRoster,
  useVibration,
} from "@baditaflorin/mesh-common";
import {
  FALSE_START,
  LATE_MS,
  NOT_TAPPED,
  bestOf,
  formatMs,
  pickDelay,
  rankTimes,
  reactionMs,
  roundWinner,
  type RxEntry,
} from "./logic";

type Props = { room: YRoom | null; config: MeshConfig };

/** Shared round descriptor stored under `rx:round`. */
type Round = {
  /** Fresh id each arm — also the per-peer reaction-time map key suffix. */
  roundId: string;
  /** Mesh-clock ms at which the screen flips green. 0 = no round yet. */
  goAt: number;
  /** peerId of whoever armed the round. */
  armedBy: string;
};

const ROUND_KEY = "rx:round";
const BEST_KEY = "rx:best";

const EMPTY_ROUND: Round = { roundId: "", goAt: 0, armedBy: "" };

/** Shared round pointer with observe + arm. */
function useRound(room: YRoom | null) {
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!room) return;
    const m = room.doc.getMap<Round>(ROUND_KEY);
    const cb = () => rerender((n) => n + 1);
    m.observe(cb);
    return () => m.unobserve(cb);
  }, [room]);

  const m = room ? room.doc.getMap<Round>(ROUND_KEY) : null;
  const round = (m?.get("current") as Round | undefined) ?? EMPTY_ROUND;

  const arm = (goAt: number) => {
    if (!m || !room) return;
    const roundId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    m.set("current", { roundId, goAt, armedBy: room.peerId });
  };

  return { round, arm };
}

/**
 * Looks at the mesh clock in every frame and turns the panel green in the
 * first frame after `goAt`. `greenAt` is the moment that frame was on this
 * phone's screen (the start of the next frame), on the page clock that
 * presses are stamped with too. A phone that never showed red for this round,
 * or meets the green more than LATE_MS late, has missed it: otherwise somebody
 * who comes after the end could still win.
 */
function useGreen(clock: ClockSync | null, { roundId, goAt }: Round) {
  const [flip, setFlip] = useState({ roundId: "", missed: false });
  const greenAt = useRef(0);
  useEffect(() => {
    if (!clock || !roundId || goAt <= 0) return;
    let raf = 0;
    let waited = false;
    const look = (frame: number) => {
      const late = clock.meshNow() - goAt;
      if (late < 0) {
        waited = true;
        raf = requestAnimationFrame(look);
        return;
      }
      greenAt.current = frame;
      flushSync(() => setFlip({ roundId, missed: !waited || late > LATE_MS }));
      raf = requestAnimationFrame((next) => (greenAt.current = next));
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [clock, roundId, goAt]);
  const flipped = roundId !== "" && flip.roundId === roundId;
  return { isGo: flipped && !flip.missed, missed: flipped && flip.missed, greenAt };
}

export function Feature({ room, config }: Props) {
  const { names, myName, name, setName } = useNamedPeer(config, room);
  const roster = useRoster(room);
  const { burst } = useConfetti();
  const vibration = useVibration();

  // Mesh-median clock — every phone agrees on when `goAt` arrives.
  //
  // This MUST be created in an effect, not useMemo: createClockSync() has a
  // side effect (it publishes this peer's local time onto the shared y-webrtc
  // awareness object via `setLocalStateField`), and y-protocols/awareness
  // fires its "change" listeners synchronously from inside that call. One of
  // those listeners is useYRoom's `updatePeers`, which lives on the *parent*
  // <App> component and calls its own setState. Doing this from useMemo means
  // it runs during Feature's render, so that setState fires synchronously
  // while a different component (App) is mid-render — React logs "Cannot
  // update a component (App) while rendering a different component
  // (Feature)" and discards/retries the render on every single page load.
  // Deferring the call to an effect (which runs after commit) makes the
  // cross-component update legal and removes the retry.
  //
  // Depend on `room?.provider`, NOT `room` itself: useYRoom hands back a
  // brand-new `room` object on every awareness "change" (peer join/leave,
  // every ~1.5s clock ping from any peer), even though `room.provider` is
  // the same underlying WebrtcProvider throughout. Depending on `room` would
  // re-run this effect on every such tick; since creating the clock publishes
  // a clock sample (another awareness "change"), that becomes an unbounded
  // create → publish → change → setRoom → recreate loop ("Maximum update
  // depth exceeded"). `room.provider` only changes when the room is actually
  // torn down and recreated (roomId/config change), so the effect runs once
  // per real connection instead of once per awareness tick.
  const provider = room?.provider ?? null;
  const [clock, setClock] = useState<ClockSync | null>(null);
  useEffect(() => {
    if (!provider) {
      setClock(null);
      return;
    }
    const c = createClockSync(provider);
    setClock(c);
    return () => c.destroy();
  }, [provider]);

  const { round, arm } = useRound(room);
  const hasRound = round.roundId !== "" && round.goAt > 0;

  // Per-peer reaction times for THIS round (key changes => clean slate).
  const times = usePerPeerValue<number>(room, `rx:t:${round.roundId || "none"}`, NOT_TAPPED);
  // Per-peer best-ever time, persisted across rounds under a stable key.
  const bests = usePerPeerValue<number>(room, BEST_KEY, NOT_TAPPED);

  const { isGo, missed, greenAt } = useGreen(clock, round);
  const [typingName, setTypingName] = useState(false);

  const myTime = times.my;
  const iTapped = myTime >= 0;
  const iFalseStarted = myTime === FALSE_START;
  const locked = iTapped || iFalseStarted || missed; // nothing more to press this round

  // Vibrate exactly once when this phone flips to green.
  const flippedRef = useRef<string>("");
  useEffect(() => {
    if (!isGo) return;
    if (flippedRef.current === round.roundId) return;
    flippedRef.current = round.roundId;
    if (vibration.supported) vibration.vibrate([40, 30, 40]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGo, round.roundId]);

  // ---- Connecting state (room is null) — MUST render an <h1>. ----
  if (!room || !clock) {
    return (
      <div className="rx-wrap">
        <h1 className="rx-title">{config.appName}</h1>
        <p className="rx-status">Connecting to the room…</p>
      </div>
    );
  }

  const present = roster.present.length ? roster.present : [room.peerId];
  const nameFor = (id: string) =>
    names[id] || (id === room.peerId ? myName : `peer-${id.slice(0, 4)}`);

  // Build this round's entries from the per-peer time map.
  const entries: RxEntry[] = present.map((id) => ({
    id,
    name: nameFor(id),
    t: times.valueOf(id) ?? NOT_TAPPED,
    isMe: id === room.peerId,
  }));
  const ranked = rankTimes(entries);
  const winner = roundWinner(entries);

  const armRound = () => {
    // goAt is an ABSOLUTE mesh-clock timestamp — every peer compares its own
    // meshNow() against the same value, so the flip lands together.
    const seed = (Math.random() * 0xffffffff) >>> 0;
    arm(clock.meshNow() + pickDelay(seed));
  };

  const tap = (pressedAt: number) => {
    if (!hasRound || locked) return;
    if (!isGo || pressedAt < greenAt.current) {
      // Jumped the gun → false start, locked out of scoring this round.
      times.setMy(FALSE_START);
      return;
    }
    const reaction = reactionMs(pressedAt, greenAt.current);
    times.setMy(reaction);
    // Fold into best-ever.
    const next = bestOf(bests.my, reaction);
    if (next !== bests.my) bests.setMy(next);
    // Crown: confetti if we are (currently) the fastest.
    const after = entries.map((e) => (e.id === room.peerId ? { ...e, t: reaction } : e));
    const w = roundWinner(after);
    if (w && w.id === room.peerId) {
      burst({ origin: "top", count: 90, hueRange: [110, 150] });
    }
  };

  const winnerName = winner ? nameFor(winner.id) : null;
  const armerName = round.armedBy ? nameFor(round.armedBy) : null;
  const headerCount = `${present.length} phone${present.length === 1 ? "" : "s"} here`;

  const nameField = (
    <label className="rx-name">
      Your name
      <input
        type="text"
        value={name}
        maxLength={24}
        placeholder="e.g. Alex"
        onChange={(e) => setName(e.target.value)}
        onFocus={() => setTypingName(true)}
        onBlur={() => setTypingName(false)}
      />
    </label>
  );

  // ---- No round yet: idle lobby. ----
  if (!hasRound) {
    return (
      <div className="rx-wrap">
        <ConfettiLayer />
        <h1 className="rx-title">⚡ mesh-reaction</h1>
        <p className="rx-tagline">
          A group reflex contest. Everyone watches the same screen — when it flips green, the first
          to tap wins. Tap too early and it&apos;s a false start.
        </p>

        {nameField}

        <p className="rx-roster">
          <strong>{present.length}</strong> {present.length === 1 ? "phone" : "phones"} here:{" "}
          {present.map(nameFor).join(", ")}
        </p>

        {bests.my >= 0 && <p className="rx-best">your best: {formatMs(bests.my)}</p>}

        <button type="button" className="rx-arm" onClick={armRound}>
          Arm round
        </button>
        <p className="rx-hint">Anyone can arm. Hold steady — it flips after a random 2–6s.</p>
      </div>
    );
  }

  // ---- Armed but pre-flip: big red WAIT panel (tapping = false start). ----
  // ---- At/after goAt: big green TAP panel. ----
  const panelClass = isGo ? "rx-panel rx-go" : "rx-panel rx-wait";

  return (
    <div className="rx-wrap rx-playing" data-go={isGo ? "1" : "0"}>
      <ConfettiLayer />
      <h1 className="rx-title rx-title-sm">⚡ mesh-reaction</h1>

      <button
        type="button"
        className={panelClass}
        // The finger coming down counts, not the finger going up; a click alone comes from a keyboard.
        onPointerDown={(e) => tap(e.timeStamp)}
        onClick={(e) => tap(e.timeStamp)}
        disabled={locked}
        aria-label={isGo ? "Tap now" : missed ? "Wait for the next round" : "Wait for green"}
      >
        {iFalseStarted ? (
          <>
            <span className="rx-panel-big">FALSE START</span>
            <span className="rx-panel-sub">you jumped the gun — sit this round out</span>
          </>
        ) : missed ? (
          <>
            <span className="rx-panel-big">Too late</span>
            <span className="rx-panel-sub">this green is over — wait for the next round</span>
          </>
        ) : isGo ? (
          <>
            <span className="rx-panel-big">TAP!</span>
            <span className="rx-panel-sub">
              {iTapped ? `you: ${formatMs(myTime)}` : "go go go"}
            </span>
          </>
        ) : (
          <>
            <span className="rx-panel-big">Wait for green…</span>
            <span className="rx-panel-sub">don&apos;t tap yet</span>
          </>
        )}
      </button>

      <div className="rx-board">
        <Leaderboard
          items={ranked.map((e) => ({
            id: e.id,
            name: e.name,
            score: e.t,
            isMe: e.isMe,
          }))}
          highlightId={room.peerId}
          title={null}
          formatScore={formatMs}
          emptyText="waiting for the first tap…"
        />
        {winnerName && <p className="rx-winner">🏆 {winnerName} — fastest reflex</p>}
      </div>

      {/* Somebody who came during a round has not had the field yet. */}
      {(!name.trim() || typingName) && nameField}

      <div className="rx-foot">
        <span className="rx-foot-meta">
          {headerCount}
          {armerName ? ` · armed by ${armerName}` : ""}
          {bests.my >= 0 ? ` · your best ${formatMs(bests.my)}` : ""}
        </span>
        <button type="button" className="rx-arm rx-arm-ghost" onClick={armRound}>
          {isGo || locked ? "New round" : "Re-arm"}
        </button>
      </div>
    </div>
  );
}
