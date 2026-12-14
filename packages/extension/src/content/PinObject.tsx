import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { pinLabel, sourceLabel, type Board, type Pin } from "@pinnables/shared";
import { CopiesTag } from "../ui/CopiesTag";
import { CloseIcon, LinkIcon } from "../ui/icons";
import { defaultEdgeFor, nearestEdge, type AnchorEdge } from "../ui/theme";
import { Composer } from "./Composer";
import type { FloatPosition } from "./Overlay";
import {
  clampFloatingPosition,
  placeCapturedFrame,
  type OverlayFootprint,
} from "./overlay-geometry";

export type { AnchorEdge };

/** Scale every absolute corner length while preserving shorthand/ellipse form. */
export function scaleBorderRadius(value: string, scale: number): string {
  if (!Number.isFinite(scale) || scale === 1) return value;
  return value.replace(/(-?\d*\.?\d+)px/g, (_token, number: string) => {
    const next = Math.round(Number.parseFloat(number) * scale * 1_000) / 1_000;
    return `${next}px`;
  });
}

/** Include absolutely positioned chrome that does not contribute to layout. */
function visualFootprint(node: HTMLElement): OverlayFootprint {
  const root = node.getBoundingClientRect();
  let left = 0;
  let top = 0;
  let right = root.width;
  let bottom = root.height;

  node.querySelectorAll<HTMLElement>(".pin-object__label").forEach((child) => {
    const rect = child.getBoundingClientRect();
    left = Math.min(left, rect.left - root.left);
    top = Math.min(top, rect.top - root.top);
    right = Math.max(right, rect.right - root.left);
    bottom = Math.max(bottom, rect.bottom - root.top);
  });
  return { left, top, right, bottom };
}

interface PinObjectProps {
  pin: Pin;
  board: Board;
  position: FloatPosition;
  pulse: boolean;
  selected: boolean;
  /**
   * True only for a lone selection. Two or more and the composer detaches to
   * float beneath the group instead — docking it under one card of several
   * implies that card is the subject, when the prompt applies to all of them.
   */
  primary: boolean;
  selectionCount: number;
  connecting: boolean;
  /** Direction cue shown only on the pin where the connector drag began. */
  connectionRole?: "source";
  /**
   * Set when this capture's component lives on another page. The chip names the
   * honest limitation and pressing it goes where the original is. `live` is
   * false for a page you do not own, where the limitation is permanent rather
   * than a matter of being on the wrong route.
   */
  awayRoute?: { where: string; live: boolean; onOpen: () => void };
  onSelect: (additive: boolean) => void;
  /** Live, per frame — state only, never storage. */
  onMove: (position: FloatPosition) => void;
  /** Once, on release. This is the one that writes to disk. */
  onMoveEnd: (position: FloatPosition) => void;
  onDismiss: () => void;
  onCommit: (text: string) => Promise<void>;
  onRelate: () => void;
  onAnchorDown: (pinId: string, edge: AnchorEdge, event: React.PointerEvent) => void;
  onAnchorKeyboardActivate: (pinId: string, edge: AnchorEdge) => void;
  onAnchorEnter: (pinId: string, edge: AnchorEdge) => void;
  onAnchorLeave: () => void;
}

/**
 * A pinned component, lifted off the page.
 *
 * What floats is the captured *image*, not the live node — cloning a live DOM
 * subtree onto another route means carrying its stylesheets with it, which
 * breaks constantly. So the cursor is `grab` rather than `pointer`: this is an
 * object you move, not UI you click.
 */
export function PinObject({
  pin,
  board,
  position,
  pulse,
  selected,
  primary,
  selectionCount,
  connecting,
  connectionRole,
  awayRoute,
  onSelect,
  onMove,
  onMoveEnd,
  onDismiss,
  onCommit,
  onRelate,
  onAnchorDown,
  onAnchorKeyboardActivate,
  onAnchorEnter,
  onAnchorLeave,
}: PinObjectProps) {
  const [shot, setShot] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [nearEdge, setNearEdge] = useState<AnchorEdge | null>(null);
  const dragging = useRef<{ dx: number; dy: number; at: FloatPosition } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setShot(null);
    void chrome.storage.local.get(`shot:${pin.id}`).then((bag) => {
      if (!cancelled) setShot((bag[`shot:${pin.id}`] as string | undefined) ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [pin.id, pin.updatedAt]);

  const clampPosition = useCallback((candidate: FloatPosition): FloatPosition => {
    const node = ref.current;
    if (!node) return candidate;
    return clampFloatingPosition(candidate, visualFootprint(node), {
      width: window.innerWidth,
      height: window.innerHeight,
    });
  }, []);

  useLayoutEffect(() => {
    const keepReachable = () => {
      const next = clampPosition(position);
      if (next.x === position.x && next.y === position.y) return;
      onMove(next);
      onMoveEnd(next);
    };
    const frame = requestAnimationFrame(keepReachable);
    const observer = new ResizeObserver(keepReachable);
    if (ref.current) observer.observe(ref.current);
    window.addEventListener("resize", keepReachable);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", keepReachable);
    };
  }, [clampPosition, position, selected, onMove, onMoveEnd]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      if ((event.target as Element).closest("[data-no-drag]")) return;
      onSelect(event.metaKey || event.ctrlKey || event.shiftKey);
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      dragging.current = {
        dx: event.clientX - rect.left,
        dy: event.clientY - rect.top,
        at: { x: rect.left, y: rect.top },
      };
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
    },
    [onSelect],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent) => {
      const drag = dragging.current;
      if (drag) {
        const next = clampPosition({
          x: event.clientX - drag.dx,
          y: event.clientY - drag.dy,
        });
        drag.at = next;
        onMove(next);
        return;
      }
      const rect = card.current?.getBoundingClientRect();
      if (rect) setNearEdge(nearestEdge(rect, { x: event.clientX, y: event.clientY }));
    },
    [clampPosition, onMove],
  );

  /**
   * Release ends the drag, and it is the only moment anything is written down.
   * Persisting per frame meant a storage round-trip for every pixel of travel,
   * which is what made a card feel like it was being dragged through treacle.
   *
   * `pointercancel` has to do the same work: the browser fires it instead of
   * `pointerup` when a gesture is taken over — a scroll, a window losing focus —
   * and without it the card stays stuck to the cursor with no button held.
   */
  const endDrag = useCallback(
    (event: React.PointerEvent) => {
      const drag = dragging.current;
      dragging.current = null;
      const target = event.currentTarget as Element;
      if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
      if (drag) onMoveEnd(drag.at);
    },
    [onMoveEnd],
  );

  const relationships = board.relationships.filter((r) => r.sourcePinId === pin.id);
  const targetCount = relationships.reduce((sum, r) => sum + r.targetPinIds.length, 0);
  /*
   * The same name the shelf shows, from the same ladder — component name, then
   * whatever the element could say for itself. It used to be computed here out
   * of `componentName ?? elementText`, which is how a pinned row of logos came
   * to float with no name at all: no build metadata, no text, nothing left.
   */
  const label = pinLabel(pin, board.pins);

  /*
   * The card keeps the element's own corners.
   *
   * The picker already traces them, so a fixed radius here meant the outline you
   * drew and the card you got disagreed — you selected a 4px stat card and were
   * handed a 10px one. What floats is a picture of the component, so it should
   * be that component's shape. Clamped, because an element with a pill radius
   * would turn its card into a lozenge, and region pins fall back since they
   * have no element to borrow from.
   */
  /**
   * Life size, and a radius that agrees with it.
   *
   * A screenshot is cut at device pixels, so on a 2x display a 264px element
   * arrives as a 529px PNG — and an <img> left to itself renders that at 529 CSS
   * px. Every card was drawn at twice the size of the thing it pictured, and
   * `max-width: 336px` then shrank it back by whatever factor happened to fall
   * out of the bitmap's dimensions.
   *
   * That arbitrary factor is what produced the corner gap. It shrank the
   * bitmap's own rounded corner along with everything else, while the clip
   * radius stayed at the captured value — so the clip was looser than the curve
   * the element had actually been cut along, and a crescent of page background
   * survived at each corner.
   *
   * So: render at the captured size, shrink only when it genuinely will not fit,
   * and scale the radius by exactly the same factor. Then the clip and the
   * bitmap agree at every size.
   */
  /*
   * Height decides the scale. Width crops.
   *
   * Scaling to satisfy both caps sounds even-handed and is not: a page heading
   * is 1240 wide and 40 tall, so a 336px width cap shrank it to 27% — text at
   * four pixels — to solve a height problem it never had. Anything wide and
   * short was destroyed to fit a limit it was nowhere near.
   *
   * So the shot is drawn at whatever scale the height cap demands, which for
   * most elements is none at all, and the frame around it clips the overflow.
   * A wide element arrives at life size showing its left-hand portion; a tall
   * one is scaled down whole, which is what it needed anyway.
   */
  /*
   * Actual size, unless it genuinely will not fit. The receipt reads truest
   * standing exactly where — and exactly as large as — the component it
   * pictures, so a seated card covers its element edge to edge instead of
   * shrinking into a thumbnail with the live card poking out beneath. The
   * viewport share is the only cap; the old fixed caps survive as floors so
   * a tiny window never shrinks a card below its former size.
   */
  const viewport =
    typeof window === "undefined"
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight };
  const MAX_SHOT = {
    width: Math.max(420, Math.round(viewport.width * 0.72)),
    height: Math.max(260, Math.round(viewport.height * 0.72)),
  };
  /*
   * The pin is a receipt: the original capture, at its captured size, always.
   *
   * It once tracked the live element's box through relationship previews, and
   * that machinery was the source of every sizing disagreement between the
   * card and the component it pictured. The page is where live changes show;
   * the pin only remembers what was pinned.
   */
  const captured = pin.elementSize;
  const fit =
    captured.width > 0 && captured.height > 0
      ? Math.min(1, MAX_SHOT.height / captured.height)
      : null;
  let boxStyle =
    fit !== null
      ? { width: captured.width * fit, height: captured.height * fit }
      : undefined;
  let shotPlacement =
    boxStyle && captured.width > 0 && captured.height > 0
      ? placeCapturedFrame(captured, boxStyle, pin.screenshotFrame)
      : null;
  /*
   * Never paint paper where no pixels were photographed.
   *
   * A partial screenshotFrame means part of the element was off-screen at
   * capture. Placing the image inside a full-element frame filled the rest
   * with a flat background — the "outer box" of dead space around the pin.
   * Cropping the frame to the photographed region shows only honest pixels;
   * the element's full geometry still lives in `elementSize` for the agent.
   */
  if (shotPlacement?.partial) {
    boxStyle = {
      width: Math.max(1, shotPlacement.width),
      height: Math.max(1, shotPlacement.height),
    };
    shotPlacement = { x: 0, y: 0, ...boxStyle, partial: false };
  }
  const shotStyle: React.CSSProperties | undefined = shotPlacement
    ? { width: shotPlacement.width, height: shotPlacement.height }
    : undefined;
  const cropped = boxStyle !== undefined && boxStyle.width > MAX_SHOT.width;
  const frameStyle = boxStyle
    ? {
        width: Math.min(boxStyle.width, MAX_SHOT.width),
        height: boxStyle.height,
        // Only ever visible behind a still-loading image; every settled state
        // covers the frame with photographed pixels edge to edge.
        background: pin.computedStyles["background-color"] ?? undefined,
      }
    : undefined;

  const radiusValue =
    pin.kind !== "element" ? null : (pin.computedStyles["border-radius"] ?? "0px");
  const firstRadiusPx = radiusValue === null ? 0 : Number.parseFloat(radiusValue) * (fit ?? 1);
  const shape =
    radiusValue === null
      ? undefined
      : ({
          "--pin-card-radius": scaleBorderRadius(radiusValue, fit ?? 1),
          // The label follows the card's corners so the two read as one object,
          // but capped well short of it — past about 8px on a 28px bar the
          // curves eat the ends and crowd the text against them.
          "--pin-label-radius": `${Math.min(Number.isFinite(firstRadiusPx) ? firstRadiusPx : 0, 8)}px`,
        } as React.CSSProperties);

  /**
   * One anchor, on one edge.
   *
   * Anchors are a connection affordance, so they stay hidden until there is
   * something to connect *to*. For a pin on its own page that means another pin:
   * a lone pin there has only its own live element around it, and a wire back
   * onto itself is not a relationship — so dots would offer an action that
   * cannot be completed.
   *
   * A reference card is the opposite case. It is a capture from elsewhere,
   * sitting on a page full of live components precisely so it can be matched to
   * one — dropping the wire on any of them captures it as the target and relates
   * it in a single gesture. So the whole page is something to connect to, and
   * withholding the dots until a *second* pin already exists made the one thing
   * the card is for impossible: you cannot connect a lone imported reference to
   * the component you imported it to compare against.
   *
   * Beyond that: the edge with the most room to run a wire into is offered by
   * default (a card against the right of the screen offers its left, one at the
   * top offers its bottom), and moving toward any other edge midpoint offers
   * that one instead. All four stay reachable without four dots on every card.
   */
  const isReferenceCard = awayRoute !== undefined;
  const canConnect =
    pin.kind === "element" &&
    (isReferenceCard ||
      board.pins.some((candidate) => candidate.id !== pin.id && candidate.kind === "element"));
  const showAnchor = canConnect && (hovered || selected || connecting);
  const rect = card.current?.getBoundingClientRect();
  const fallbackEdge: AnchorEdge = rect
    ? defaultEdgeFor(rect, { width: window.innerWidth, height: window.innerHeight })
    : "left";
  const anchorEdge = nearEdge ?? fallbackEdge;

  return (
    <div
      ref={ref}
      className="pin-object"
      data-selected={selected}
      data-pin-id={pin.id}
      style={{ left: position.x, top: position.y, ...shape }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setNearEdge(null);
      }}
    >
      {/*
        * The name floats above the card rather than sitting on it, and it
        * always shows: a card on the page is a component standing there, and
        * an unnamed one is a picture nobody can identify. Summoned from the
        * shelf or seated as a relationship's source, the label arrives with
        * it and travels with it.
        *
        * It is the picker's own label, kept after the click — one language for
        * "what is this", inverted to black so the two are not mistaken for each
        * other. Keeping it off the card matters more here than in most UI: the
        * card is a picture of the component, and a bar drawn across its top is a
        * lie about what that component looks like.
        */}
      <div
        className="pin-object__label"
        style={frameStyle ? { width: frameStyle.width } : undefined}
      >
        <span className="pin-object__head">
          <span className="pin-object__name">{label}</span>
          <CopiesTag count={pin.sourceCount} />
        </span>
        <span className="pin-object__src" title={pin.sourceFile ?? pin.url}>
          {sourceLabel(pin)}
        </span>
        <button
          className="pin-icon-btn"
          data-no-drag
          style={{ width: 20, height: 20, flex: "0 0 auto" }}
          onClick={onDismiss}
          title="Hide from this page. The pin stays on the board"
          aria-label="Hide pin from page"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div
        className="pin-object__card"
        data-pulse={pulse}
        ref={card}
      >
        {connectionRole === "source" && (
          <span
            className="pin-chip pin-object__connection-role"
            data-on="true"
            data-no-drag
            role="status"
            aria-label="Relationship source"
          >
            source
          </span>
        )}
        {awayRoute && (
          <button
            type="button"
            className="pin-chip pin-object__away"
            data-no-drag
            onClick={awayRoute.onOpen}
            /*
             * One label for both cases. The chip is a button, so it says what
             * pressing it does; where the capture came from is already the
             * source line on the label bar above it, and a button that states
             * provenance instead of its action is the weaker of the two.
             *
             * The distinction that still matters — whether the destination is
             * a page your agent can edit — moves to the tooltip, which explains
             * without competing with the action. It used to live in the label
             * only because the label promised "live updates"; with the promise
             * gone, so is the reason for two labels.
             */
            title={
              awayRoute.live
                ? `This component lives on ${awayRoute.where}. A capture here can’t update live`
                : `This capture came from ${awayRoute.where}. It's a reference, not a page your agent can edit`
            }
            aria-label={`Go to ${awayRoute.where}`}
          >
            {`go to ${awayRoute.where} ↗`}
          </button>
        )}
        <button
          type="button"
          className="pin-object__inner"
          style={frameStyle}
          data-cropped={cropped}
          aria-label={`Select pinned ${label || "item"}`}
          aria-pressed={selected}
          onClick={(event) => {
            // Pointer selection happens on pointerdown so dragging stays
            // immediate. A zero-detail click is keyboard activation.
            if (event.detail === 0) {
              onSelect(event.metaKey || event.ctrlKey || event.shiftKey);
            }
          }}
        >
          {shot ? (
            <img
              className="pin-object__shot"
              src={shot}
              style={{
                ...shotStyle,
                // The bitmap is drawn at exactly the frame's size — life size,
                // or uniformly scaled by the height cap. `fill` with explicit
                // dimensions stops the UA from letterboxing on sub-pixel
                // disagreements between the frame and the bitmap's own ratio.
                objectFit: "fill",
                maxWidth: "none",
                maxHeight: "none",
              }}
              alt={pin.elementText || "Pinned element"}
            />
          ) : (
            <div className="pin-object__shot" style={{ width: 180, height: 90 }} />
          )}
        </button>

        {showAnchor && (
          <button
            type="button"
            className="pin-anchor"
            data-edge={anchorEdge}
            data-no-drag
            title={
              connectionRole === "source"
                ? `Cancel relationship from ${label || "this pin"}`
                : connecting
                  ? `Connect to ${label || "this pin"}`
                  : `Start relationship from ${label || "this pin"}`
            }
            aria-label={
              connectionRole === "source"
                ? `Cancel relationship from ${label || "this pin"}`
                : connecting
                  ? `Connect to ${label || "this pin"}`
                  : `Start relationship from ${label || "this pin"}`
            }
            aria-pressed={connectionRole === "source"}
            onPointerDown={(event) => {
              event.stopPropagation();
              onAnchorDown(pin.id, anchorEdge, event);
            }}
            onClick={(event) => {
              // Pointerup completes the drag flow. Enter/Space emits a
              // zero-detail click and advances the keyboard connector flow.
              if (event.detail === 0) onAnchorKeyboardActivate(pin.id, anchorEdge);
            }}
            onPointerEnter={() => onAnchorEnter(pin.id, anchorEdge)}
            onPointerLeave={onAnchorLeave}
          />
        )}
      </div>

      {primary ? (
        <div className="pin-note" data-no-drag>
          {pin.annotation && (
            <div className="pin-note__saved">
              <span>{pin.annotation}</span>
            </div>
          )}

          <Composer
            count={selectionCount}
            onCommit={onCommit}
            onRelate={onRelate}
            agentPinIds={[pin.id]}
            autoFocus
          />

          {targetCount > 0 && (
            <div className="pin-note__rel">
              <LinkIcon size={13} />
              source for {targetCount} pin{targetCount === 1 ? "" : "s"}
            </div>
          )}
        </div>
      ) : (
        pin.annotation &&
        !selected && (
          <div className="pin-note pin-note--collapsed" data-no-drag>
            <button className="pin-note__saved" onClick={() => onSelect(false)} title="Open annotation">
              <span>{pin.annotation}</span>
            </button>
          </div>
        )
      )}
    </div>
  );
}
