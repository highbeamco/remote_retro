import { useEffect, useId, useRef, useState } from "react"
import { useAppDispatch } from "../store/hooks"
import { sendReaction } from "../store/thunks"
import { EmojiPicker } from "./EmojiPicker"

/**
 * The current user's "React" button. The picker drops below the enclosing positioned
 * element (the contributors header) at its full width, so it fits the narrow sidebar.
 */
export function AddReaction() {
  const dispatch = useAppDispatch()
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const pickerId = useId()

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  // A press anywhere else closes it (without moving focus).
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [open])

  return (
    <div
      ref={wrapperRef}
      className="shrink-0"
      // Tabbing out of the picker closes it too.
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost btn-xs -my-1 gap-1 font-medium text-base-content/70 hover:text-base-content aria-expanded:bg-base-200"
        onClick={() => setOpen((o) => !o)}
        title="Send everyone a quick emoji reaction"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? pickerId : undefined}
      >
        <span className="hero-face-smile size-4" aria-hidden="true" />
        React
      </button>
      {open && (
        <EmojiPicker
          id={pickerId}
          className="absolute inset-x-0 top-full z-20 mt-1"
          onClose={close}
          onPick={(emoji) => {
            dispatch(sendReaction(emoji))
            close()
          }}
        />
      )}
    </div>
  )
}
