import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { versionInChapter, type Board, type Capture, type Pin, type PinVersion } from "@pinnables/shared";
import {
  arrowsShouldStepVersions,
  stepVersionNo,
  versionJumpDigit,
} from "../lib/keyboard";
import { coverSensitive } from "../lib/capture";
import { send } from "../lib/messages";
import { GripIcon } from "../ui/icons";
import type { Box } from "./chrome-placement";

export { versionShortcutDigit, versionJumpDigit, stepVersionNo } from "../lib/keyboard";

/**
 * Version keys — the rail, the captures, and every gesture between them.
 *
 * Every completed run earns a numeral; the numeral sits on the chat row that
 * produced it and on this floating rail beside the component, and pressing it
 * puts the working tree back. Keys can also be lifted off the rail and set
 * down as captures — static pictures of a state, each with a rail of its own —
 * so several states can be compared side by side.
 *
 * The one structural rule everything below leans on: every key lives in
 * exactly one rail. The main rail is the remainder — whatever no capture
 * holds — so a numeral never needs a notion of focus to be unambiguous, and
 * ⌥N can answer from any rail at once.
 *
 * Ported from mocks/toggle-redesign.html, which is the spec for every
 * behaviour here. Drag is imperative (window listeners, a fixed-position
 * ghost, direct style writes) exactly as the mock does it, because a drop
 * re-renders every rail and React state per pointer-move would fight the
 * gesture; React owns what exists, the gesture owns where it is.
 */

/* Timing: Done flash + two frames for the row key to lay out + flight. */
const DONE_FLASH_MS = 540;
const ROW_LAYOUT_MS = 32;
/** Mock flight: 420ms tween, 430ms until the ghost is swapped for the rail key. */
const FLIGHT_MS = 430;
const ENTER_HOLD_SLACK_MS = 200;
/** How long a fresh key stays collapsed while its chat row flashes Done and
    the copy flies over: flash + layout beat + flight, with a little slack. */
const ENTER_HOLD_MS = DONE_FLASH_MS + ROW_LAYOUT_MS + FLIGHT_MS + ENTER_HOLD_SLACK_MS;
/**
 * How long takeoff waits for the row key and the rail key to have layout.
 * Incoming rail keys start `visibility: hidden` / collapsed; a short retry
 * popped the numeral instead of flying it.
 */
const RAIL_KEY_WAIT_MS = 800;
/** Kept for tests. Live flight always translates; distance does not dissolve. */
export const LOCAL_FLIGHT_MIN_PX = 280;
/** A press is a switch; movement past this is a carry. */
const DRAG_THRESHOLD = 5;
/** Gap between a card and its seated rail, and inside the composer scoot. */
const SEAT_GAP = 10;
const SCOOT_GAP = 8;

export interface RailBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * One routine seats every rail, the main one and each capture's alike.
 *
 * A rail that has been dragged has a position of its own and only gets
 * clamped. One that has not walks a ring around its card — right edge on the
 * bottom, then underneath right-aligned, then the left edge — so a component
 * pushed against a screen edge takes its rail round with it instead of
 * letting it be cut off.
 */
export function seatRail(
  rail: { width: number; height: number },
  card: RailBox,
  foot: RailBox | null,
  manual: { x: number; y: number } | null,
  viewport: { width: number; height: number },
  occupied: RailBox[] = [],
): { x: number; y: number; placed: string } {
  const { width: w, height: h } = rail;
  const vw = viewport.width;
  const vh = viewport.height;

  if (manual) {
    return {
      x: Math.max(4, Math.min(manual.x, vw - w - 4)),
      y: Math.max(4, Math.min(manual.y, vh - h - 4)),
      placed: "moved",
    };
  }

  /* The foot is whatever the rail must clear when it drops underneath —
     the composer for the live pin, the card itself for a capture. */
  const footBox = foot ?? card;
  const spots: Record<string, { x: number; y: number }> = {
    "card-right": { x: card.x + card.width + SEAT_GAP, y: card.y + card.height - h },
    below: { x: card.x + card.width - w, y: footBox.y + footBox.height + SEAT_GAP },
    "card-left": { x: card.x - SEAT_GAP - w, y: card.y + card.height - h },
  };
  const fits = (where: string) => {
    const s = spots[where];
    const rect = { x: s.x, y: s.y, width: w, height: h };
    const clear = occupied.every(
      (zone) =>
        !(
          rect.x < zone.x + zone.width &&
          rect.x + rect.width > zone.x &&
          rect.y < zone.y + zone.height &&
          rect.y + rect.height > zone.y
        ),
    );
    return clear && s.x > 4 && s.x + w < vw - 4 && s.y > 4 && s.y + h < vh - 4;
  };
  const order = ["card-right", "below", "card-left"];
  const chosen = order.find(fits) ?? order[order.length - 1];
  const at = spots[chosen];
  /* Clamped as a last resort, so it is crowded rather than gone. */
  return {
    x: Math.max(4, Math.min(at.x, vw - w - 4)),
    y: Math.max(4, Math.min(at.y, vh - h - 4)),
    placed: chosen,
  };
}

/**
 * The composer gets out of the rail's way, and no further.
 *
 * Dragged down the card's bottom edge the rail lands on top of the composer,
 * so the composer steps down just far enough to sit under it, keeping the gap
 * below the rail equal to the gap above it. Capped at the layout the rail
 * actually needs — gap, rail, gap — because uncapped it tracked the rail down
 * the page and dragging far enough pulled the composer off the pin entirely.
 */
export function composerScoot(rail: RailBox, card: RailBox, note: RailBox): number {
  const hangs = rail.y + rail.height - (card.y + card.height);
  const overlapsAcross = rail.x < note.x + note.width && rail.x + rail.width > note.x;
  if (hangs <= 0 || !overlapsAcross) return 0;
  const ceiling = SCOOT_GAP + rail.height + SCOOT_GAP;
  const above = Math.max(0, rail.y - (card.y + card.height));
  return Math.min(ceiling, Math.max(SCOOT_GAP, hangs + above));
}

/* ------------------------------------------------------------------ flight */

/**
 * Distance classifier, kept for tests. `flyKeyToRail` always flies —
 * the mock's motion is a translate, not a dissolve, at any hop length.
 */
export function flightMode(
  from: { left: number; top: number },
  to: { left: number; top: number },
): "fly" | "local" {
  return Math.hypot(to.left - from.left, to.top - from.top) >= LOCAL_FLIGHT_MIN_PX
    ? "local"
    : "fly";
}

/** Number-only ghost: the row's ⌥ is chrome, not something that flies. */
/** Marks a flight's travelling copy so an interrupted one can be found. */
const MINT_GHOST_CLASS = "pin-mint-ghost";

function mintGhost(fromKey: HTMLElement): HTMLElement {
  const ghost = fromKey.cloneNode(true) as HTMLElement;
  ghost.classList.add(MINT_GHOST_CLASS);
  ghost.removeAttribute("data-no");
  ghost.setAttribute("aria-hidden", "true");
  ghost.querySelector(".pin-key__mod")?.remove();
  return ghost;
}

function landRailKey(railKey: HTMLElement, done: () => void): void {
  railKey.style.visibility = "";
  railKey.dataset.landed = "true";
  window.setTimeout(() => railKey.removeAttribute("data-landed"), 560);
  done();
}

function flightHost(fromKey: HTMLElement): ShadowRoot | HTMLElement {
  const root = fromKey.getRootNode();
  return root instanceof ShadowRoot ? root : document.body;
}

/**
 * The key flies out of the chat row and into the rail.
 *
 * Without it the two keycaps just appear in two places a beat apart, and
 * nothing says they are the same key. Exported for SelectionDialog, whose
 * settled row is where the flight begins; the rail key is found by number so
 * neither component needs a ref into the other.
 *
 * Always a translate, like mocks/toggle-redesign.html: 420ms transform +
 * width, the rail gap opening over the same beat, then a land pulse. The
 * ghost is the numeral keycap the rail already shows — never the row's ⌥ —
 * and it lives on the shadow root so React cannot delete it mid-flight.
 *
 * The original is on the rail from send. Takeoff waits until the row key
 * has a real box and the destination rail key is mounted, retrying on rAF
 * rather than skipping.
 */
export function flyKeyToRail(fromKey: HTMLElement, no: number): void {
  const root = fromKey.getRootNode() as ShadowRoot | Document;
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    root.dispatchEvent(new CustomEvent("pin:key-landed", { detail: { no } }));
  };
  /* A hidden document cannot paint a flight, and its rAF loop below would
     simply freeze until the tab returns — land the key settled instead. */
  if (
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.visibilityState !== "visible"
  ) {
    done();
    return;
  }

  /* The wait loop rides rAF, which suspends the moment the tab hides. This
     clock-based deadline is the escape: whatever state the loop froze in,
     the key still lands. */
  const deadline = window.setTimeout(done, RAIL_KEY_WAIT_MS + 100);
  const started = performance.now();
  const tryFly = () => {
    if (finished) return;
    const fromBox = fromKey.getBoundingClientRect();
    const rowReady = fromKey.isConnected && fromBox.width > 0 && fromBox.height > 0;
    const railKey = root.querySelector<HTMLElement>(
      `.pin-versions[data-rail="main"] .pin-key[data-no="${no}"]`,
    );
    /*
     * Incoming takes are collapsed (`data-entering`) until they land, so
     * their live box is 0×0. Probe the seated size with entering off —
     * the rail must already be mounted with key 1 and a slot for this take.
     */
    let railReady = false;
    if (railKey) {
      const entering = railKey.dataset.entering;
      railKey.dataset.entering = "false";
      const to = railKey.getBoundingClientRect();
      if (entering) railKey.dataset.entering = entering;
      else delete railKey.dataset.entering;
      railReady = to.width > 0 && to.height > 0;
    }
    if (rowReady && railKey && railReady) {
      window.clearTimeout(deadline);
      launchMintFlight(fromKey, railKey, done);
      return;
    }
    if (performance.now() - started >= RAIL_KEY_WAIT_MS) {
      window.clearTimeout(deadline);
      done();
      return;
    }
    requestAnimationFrame(tryFly);
  };
  tryFly();
}

function launchMintFlight(fromKey: HTMLElement, railKey: HTMLElement, done: () => void): void {
  const host = flightHost(fromKey);
  /* A flight interrupted mid-tween — tab hidden, timers throttled, document
     frozen outright — must not leave its copy floating over the page. Any
     stray from an earlier flight is swept before a new one boards. */
  for (const stray of host.querySelectorAll(`.${MINT_GHOST_CLASS}`)) stray.remove();

  /* Where the key will sit once the rail has made room. Measured with the
     transition off so the answer is the settled position, not a frame of it. */
  railKey.style.transition = "none";
  railKey.style.visibility = "hidden";
  railKey.dataset.entering = "false";
  void railKey.offsetWidth;
  const to = railKey.getBoundingClientRect();
  railKey.dataset.entering = "true";
  void railKey.offsetWidth;
  railKey.style.transition = "";

  const from = fromKey.getBoundingClientRect();
  const ghost = mintGhost(fromKey);
  ghost.style.cssText =
    "position:fixed;margin:0;z-index:9999;pointer-events:none;" +
    `left:${from.left}px;top:${from.top}px;` +
    `width:${from.width}px;height:${from.height}px;max-width:none;` +
    "transition:transform 420ms var(--ease), width 420ms var(--ease);";

  /* The gap opens now, over the same 420ms the copy spends travelling. */
  railKey.dataset.entering = "false";
  host.appendChild(ghost);

  let kicked = false;
  const kick = () => {
    if (kicked) return;
    kicked = true;
    ghost.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px)`;
    ghost.style.width = `${to.width}px`;
  };
  requestAnimationFrame(kick);
  window.setTimeout(kick, 24);

  /*
   * Landing is idempotent and reachable three ways: the tween finishing, the
   * clock saying it must have, or the tab hiding — a hidden tab's timers can
   * be throttled far past the flight, and a frozen tab's never come at all,
   * which is how a ghost was once found still hanging in the air minutes
   * later. The rail key is re-queried at landing time: React may have
   * replaced the node mid-flight, and the seat that must become visible is
   * whichever element wears the numeral now.
   */
  const no = railKey.dataset.no;
  let landed = false;
  const land = () => {
    if (landed) return;
    landed = true;
    document.removeEventListener("visibilitychange", onHide);
    ghost.remove();
    const seat =
      (host instanceof ShadowRoot || host instanceof HTMLElement
        ? host.querySelector<HTMLElement>(
            `.pin-versions .pin-key[data-no="${no}"]`,
          )
        : null) ?? railKey;
    landRailKey(seat, done);
  };
  const onHide = () => {
    if (document.visibilityState !== "visible") land();
  };
  ghost.addEventListener("transitionend", land);
  window.setTimeout(land, FLIGHT_MS);
  document.addEventListener("visibilitychange", onHide);
}

/* ------------------------------------------------------------------- layer */

type RailId = "main" | string;

interface DragKey {
  kind: "key";
  version: PinVersion;
  from: RailId;
  ghost: HTMLElement;
  dx: number;
  dy: number;
  slotIn: HTMLElement | null;
}

interface DragRail {
  kind: "rail";
  from: RailId;
  carrying: PinVersion[];
  el: HTMLElement;
  restorePointer: string;
  dx: number;
  dy: number;
  moved: boolean;
  at: { x: number; y: number } | null;
  slotIn: HTMLElement | null;
}

interface DragCapture {
  kind: "capture";
  capture: Capture;
  wrap: HTMLElement;
  railEl: HTMLElement | null;
  dx: number;
  dy: number;
  pos: { x: number; y: number };
  railPos: { x: number; y: number } | null;
}

type Drag = DragKey | DragRail | DragCapture;

export interface VersionLayerProps {
  board: Board;
  pin: Pin;
  /** The live element's box, for seating the main rail. */
  liveRect: DOMRect | null;
  /** Whether the selection chrome is up at all — Escape and deselect hide
      the rail and every capture with it. */
  visible: boolean;
  /**
   * Whether minting can be honoured (needs a git tree). Restore is not
   * gated on this: a visible key is pressable even when health timed out.
   */
  versionsOk: boolean;
  /**
   * The open chapter. Keys stamped with an earlier head were absorbed by a
   * commit — their patches describe a tree that no longer exists — so they
   * leave the rail, the captures, and the chord. Null tolerates old data
   * and a health probe that has not come back: everything stays visible.
   */
  projectHead?: string | null;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  /** The composer steps down to clear a rail dropped onto it. */
  onScoot: (px: number) => void;
  /** The main rail's seat from the placement module. Null = no room, no rail. */
  mainRail: { x: number; y: number; seat: string } | null;
  /** Where the box actually renders, for capture occupancy and drag seam math. */
  boxRect: Box | null;
  /** Reports the rail's rendered size each pass — its width changes with key count. */
  onRailSize: (size: { width: number; height: number } | null) => void;
}

/** The version's picture, from storage — falls back to the pin's own shot. */
function useVersionShot(pinId: string, version: PinVersion | null): string | null {
  const [src, setSrc] = useState<string | null>(null);
  const key = version?.screenshotKey ?? null;
  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    const keys = [key, `shot:${pinId}`].filter((k): k is string => k !== null);
    void chrome.storage.local.get(keys).then((bag) => {
      if (cancelled) return;
      setSrc((key && (bag[key] as string | undefined)) ?? (bag[`shot:${pinId}`] as string) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [pinId, key]);
  return src;
}

function sortByNo(list: PinVersion[]): PinVersion[] {
  return [...list].sort((a, b) => a.no - b.no);
}

export function VersionLayer({
  board,
  pin,
  liveRect,
  visible,
  versionsOk: _versionsOk,
  projectHead = null,
  busy,
  onBusy,
  onScoot,
  mainRail,
  boxRect,
  onRailSize,
}: VersionLayerProps) {
  /*
   * Only the open chapter's keys exist here. A stale key filtered at the
   * top vanishes everywhere at once — rail, captures, ⌥N — because every
   * lookup below starts from this list.
   */
  const versions = useMemo(
    () => (pin.versions ?? []).filter((v) => versionInChapter(v, projectHead)),
    [pin.versions, projectHead],
  );
  const captures = useMemo(
    () =>
      (board.captures ?? []).filter(
        (cap) => cap.pinId === pin.id && cap.keys.some((k) => versions.some((v) => v.no === k)),
      ),
    [board.captures, pin.id, versions],
  );

  /*
   * The partition. Every key lives in exactly one rail: captures hold what
   * they hold, the main rail is the remainder.
   */
  const held = useMemo(() => new Set(captures.flatMap((cap) => cap.keys)), [captures]);
  const mainKeys = useMemo(
    () => sortByNo(versions.filter((v) => !held.has(v.no))),
    [versions, held],
  );
  const homeOf = useCallback(
    (no: number): RailId => captures.find((cap) => cap.keys.includes(no))?.id ?? "main",
    [captures],
  );

  const layerRef = useRef<HTMLDivElement>(null);
  const mainRailRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** ⌥ held — the rail's mod glyph inks, saying the chord is armed. */
  const [armed, setArmed] = useState(false);
  /** The key still in the air from the chat row; collapsed until it lands. */
  const [enteringNo, setEnteringNo] = useState<number | null>(null);
  const seenVersions = useRef<Set<string>>(new Set());
  const enterHold = useRef<number | undefined>(undefined);
  const shotTried = useRef<Set<string>>(new Set());

  const hasTake = versions.some((v) => v.messageId !== null);
  /* Original is stored at Send so the baseline is pre-change, but the rail
     stays hidden until a take exists — key 1 seats when the first option
     lands, then key 2 flies onto it. */
  const showMain = visible && hasTake && liveRect !== null;

  /* ------------------------------------------------------------ helpers */

  /* All three read only a ref, so they are stable for the component's life.
     Memoized so the drag callbacks below can depend on them honestly instead
     of closing over a new function every render. */
  const root = useCallback(
    () => (layerRef.current?.getRootNode() ?? document) as ShadowRoot | Document,
    [],
  );

  const overlayEl = useCallback(
    () => layerRef.current?.closest(".pin-overlay") ?? document.body,
    [],
  );

  const railUnder = useCallback(
    (ev: PointerEvent): HTMLElement | null => {
      const el = root().elementFromPoint?.(ev.clientX, ev.clientY) ?? null;
      return (el?.closest(".pin-versions") as HTMLElement | null) ?? null;
    },
    [root],
  );

  const clearSlots = useCallback(() => {
    root().querySelectorAll?.(".pin-key--slot").forEach((n) => n.remove());
  }, [root]);

  /*
   * Opened in the seat the key would actually take, found by number, so the
   * rail shows where it is going and not merely that it will take it. One
   * placeholder per key on its way in — a whole rail dropping in opens one
   * per key it carries, which a ring around the pill could never say.
   */
  const openSlots = useCallback(
    (railEl: HTMLElement, incoming: PinVersion[]) => {
      clearSlots();
      incoming.forEach((o) => {
        const slot = document.createElement("span");
        slot.className = "pin-key pin-key--slot";
        let after: HTMLElement | null = null;
        railEl.querySelectorAll<HTMLElement>(".pin-key").forEach((k) => {
          if (after || !k.dataset.no) return;
          if (Number(k.dataset.no) > o.no) after = k;
        });
        railEl.insertBefore(slot, after);
        /* Grown rather than popped, on the same transition every key uses. */
        slot.dataset.entering = "true";
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            slot.dataset.entering = "false";
          });
        });
        window.setTimeout(() => {
          slot.dataset.entering = "false";
        }, 60);
      });
    },
    [clearSlots],
  );

  /* Whatever happens, no ghost survives the gesture that made it. */
  const sweepGhosts = useCallback(() => {
    clearSlots();
    root()
      .querySelectorAll?.(".pin-key--ghost")
      .forEach((g) => g.remove());
    root()
      .querySelectorAll?.('.pin-key[data-dragging="true"]')
      .forEach((k) => {
        (k as HTMLElement).dataset.dragging = "false";
      });
  }, [clearSlots, root]);

  /* ------------------------------------------------------------- actions */

  const saveCaptures = useCallback(
    (next: Capture[]) => {
      void send("capture/save", { boardId: board.id, captures: next }).catch(() => {});
    },
    [board.id],
  );

  const restore = useCallback(
    (no: number) => {
      if (busy || pin.currentVersionNo === no) return;
      onBusy(true);
      void send("version/restore", { pinId: pin.id, no })
        .catch((err) => {
          console.error("[pinnables] restore failed", err);
          const message = err instanceof Error && err.message.trim() ? err.message : "Couldn’t restore that version.";
          root().dispatchEvent(
            new CustomEvent("pin:restore-failed", {
              bubbles: true,
              composed: true,
              detail: { message },
            }),
          );
        })
        .finally(() => onBusy(false));
    },
    [busy, pin.currentVersionNo, pin.id, onBusy, root],
  );

  /** What a rail shows after this key leaves it, and who answers live. */
  const detachFromMain = useCallback(
    (o: PinVersion) => {
      if (pin.currentVersionNo !== o.no) return;
      /*
       * The one before it, or the one after if it was first — read before
       * the key has moved, so the row it steps back through is the row you
       * saw. The live component is the expensive thing here: falling back is
       * a real restore, files and all.
       */
      const row = mainKeys;
      const i = row.findIndex((x) => x.no === o.no);
      const heir = row[i - 1] ?? row[i + 1];
      if (heir) restore(heir.no);
    },
    [pin.currentVersionNo, mainKeys, restore],
  );

  /** Lay a carried key down as a fresh capture where it was dropped. */
  const layDown = useCallback(
    (o: PinVersion, from: RailId, x: number, y: number) => {
      let next = captures;
      if (from !== "main") {
        next = next
          .map((cap) =>
            cap.id === from ? { ...cap, keys: cap.keys.filter((k) => k !== o.no) } : cap,
          )
          .filter((cap) => cap.keys.length > 0)
          .map((cap) =>
            cap.keys.includes(cap.current) ? cap : { ...cap, current: sortByNo(cap.keys.map((k) => versions.find((v) => v.no === k)!).filter(Boolean))[0]?.no ?? cap.keys[0] },
          );
      } else {
        detachFromMain(o);
      }
      /*
       * The key is what you were carrying, so the key is what lands under
       * the pointer. The picture attaches above it — anchoring the card's
       * corner to the cursor instead put a full-size card wherever a 19px
       * key had been, which reads as the drop having missed.
       */
      const lift = (pin.elementSize?.height || 200) + 8;
      saveCaptures([
        ...next,
        {
          id: `cap-${Date.now().toString(36)}`,
          pinId: pin.id,
          keys: [o.no],
          current: o.no,
          pos: { x: Math.max(4, x), y: Math.max(4, y - lift) },
          railPos: null,
        },
      ]);
    },
    [captures, versions, detachFromMain, saveCaptures, pin.id, pin.elementSize],
  );

  /** Move one key between rails. Coming home is putting it away, not choosing it. */
  const moveKey = useCallback(
    (o: PinVersion, from: RailId, to: RailId) => {
      let next = captures;
      if (from !== "main") {
        next = next
          .map((cap) =>
            cap.id === from ? { ...cap, keys: cap.keys.filter((k) => k !== o.no) } : cap,
          )
          .filter((cap) => cap.keys.length > 0);
      } else {
        detachFromMain(o);
      }
      if (to !== "main") {
        next = next.map((cap) =>
          cap.id === to && !cap.keys.includes(o.no)
            ? { ...cap, keys: [...cap.keys, o.no], current: o.no }
            : cap,
        );
      }
      /* Emptied-by-departure captures fix their lit key server-side too. */
      next = next.map((cap) =>
        cap.keys.includes(cap.current) ? cap : { ...cap, current: cap.keys[0] },
      );
      saveCaptures(next);
    },
    [captures, detachFromMain, saveCaptures],
  );

  /*
   * Merging always deletes a secondary rail, whichever way it was dragged.
   * The main rail is the remainder, so keys returning to it need no move —
   * the secondary simply ceases to hold them. The target keeps the version
   * it was already showing, because the target is the thing that stays.
   */
  const absorb = useCallback(
    (sourceId: string, targetId: RailId) => {
      const source = captures.find((cap) => cap.id === sourceId);
      if (!source) return;
      let next = captures.filter((cap) => cap.id !== sourceId);
      if (targetId !== "main") {
        next = next.map((cap) =>
          cap.id === targetId
            ? {
                ...cap,
                keys: [...cap.keys, ...source.keys.filter((k) => !cap.keys.includes(k))],
              }
            : cap,
        );
      }
      saveCaptures(next);
    },
    [captures, saveCaptures],
  );

  /* -------------------------------------------------------------- drags */

  const keyDown = useCallback(
    (e: React.PointerEvent, o: PinVersion, railId: RailId, el: HTMLElement) => {
      if (e.button !== 0 || busy) return;
      /*
       * Any key may be set down, the lit one included — the live component
       * just falls back to its neighbour. The only thing held back is the
       * main rail's last key: the files are always in some state, so the
       * rail that names that state can never be empty. A capture has no such
       * duty and may be emptied, which is how it gets dismissed.
       */
      const pinned = railId === "main" && mainKeys.length <= 1;
      const sx = e.clientX;
      const sy = e.clientY;
      let started = false;
      e.preventDefault();

      /*
       * On the window, not on the key. A drop re-renders every rail, so the
       * button these listeners were attached to is gone by the time the
       * pointer comes up — and with it the only code that removes the ghost.
       * That is what left a numeral stranded on the page with no rail behind
       * it.
       */
      const move = (ev: PointerEvent) => {
        if (pinned) return;
        if (!started) {
          if (Math.abs(ev.clientX - sx) < DRAG_THRESHOLD && Math.abs(ev.clientY - sy) < DRAG_THRESHOLD) return;
          started = true;
          const box = el.getBoundingClientRect();
          const ghost = el.cloneNode(true) as HTMLElement;
          ghost.className = "pin-key pin-key--ghost";
          ghost.removeAttribute("data-no");
          ghost.dataset.on = "true";
          ghost.setAttribute("aria-hidden", "true");
          ghost.style.width = `${box.width}px`;
          ghost.style.height = `${box.height}px`;
          ghost.style.maxWidth = "none";
          overlayEl().appendChild(ghost);
          el.dataset.dragging = "true";
          drag.current = {
            kind: "key",
            version: o,
            from: railId,
            ghost,
            dx: ev.clientX - box.left,
            dy: ev.clientY - box.top,
            slotIn: null,
          };
        }
        const d = drag.current;
        if (!d || d.kind !== "key") return;
        d.ghost.style.left = `${ev.clientX - d.dx}px`;
        d.ghost.style.top = `${ev.clientY - d.dy}px`;
        const over = railUnder(ev);
        const target = over && over.dataset.rail !== d.from ? over : null;
        if (target !== d.slotIn) {
          d.slotIn = target;
          if (target) openSlots(target, [o]);
          else clearSlots();
        }
      };
      const done = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
      };
      const up = (ev: PointerEvent) => {
        done();
        if (!started) {
          /* A click, not a carry: the rail changes what it shows. */
          if (railId === "main") restore(o.no);
          else {
            const next = captures.map((cap) =>
              cap.id === railId ? { ...cap, current: o.no } : cap,
            );
            saveCaptures(next);
          }
          return;
        }
        const d = drag.current;
        drag.current = null;
        if (!d || d.kind !== "key") {
          sweepGhosts();
          return;
        }
        d.ghost.remove();
        const over = railUnder(ev);
        sweepGhosts();
        const to = over ? (over.dataset.rail as RailId) : null;
        if (to === d.from) return;
        if (to) moveKey(o, d.from, to);
        else layDown(o, d.from, ev.clientX - d.dx, ev.clientY - d.dy);
      };
      /*
       * Cancel is the browser taking the gesture away — a scroll claiming
       * it, the window losing focus. Nothing was decided, so nothing is
       * committed: the key goes back where it came from.
       */
      const cancel = () => {
        done();
        drag.current = null;
        sweepGhosts();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
    },
    [busy, mainKeys, captures, restore, saveCaptures, moveKey, layDown, openSlots, clearSlots, sweepGhosts, railUnder, overlayEl],
  );

  /*
   * Carrying a rail rather than a key. Dropped on another rail the two
   * combine; dropped anywhere else the rail simply moves. The primary can
   * never be absorbed, so dragging it onto a secondary reverses the merge
   * and brings that capture home instead — the gesture always resolves
   * toward the rail that cannot disappear.
   */
  const railDown = useCallback(
    (e: React.PointerEvent, railId: RailId, capture: Capture | null) => {
      if (e.button !== 0 || busy) return;
      e.preventDefault();
      e.stopPropagation();
      const railEl =
        railId === "main"
          ? mainRailRef.current
          : ((root().querySelector?.(`.pin-versions[data-rail="${railId}"]`) as HTMLElement | null) ?? null);
      if (!railEl) return;
      const box = railEl.getBoundingClientRect();
      const cargo =
        railId === "main"
          ? mainKeys
          : sortByNo((capture?.keys ?? []).map((k) => versions.find((v) => v.no === k)!).filter(Boolean));

      /*
       * The thing being carried travels under the cursor, so it is the first
       * thing elementFromPoint finds — and the rail you are aiming at is
       * never seen. Made transparent to hit-testing for the length of the
       * drag, the way the key's ghost already is.
       */
      const restorePointer = railEl.style.pointerEvents;
      railEl.style.pointerEvents = "none";
      railEl.dataset.dragging = "true";

      const d: DragRail = {
        kind: "rail",
        from: railId,
        carrying: cargo,
        el: railEl,
        restorePointer,
        dx: e.clientX - box.left,
        dy: e.clientY - box.top,
        moved: false,
        at: null,
        slotIn: null,
      };
      drag.current = d;

      const move = (ev: PointerEvent) => {
        d.moved = true;
        const over = railUnder(ev);
        const target = over && over.dataset.rail !== railId ? over : null;
        /* One placeholder per key on its way in, each in its own seat. */
        if (target !== d.slotIn) {
          d.slotIn = target;
          if (target) openSlots(target, cargo);
          else clearSlots();
        }
        /* The rail moves on its own. It is not welded to its card. */
        d.at = { x: ev.clientX - d.dx, y: ev.clientY - d.dy };
        railEl.style.left = `${d.at.x}px`;
        railEl.style.top = `${d.at.y}px`;
        railEl.dataset.placed = "moved";
        if (railId === "main" && boxRect && liveRect && d.at) {
          onScoot(
            composerScoot(
              { x: d.at.x, y: d.at.y, width: railEl.offsetWidth, height: railEl.offsetHeight },
              { x: liveRect.x, y: liveRect.y, width: liveRect.width, height: liveRect.height },
              boxRect,
            ),
          );
        }
      };
      const finish = (ev: PointerEvent, commit: boolean) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancelled);
        /* Read the drop while the carried rail is still transparent.
           Restoring first put it back under the cursor and it answered for
           itself. */
        const over = commit && d.moved ? railUnder(ev) : null;
        railEl.style.pointerEvents = d.restorePointer;
        railEl.dataset.dragging = "false";
        drag.current = null;
        clearSlots();
        onScoot(0);

        if (!commit || !d.moved) return;
        const to = over ? (over.dataset.rail as RailId) : null;
        if (to && to !== railId) {
          /* A merge — position never changes hands, only keys do. */
          if (railId === "main") absorb(to, "main");
          else absorb(railId, to);
          return;
        }
        /* A move. The main rail's seat persists on the pin; a capture's on
           the board. */
        if (railId === "main") {
          if (d.at && liveRect) {
            void send("pin/update", {
              pinId: pin.id,
              patch: { railPos: { x: d.at.x - liveRect.x, y: d.at.y - liveRect.y } },
            }).catch(() => {});
          }
        } else if (capture && d.at) {
          saveCaptures(
            captures.map((cap) => (cap.id === capture.id ? { ...cap, railPos: d.at } : cap)),
          );
        }
      };
      const up = (ev: PointerEvent) => finish(ev, true);
      const cancelled = (ev: PointerEvent) => finish(ev, false);
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancelled);
    },
    [busy, mainKeys, versions, captures, absorb, saveCaptures, openSlots, clearSlots, pin.id, liveRect, boxRect, onScoot, railUnder, root],
  );

  /* The card only ever moves the capture. Dropping one next to another can
     never swallow it, because merging is the rail's gesture, not the card's. */
  const captureDown = useCallback(
    (e: React.PointerEvent, capture: Capture, wrap: HTMLElement) => {
      if (e.button !== 0) return;
      const target = e.target as Element;
      if (target.closest(".pin-key, .pin-versions")) return;
      e.preventDefault();
      e.stopPropagation();
      const railEl =
        (root().querySelector?.(`.pin-versions[data-rail="${capture.id}"]`) as HTMLElement | null) ??
        null;
      const d: DragCapture = {
        kind: "capture",
        capture,
        wrap,
        railEl,
        dx: e.clientX - capture.pos.x,
        dy: e.clientY - capture.pos.y,
        pos: capture.pos,
        railPos: capture.railPos,
      };
      drag.current = d;
      wrap.dataset.moving = "true";

      const move = (ev: PointerEvent) => {
        const was = d.pos;
        d.pos = { x: Math.max(4, ev.clientX - d.dx), y: Math.max(4, ev.clientY - d.dy) };
        wrap.style.left = `${d.pos.x}px`;
        wrap.style.top = `${d.pos.y}px`;
        /*
         * The rail goes where the card goes. One that is still auto-seated
         * finds its own way there, and one that was placed by hand keeps the
         * offset it was given — either way the pair travels together,
         * because a version and the key that names it are one object.
         */
        if (d.railPos) {
          d.railPos = {
            x: d.railPos.x + (d.pos.x - was.x),
            y: d.railPos.y + (d.pos.y - was.y),
          };
          if (d.railEl) {
            d.railEl.style.left = `${d.railPos.x}px`;
            d.railEl.style.top = `${d.railPos.y}px`;
          }
        } else if (d.railEl) {
          const seat = seatRail(
            { width: d.railEl.offsetWidth, height: d.railEl.offsetHeight },
            { x: d.pos.x, y: d.pos.y, width: wrap.offsetWidth, height: wrap.offsetHeight },
            null,
            null,
            { width: window.innerWidth, height: window.innerHeight },
          );
          d.railEl.style.left = `${seat.x}px`;
          d.railEl.style.top = `${seat.y}px`;
          d.railEl.dataset.placed = seat.placed;
        }
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        wrap.dataset.moving = "false";
        drag.current = null;
        saveCaptures(
          captures.map((cap) =>
            cap.id === capture.id ? { ...cap, pos: d.pos, railPos: d.railPos } : cap,
          ),
        );
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [captures, saveCaptures, root],
  );

  /* ------------------------------------------------------------ keyboard */

  const applyVersion = useCallback(
    (no: number) => {
      const hit = versions.find((v) => v.no === no);
      if (!hit || busy) return false;
      const home = homeOf(hit.no);
      if (home === "main") restore(hit.no);
      else {
        saveCaptures(
          captures.map((cap) => (cap.id === home ? { ...cap, current: hit.no } : cap)),
        );
      }
      return true;
    },
    [versions, busy, homeOf, restore, captures, saveCaptures],
  );

  useEffect(() => {
    if (versions.length === 0) {
      setArmed(false);
      return;
    }
    const down = (e: KeyboardEvent) => {
      if (e.key === "Alt") setArmed(true);
      const want = versionJumpDigit(e);
      if (want !== null) {
        e.preventDefault();
        e.stopPropagation();
        applyVersion(want);
        return;
      }
      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.isComposing &&
        !busy &&
        arrowsShouldStepVersions(e)
      ) {
        const nos = mainKeys.map((v) => v.no);
        const next = stepVersionNo(pin.currentVersionNo, nos, e.key === "ArrowRight" ? 1 : -1);
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        applyVersion(next);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Alt") setArmed(false);
    };
    const blur = () => setArmed(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
    };
  }, [versions.length, busy, applyVersion, mainKeys, pin.currentVersionNo]);

  /* ------------------------------------------------- arrival choreography */

  /*
   * A fresh key stays collapsed while its chat row flashes Done and the
   * copy flies over — the rail must not already show what is still in the
   * air. The dialog's flight ends by dispatching pin:key-landed; the timer
   * is the backstop for a flight that never happens (dialog closed).
   */
  useEffect(() => {
    const fresh = versions.filter(
      (v) => v.messageId !== null && !seenVersions.current.has(`${v.no}:${v.messageId}`),
    );
    versions.forEach((v) => seenVersions.current.add(`${v.no}:${v.messageId}`));
    if (fresh.length === 0) return;
    const newest = fresh[fresh.length - 1];
    /* Only choreograph a key minted moments ago — a board loaded cold shows
       its keys settled, not arriving. A hidden tab shows them settled too:
       it cannot paint the flight, and its throttled timers once stranded a
       key collapsed for as long as the tab stayed away. */
    if (Date.now() - Date.parse(newest.at) > 10_000) return;
    if (document.visibilityState !== "visible") return;
    setEnteringNo(newest.no);
    /*
     * The hold ends when the flight lands or when this backstop fires. It
     * lives in a ref, not an effect cleanup: every board echo re-runs this
     * effect (the versions array is fresh each write), and a cleanup would
     * cancel the pending backstop while the early return above declines to
     * arm a new one — leaving the key collapsed forever.
     */
    window.clearTimeout(enterHold.current);
    enterHold.current = window.setTimeout(() => setEnteringNo(null), ENTER_HOLD_MS);
  }, [versions]);

  useEffect(() => () => window.clearTimeout(enterHold.current), []);

  useEffect(() => {
    const node = layerRef.current?.getRootNode();
    if (!node) return;
    const landed = () => setEnteringNo(null);
    node.addEventListener("pin:key-landed", landed);
    return () => node.removeEventListener("pin:key-landed", landed);
  }, []);

  /* --------------------------------------------------------------- shots */

  /*
   * Photograph the state the element is wearing right now, once, when its
   * version lacks a picture. Delayed so the dev server's reload lands
   * first; passwords and redacted parts are covered, as in every other shot.
   */
  useEffect(() => {
    if (!visible || !liveRect || document.visibilityState !== "visible") return;
    const current = versions.find((v) => v.no === pin.currentVersionNo);
    if (!current || current.screenshotKey !== null) return;
    const tag = `${pin.id}:${current.no}:${current.messageId}`;
    if (shotTried.current.has(tag)) return;
    shotTried.current.add(tag);
    const timer = window.setTimeout(() => {
      const live = liveRect;
      const rect = { x: live.x, y: live.y, width: live.width, height: live.height };
      const uncover = coverSensitive();
      // Two frames, so the covers are painted before the shot.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          void send("version/shot", {
            pinId: pin.id,
            no: current.no,
            rect,
            devicePixelRatio: window.devicePixelRatio,
          })
            .catch(() => {})
            .finally(uncover);
        }),
      );
    }, 700);
    return () => window.clearTimeout(timer);
  }, [visible, liveRect, versions, pin.currentVersionNo, pin.id]);

  /* ----------------------------------------------------------- placement */

  /* The rail's width changes as keys arrive and leave, so it reports every
     pass — the overlay feeds the real size back into the placement module. */
  useLayoutEffect(() => {
    const el = mainRailRef.current;
    if (!showMain || !el) {
      onRailSize(null);
      return;
    }
    const next = { width: el.offsetWidth || 140, height: el.offsetHeight || 27 };
    onRailSize(next);
  }, [showMain, mainKeys.length, enteringNo, onRailSize]);

  useEffect(() => {
    if (!showMain) onScoot(0);
  }, [showMain, onScoot]);

  /* ------------------------------------------------------------- render */

  if (!visible || !hasTake) return null;

  const lit = pin.currentVersionNo;

  const renderKeys = (keys: PinVersion[], railId: RailId, litNo: number | null) =>
    keys.map((o) => (
      <button
        key={o.no}
        type="button"
        className="pin-key"
        data-no={o.no}
        data-on={litNo === o.no ? "true" : "false"}
        data-entering={railId === "main" && enteringNo === o.no ? "true" : undefined}
        style={railId === "main" && enteringNo === o.no ? { visibility: "hidden" } : undefined}
        aria-pressed={litNo === o.no}
        aria-label={`Version ${o.no}, ${o.label}`}
        onPointerDown={(e) => keyDown(e, o, railId, e.currentTarget)}
      >
        <span className="pin-key__num">{o.no}</span>
        <span className="pin-tip">{o.label}</span>
      </button>
    ));

  const grip = (railId: RailId, capture: Capture | null) => (
    <span
      className="pin-versions__grip"
      title={railId === "main" ? "Drag to move the rail" : "Drag to move this version"}
      onPointerDown={(e) => railDown(e, railId, capture)}
    >
      <GripIcon size={15} />
    </span>
  );

  /* What a capture's rail must clear: the box and the main rail, wherever
     either actually renders. A capture gets no guaranteed seat of its own —
     it is placed by hand, so a crowded one is moved by hand. */
  const mainRailBox: RailBox | null = mainRail
    ? {
        x: mainRail.x,
        y: mainRail.y,
        width: mainRailRef.current?.offsetWidth || 140,
        height: mainRailRef.current?.offsetHeight || 27,
      }
    : null;
  const occupied: RailBox[] = [boxRect, mainRailBox].filter((b): b is RailBox => b !== null);

  return (
    <div ref={layerRef} style={{ display: "contents" }}>
      {showMain && (
        <div
          ref={mainRailRef}
          className="pin-versions"
          data-rail="main"
          data-armed={armed ? "true" : "false"}
          data-busy={busy ? "true" : "false"}
          data-placed={mainRail?.seat ?? "unseated"}
          role="group"
          aria-label="Versions"
          style={mainRail ? { left: mainRail.x, top: mainRail.y } : { left: -9999, top: -9999 }}
        >
          {grip("main", null)}
          <span className="pin-versions__mod" title="hold ⌥ and press a number to jump">
            ⌥
          </span>
          {renderKeys(mainKeys, "main", lit)}
        </div>
      )}
      {visible &&
        captures.map((cap) => (
          <CaptureCard
            key={cap.id}
            capture={cap}
            pin={pin}
            versions={versions}
            armed={armed}
            grip={grip}
            renderKeys={renderKeys}
            onPointerDown={captureDown}
            occupied={occupied}
          />
        ))}
    </div>
  );
}

/* ----------------------------------------------------------- the capture */

/**
 * A version set down beside the component.
 *
 * No identity plate and no composer: it sits next to the thing it came from,
 * so its name would only repeat what you can already see. The rail under it
 * is the whole of what it needs to say — which is also what distinguishes it
 * at a glance from the live component.
 */
function CaptureCard({
  capture,
  pin,
  versions,
  armed,
  grip,
  renderKeys,
  onPointerDown,
  occupied,
}: {
  capture: Capture;
  pin: Pin;
  versions: PinVersion[];
  armed: boolean;
  grip: (railId: string, capture: Capture) => React.ReactNode;
  renderKeys: (keys: PinVersion[], railId: string, litNo: number | null) => React.ReactNode;
  onPointerDown: (e: React.PointerEvent, capture: Capture, wrap: HTMLElement) => void;
  occupied: RailBox[];
}) {
  const shown = versions.find((v) => v.no === capture.current) ?? null;
  const src = useVersionShot(pin.id, shown);
  const wrapRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const [seat, setSeat] = useState<{ x: number; y: number; placed: string } | null>(null);

  const keys = sortByNo(
    capture.keys
      .map((k) => versions.find((v) => v.no === k))
      .filter((v): v is PinVersion => v !== undefined),
  );

  /* Seated by the same routine as the main rail, from its own card. */
  useLayoutEffect(() => {
    const railEl = railRef.current;
    const wrap = wrapRef.current;
    if (!railEl || !wrap) return;
    const box = wrap.getBoundingClientRect();
    const placed = seatRail(
      { width: railEl.offsetWidth || 100, height: railEl.offsetHeight || 27 },
      { x: box.x, y: box.y, width: box.width, height: box.height },
      null,
      capture.railPos,
      { width: window.innerWidth, height: window.innerHeight },
      occupied,
    );
    setSeat((prev) =>
      prev && prev.x === placed.x && prev.y === placed.y ? prev : placed,
    );
  }, [capture.pos.x, capture.pos.y, capture.railPos, keys.length, src, occupied]);

  /*
   * Life size, like the pin card: the stored PNG is device pixels, the
   * element was CSS pixels, and the capture should be the size of the thing
   * it pictures.
   */
  const width = pin.elementSize?.width || undefined;
  const radius = pin.computedStyles?.["border-radius"];

  return (
    <>
      <div
        ref={wrapRef}
        className="pin-capture"
        data-cap={capture.id}
        style={{ left: capture.pos.x, top: capture.pos.y }}
        onPointerDown={(e) => wrapRef.current && onPointerDown(e, capture, wrapRef.current)}
      >
        {src ? (
          <img
            src={src}
            alt={shown ? `Version ${shown.no}, ${shown.label}` : "A set-down version"}
            style={{ width, borderRadius: radius, display: "block" }}
            draggable={false}
          />
        ) : (
          <div
            className="pin-capture__blank"
            style={{ width: width ?? 200, height: pin.elementSize?.height || 120, borderRadius: radius }}
          />
        )}
      </div>
      <div
        ref={railRef}
        className="pin-versions pin-versions--own"
        data-rail={capture.id}
        data-armed={armed ? "true" : "false"}
        data-placed={seat?.placed ?? "card-right"}
        role="group"
        aria-label="Versions set down beside the component"
        style={{ left: seat?.x ?? -9999, top: seat?.y ?? -9999 }}
      >
        {grip(capture.id, capture)}
        <span className="pin-versions__mod" title="hold ⌥ and press a number to jump">
          ⌥
        </span>
        {renderKeys(keys, capture.id, capture.current)}
      </div>
    </>
  );
}
