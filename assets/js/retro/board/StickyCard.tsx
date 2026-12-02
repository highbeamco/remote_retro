import { CategoryIcon } from "../components/CategoryIcon"
import { memo, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react"
import { CARD_W, cardHeight } from "../constants"
import { useAppDispatch } from "../store/hooks"
import { ideaMovedLocally } from "../store/slices"
import type { User } from "../types"
import type { PlacedIdea } from "./selectors"
import type { RemoteDragStore } from "./remoteDrags"
import { moveIdea, moveIdeas, pushDrag, pushDragMany } from "./thunks"
import { throttle, type Throttled } from "./throttle"

export const DRAG_PUSH_MS = 50
export const NUDGE = 10
const DRAG_THRESHOLD_PX = 3

/** Constant body type; `cardHeight` (constants.ts) sizes the card for it. */
export const BODY_FONT_PX = 14
export const BODY_LINE_PX = 20

const raf: (cb: () => void) => number =
  typeof requestAnimationFrame === "function" ? (cb) => requestAnimationFrame(cb) : (cb) => setTimeout(cb, 16) as unknown as number
const caf: (id: number) => void =
  typeof cancelAnimationFrame === "function" ? (id) => cancelAnimationFrame(id) : (id) => clearTimeout(id)

type Point = { x: number; y: number }
type Move = { id: number; x: number; y: number }

interface DragState {
  pointerId: number
  startClient: Point
  from: Point
  latest: Point
  /** Other selected cards riding along, at their start positions. */
  others: Move[]
  moved: boolean
  frame: number | null
  push: Throttled<[Move[]]>
}

/** Board-owned multi-select; a stable object so memoised cards don't re-render. */
export interface Selection {
  toggle: (id: number) => void
  clear: () => void
  /** The other selected cards (that nobody else is dragging), at their current positions. */
  others: (id: number) => Move[]
}

const NO_SELECTION: Selection = { toggle: () => {}, clear: () => {}, others: () => [] }

/** Every card in a drag at `offset` from where it started. */
const shifted = (cards: Move[], offset: Point): Move[] =>
  cards.map((c) => ({ id: c.id, x: c.x + offset.x, y: c.y + offset.y }))

export interface StickyCardProps {
  idea: PlacedIdea
  color: string | null
  scale: number
  disabled: boolean
  remoteDrags: RemoteDragStore
  users: Record<number, User | undefined>
  selected?: boolean
  selection?: Selection
}

export const StickyCard = memo(function StickyCard({
  idea,
  color,
  scale,
  disabled,
  remoteDrags,
  users,
  selected = false,
  selection = NO_SELECTION,
}: StickyCardProps) {
  const dispatch = useAppDispatch()
  const drag = useRef<DragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const remote = useSyncExternalStore(remoteDrags.subscribe, () => remoteDrags.get(idea.id))
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  // An authoritative position update ends any remote drag preview for this card.
  const prevPos = useRef({ x: idea.x, y: idea.y })
  useEffect(() => {
    if (prevPos.current.x !== idea.x || prevPos.current.y !== idea.y) {
      prevPos.current = { x: idea.x, y: idea.y }
      if (!drag.current) remoteDrags.clear(idea.id)
    }
  }, [idea.x, idea.y, idea.id, remoteDrags])

  useEffect(
    () => () => {
      if (drag.current?.frame != null) caf(drag.current.frame)
      drag.current?.push.cancel()
    },
    [],
  )

  const locked = Boolean(remote) && !dragging
  const blocked = disabled || locked

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (blocked || drag.current || (e.pointerType === "mouse" && e.button !== 0)) return
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      selection.toggle(idea.id)
      return
    }
    // Dragging a selected card brings the rest of the selection; any other card starts afresh.
    const others = selected ? selection.others(idea.id) : []
    if (!selected) selection.clear()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = {
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      from: { x: idea.x, y: idea.y },
      latest: { x: idea.x, y: idea.y },
      others,
      moved: false,
      frame: null,
      push: throttle(
        (moves: Move[]) => dispatch(moves.length === 1 ? pushDrag(moves[0]) : pushDragMany(moves)),
        DRAG_PUSH_MS,
      ),
    }
  }

  /** This card and any riding along, all moved by `offset`. */
  const cardsAt = (d: DragState, offset: Point): Move[] => [
    { id: idea.id, x: d.from.x + offset.x, y: d.from.y + offset.y },
    ...shifted(d.others, offset),
  ]

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    e.stopPropagation()
    const dx = e.clientX - d.startClient.x
    const dy = e.clientY - d.startClient.y
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
      d.moved = true
      setDragging(true)
    }
    const s = scaleRef.current
    d.latest = { x: Math.round(d.from.x + dx / s), y: Math.round(d.from.y + dy / s) }
    const offset = { x: d.latest.x - d.from.x, y: d.latest.y - d.from.y }
    d.push(cardsAt(d, offset))
    if (d.frame == null) {
      d.frame = raf(() => {
        d.frame = null
        for (const m of cardsAt(d, { x: d.latest.x - d.from.x, y: d.latest.y - d.from.y })) dispatch(ideaMovedLocally(m))
      })
    }
  }

  const endDrag = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    e.stopPropagation()
    drag.current = null
    if (d.frame != null) caf(d.frame)
    d.push.cancel()
    setDragging(false)
    if (!d.moved) return
    const start = cardsAt(d, { x: 0, y: 0 })
    if (commit) {
      const moves = cardsAt(d, { x: d.latest.x - d.from.x, y: d.latest.y - d.from.y })
      for (const m of moves) dispatch(ideaMovedLocally(m))
      if (moves.length === 1) dispatch(moveIdea({ ...moves[0], from: d.from }))
      else dispatch(moveIdeas({ moves, from: start }))
    } else {
      for (const m of start) dispatch(ideaMovedLocally(m))
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-NUDGE, 0],
      ArrowRight: [NUDGE, 0],
      ArrowUp: [0, -NUDGE],
      ArrowDown: [0, NUDGE],
    }
    const step = delta[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    if (blocked) return
    const from = { x: idea.x, y: idea.y }
    const to = { x: idea.x + step[0], y: idea.y + step[1] }
    const others = selected ? selection.others(idea.id) : []
    if (others.length > 0) {
      const start = [{ id: idea.id, ...from }, ...others]
      const moves = shifted(start, { x: step[0], y: step[1] })
      for (const m of moves) dispatch(ideaMovedLocally(m))
      dispatch(moveIdeas({ moves, from: start }))
      return
    }
    dispatch(ideaMovedLocally({ id: idea.id, ...to }))
    dispatch(moveIdea({ id: idea.id, ...to, from }))
  }

  const x = remote && !dragging ? remote.x : idea.x
  const y = remote && !dragging ? remote.y : idea.y
  const dragger = remote ? users[remote.userId] : undefined

  return (
    <div
      role="button"
      tabIndex={0}
      aria-roledescription="draggable idea"
      aria-label={`${idea.category} idea: ${idea.body}${selected ? " (selected)" : ""}`}
      aria-disabled={blocked || undefined}
      data-idea-id={idea.id}
      data-dragging={dragging || undefined}
      data-locked={locked || undefined}
      data-selected={selected || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, true)}
      onPointerCancel={(e) => endDrag(e, false)}
      onLostPointerCapture={(e) => endDrag(e, true)}
      onKeyDown={onKeyDown}
      className={[
        "absolute left-0 top-0 flex flex-col rounded-md border bg-base-100 p-2 shadow-sm",
        selected ? "outline-2 outline-offset-2 outline-primary" : "outline-none",
        "focus-visible:ring-2 focus-visible:ring-primary",
        dragging ? "z-20 cursor-grabbing shadow-xl" : blocked ? "cursor-not-allowed" : "cursor-grab",
        // Lift the card under the pointer (or keyboard focus) out of its stack so it can be read.
        dragging ? "" : "hover:z-10 hover:shadow-md focus-visible:z-10",
        // Someone else is moving it: keep it (and its name tag) above the cards it passes.
        remote && !dragging ? "z-10 transition-transform duration-75 ease-linear" : "",
      ].join(" ")}
      style={{
        width: CARD_W,
        height: cardHeight(idea.body),
        transform: `translate(${x}px, ${y}px)${dragging ? " rotate(-1.5deg)" : ""}`,
        borderColor: color ?? "var(--color-base-300)",
        borderWidth: color ? 3 : 1,
        boxShadow: dragger ? `0 0 0 3px var(--color-accent)` : undefined,
        touchAction: "none",
      }}
    >
      {dragger && (
        // Name tag on the top edge; it ends where the padding does, so it never covers text.
        <span
          className="pointer-events-none absolute -top-3 left-2 flex h-5 max-w-44 items-center gap-1 rounded-full bg-accent pr-2 pl-0.5 text-xs text-accent-content shadow-sm"
          aria-label={`${dragger.given_name} is moving this`}
        >
          {dragger.picture ? (
            <img src={dragger.picture} alt="" className="size-4 rounded-full" />
          ) : (
            <span className="hero-hand-raised-micro size-4" aria-hidden="true" />
          )}
          <span className="truncate">{dragger.given_name}</span>
        </span>
      )}
      {/* CARD_CHROME (44) = 2x8 padding + up to 2x3 border + 22 spare for the line the badge may push down. */}
      {/* The badge floats beside the first line only, so text wraps around it; scrolling is only a safety net. */}
      <p
        className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words"
        style={{ fontSize: BODY_FONT_PX, lineHeight: `${BODY_LINE_PX}px` }}
      >
        <span className="float-right mt-0.5 ml-1.5 flex">
          <CategoryIcon category={idea.category} size="xs" labelled />
        </span>
        {idea.body}
      </p>
    </div>
  )
})
