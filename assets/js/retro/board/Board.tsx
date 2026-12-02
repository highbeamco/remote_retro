import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { CARD_W, cardHeight } from "../constants"
import { groupPositions, toCards } from "../stages/listMoves"
import { useAppDispatch, useAppSelector } from "../store/hooks"
import { ideaMovedLocally } from "../store/slices"
import { boundsOf } from "./geometry"
import { GroupLabel } from "./GroupLabel"
import { StickyCard, type Selection } from "./StickyCard"
import { ZoomControls } from "./ZoomControls"
import { moveIdea, moveIdeas, subscribeRemoteDrags } from "./thunks"
import { selectAiBusy, selectBoardLayout, selectPlacedIdeas, selectUnplacedIdeas, selectUsers } from "./selectors"
import { isEditable, useViewport } from "./useViewport"

export interface BoardProps {
  mode: "grouping" | "labeling"
}

const GRID = 24
const OUTLINE_PAD = 12
/** A background press that moves less than this is a click (clears the selection), not a pan. */
const CLICK_SLOP_PX = 3

type Rect = { x: number; y: number; w: number; h: number }
const rectFrom = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})

export function Board({ mode }: BoardProps) {
  const dispatch = useAppDispatch()
  const containerRef = useRef<HTMLDivElement>(null)
  const { viewport, zoomBy, zoomTo, fit, onKeyDown, handlers } = useViewport(containerRef)
  const { tx, ty, scale } = viewport
  const remoteDrags = useMemo(() => dispatch(subscribeRemoteDrags()), [dispatch])

  const ideas = useAppSelector(selectPlacedIdeas)
  const unplaced = useAppSelector(selectUnplacedIdeas)
  const layout = useAppSelector(selectBoardLayout)
  const users = useAppSelector(selectUsers)
  const aiBusy = useAppSelector(selectAiBusy)

  const ideasRef = useRef(ideas)
  ideasRef.current = ideas
  const fitAll = useCallback(() => fit(boundsOf(ideasRef.current)), [fit])

  // Multi-select: Shift/Cmd/Ctrl-click a card or Shift-drag a box; dragging a selected card moves them all.
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const selection = useMemo<Selection>(
    () => ({
      toggle: (id) =>
        setSelected((s) => {
          const next = new Set(s)
          if (!next.delete(id)) next.add(id)
          return next
        }),
      clear: () => setSelected((s) => (s.size > 0 ? new Set() : s)),
      others: (id) =>
        ideasRef.current
          .filter((i) => i.id !== id && selectedRef.current.has(i.id) && !remoteDrags.get(i.id))
          .map((i) => ({ id: i.id, x: i.x, y: i.y })),
    }),
    [remoteDrags],
  )
  const selectedIdeas = ideas.filter((i) => selected.has(i.id))
  const selectedCount = selectedIdeas.length
  const alreadyOneGroup =
    selectedIdeas[0]?.group_id != null && selectedIdeas.every((i) => i.group_id === selectedIdeas[0].group_id)
  const canGroup = !aiBusy && selectedCount >= 2 && !alreadyOneGroup

  // Pull the selection into one stack (one ideas:move), then clear it.
  const groupSelected = () => {
    const moves = groupPositions(toCards(ideasRef.current), selectedRef.current)
    if (moves.length > 0) {
      const byId = new Map(ideasRef.current.map((i) => [i.id, i]))
      const from = moves.map((m) => ({ id: m.id, x: byId.get(m.id)!.x, y: byId.get(m.id)!.y }))
      for (const m of moves) dispatch(ideaMovedLocally(m))
      if (moves.length === 1) dispatch(moveIdea({ ...moves[0], from: from[0] }))
      else dispatch(moveIdeas({ moves, from }))
    }
    selection.clear()
  }

  // Shift-drag on the background draws a selection box (container pixels); other presses pan.
  const [box, setBox] = useState<Rect | null>(null)
  const marquee = useRef<{ pointerId: number; start: { x: number; y: number } } | null>(null)
  const press = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const localPoint = (e: PointerEvent) => {
    const r = containerRef.current?.getBoundingClientRect()
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) }
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.shiftKey && !(e.pointerType === "mouse" && e.button !== 0)) {
      containerRef.current?.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture?.(e.pointerId)
      const start = localPoint(e)
      marquee.current = { pointerId: e.pointerId, start }
      setBox(rectFrom(start, start))
      return
    }
    press.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY }
    handlers.onPointerDown(e)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const m = marquee.current
    if (m) {
      if (m.pointerId === e.pointerId) setBox(rectFrom(m.start, localPoint(e)))
      return
    }
    handlers.onPointerMove(e)
  }

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const m = marquee.current
    if (m && m.pointerId === e.pointerId) {
      marquee.current = null
      setBox(null)
      const r = rectFrom(m.start, localPoint(e))
      // Container pixels -> board units, then add every card the box touches.
      const minX = (r.x - tx) / scale
      const minY = (r.y - ty) / scale
      const maxX = (r.x + r.w - tx) / scale
      const maxY = (r.y + r.h - ty) / scale
      const hits = ideasRef.current.filter(
        (i) => i.x < maxX && i.x + CARD_W > minX && i.y < maxY && i.y + cardHeight(i.body) > minY,
      )
      if (hits.length > 0) setSelected((s) => new Set([...s, ...hits.map((i) => i.id)]))
      return
    }
    const p = press.current
    if (p && p.pointerId === e.pointerId) {
      press.current = null
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < CLICK_SLOP_PX) selection.clear()
    }
    handlers.onPointerUp(e)
  }

  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => {
    if (marquee.current?.pointerId === e.pointerId) {
      marquee.current = null
      setBox(null)
      return
    }
    press.current = null
    handlers.onPointerCancel(e)
  }

  const onBoardKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && selected.size > 0) {
      e.preventDefault()
      selection.clear()
      return
    }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable(e.target)
    if (plain && e.key.toLowerCase() === "g" && canGroup) {
      e.preventDefault()
      groupSelected()
      return
    }
    onKeyDown(e, fitAll)
  }

  // Auto-fit once, as soon as there is something to fit and room to fit it in.
  const fitted = useRef(false)
  useLayoutEffect(() => {
    if (!fitted.current && ideas.length > 0) fitted.current = fitAll()
  }, [ideas.length, fitAll])

  // AI grouping moves cards into new stacks (off to the side of the current layout), so
  // re-frame everything once it finishes. Positions arrive in the same snapshot.
  const wasAiBusy = useRef(aiBusy)
  useLayoutEffect(() => {
    if (wasAiBusy.current && !aiBusy) fitAll()
    wasAiBusy.current = aiBusy
  }, [aiBusy, fitAll])

  const groups = layout.clusters.filter((c) => c.ideaIds.length > 1 && c.group)
  const unlabeled = groups.filter((c) => !c.group?.label).length

  return (
    <div
      ref={containerRef}
      data-testid="board"
      data-mode={mode}
      role="application"
      aria-label={`${mode === "labeling" ? "Labeling" : "Grouping"} board. Drag ideas to overlap them to form groups. Shift-click ideas, or Shift-drag a box, to select several and move them together. Drag the background to pan; use + and - to zoom.`}
      aria-busy={aiBusy || undefined}
      tabIndex={0}
      className="relative h-full min-h-[480px] w-full select-none overflow-hidden overscroll-none bg-base-200 outline-none"
      style={{
        touchAction: "none",
        backgroundImage: "radial-gradient(circle, color-mix(in oklab, var(--color-base-content) 18%, transparent) 1px, transparent 1px)",
        backgroundSize: `${GRID * scale}px ${GRID * scale}px`,
        backgroundPosition: `${tx}px ${ty}px`,
      }}
      onKeyDown={onBoardKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <div
        className="absolute left-0 top-0"
        style={{ transform: `translate(${tx}px, ${ty}px) scale(${scale})`, transformOrigin: "0 0", willChange: "transform" }}
      >
        {mode === "labeling" &&
          groups
            .filter((c) => !c.group?.label)
            .map((c) => (
              <div
                key={`outline-${c.groupId}`}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 rounded-xl border-2 border-dashed border-warning bg-warning/5"
                style={{
                  width: c.bounds.maxX - c.bounds.minX + 2 * OUTLINE_PAD,
                  height: c.bounds.maxY - c.bounds.minY + 2 * OUTLINE_PAD,
                  transform: `translate(${c.bounds.minX - OUTLINE_PAD}px, ${c.bounds.minY - OUTLINE_PAD}px)`,
                }}
              />
            ))}
        {ideas.map((idea) => (
          <StickyCard
            key={idea.id}
            idea={idea}
            color={layout.colorByIdea.get(idea.id) ?? null}
            scale={scale}
            disabled={aiBusy}
            remoteDrags={remoteDrags}
            users={users}
            selected={selected.has(idea.id)}
            selection={selection}
          />
        ))}
        {groups.map((c) => (
          <GroupLabel
            key={c.groupId}
            group={c.group!}
            bounds={c.bounds}
            size={c.ideaIds.length}
            scale={scale}
            disabled={aiBusy}
            highlight={mode === "labeling"}
          />
        ))}
      </div>

      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-30 rounded-sm border border-primary bg-primary/10"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      )}

      <div className="absolute bottom-3 left-3 z-30" aria-live="polite">
        {selectedCount > 0 && (
          <div
            className="flex items-center gap-2 rounded-full bg-base-100 py-1 pr-1 pl-3 text-sm shadow-md"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="tabular-nums">{selectedCount} selected</span>
            <span className="hidden text-base-content/50 sm:inline">· drag one to move them all</span>
            <button
              type="button"
              className="btn btn-primary btn-xs rounded-full"
              onClick={groupSelected}
              disabled={!canGroup}
              title={alreadyOneGroup ? "Already one group" : "Stack the selected ideas into one group (G)"}
              aria-keyshortcuts="G"
            >
              <span className="hero-rectangle-stack-micro size-3.5" aria-hidden="true" />
              Group
              <kbd className="kbd kbd-xs" aria-hidden="true">
                G
              </kbd>
            </button>
            <button type="button" className="btn btn-ghost btn-xs rounded-full" onClick={selection.clear}>
              Clear <kbd className="kbd kbd-xs">Esc</kbd>
            </button>
          </div>
        )}
      </div>

      {mode === "labeling" && (
        <div className="pointer-events-none absolute left-3 top-3 z-30" role="status">
          <span className={`badge ${unlabeled > 0 ? "badge-warning" : "badge-success"} shadow`}>
            {unlabeled > 0 ? `${unlabeled} group${unlabeled === 1 ? "" : "s"} unlabeled` : "All groups labeled"}
          </span>
        </div>
      )}

      {ideas.length === 0 && unplaced.length === 0 && (
        <p className="absolute inset-0 grid place-items-center text-base-content/50">No ideas to group.</p>
      )}

      {unplaced.length > 0 && (
        <details
          className="absolute bottom-3 left-3 z-30 max-w-xs rounded-box bg-base-100 p-2 text-sm shadow-md"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <summary className="cursor-pointer">
            {unplaced.length} unplaced idea{unplaced.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5">
            {unplaced.map((i) => (
              <li key={i.id}>{i.body}</li>
            ))}
          </ul>
        </details>
      )}

      <ZoomControls
        scale={scale}
        onZoomIn={() => zoomBy(1.2)}
        onZoomOut={() => zoomBy(1 / 1.2)}
        onReset={() => zoomTo(1)}
        onFit={fitAll}
      />
    </div>
  )
}
