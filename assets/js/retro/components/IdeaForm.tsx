import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
import { CATEGORY_META } from "../categories"
import { CategoryIcon } from "./CategoryIcon"
import { submitOnEnter } from "./keyboard"
import { useThrottle } from "../hooks/useThrottle"
import { useAppDispatch } from "../store/hooks"
import { createIdea, sendTyping } from "../store/thunks"
import type { Category } from "../types"
import { CharCount } from "./CharCount"
import { validateIdeaBody } from "./validation"

interface IdeaFormProps {
  categories: readonly Category[]
  /** Called with the category an idea was just submitted to (e.g. to show that column on mobile). */
  onSubmitted?: (category: Category) => void
  /** Live status beside the character count (e.g. who's typing). */
  status?: ReactNode
}

const TYPING_THROTTLE_MS = 2000

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const ALT_LABEL = isMac ? "⌥" : "Alt+"

/** Alt/Option + digit → that category's index. Uses `code`, since Option+1 types "¡" on a Mac. */
export function shortcutIndex(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; code: string }) {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)
  return match ? Number(match[1]) - 1 : null
}

export function IdeaForm({ categories, onSubmitted, status }: IdeaFormProps) {
  const dispatch = useAppDispatch()
  const [body, setBody] = useState("")
  const [error, setError] = useState<string | null>(null)
  const notifyTyping = useThrottle(() => dispatch(sendTyping()), TYPING_THROTTLE_MS)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Enter jumps to the last category used, so Enter twice repeats it.
  const [lastIndex, setLastIndex] = useState(0)
  const [picking, setPicking] = useState(false)
  const bodyId = useId()
  const errorId = useId()
  const hintId = useId()

  const shortcuts = `${ALT_LABEL}1–${categories.length}`

  const submit = async (as: Category) => {
    textareaRef.current?.focus()
    const problem = validateIdeaBody(body)
    if (problem) {
      setError(problem)
      return
    }
    setLastIndex(categories.indexOf(as))
    const submitted = body.trim()
    setBody("")
    setError(null)
    onSubmitted?.(as)
    const result = await dispatch(createIdea({ category: as, body: submitted }))
    // Restore the text if the server rejected it and the user hasn't started a new one.
    if (createIdea.rejected.match(result)) setBody((current) => current || submitted)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const index = shortcutIndex(e)
    if (index !== null && categories[index]) {
      e.preventDefault()
      void submit(categories[index])
      return
    }
    submitOnEnter(e, () => {
      const problem = validateIdeaBody(body)
      if (problem) setError(problem)
      else buttonRefs.current[Math.min(lastIndex, categories.length - 1)]?.focus()
    })
  }

  // Arrows rotate through the buttons (wrapping); Esc goes back to the text.
  const onButtonKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (step) {
      e.preventDefault()
      buttonRefs.current[(i + step + categories.length) % categories.length]?.focus()
    } else if (e.key === "Escape") {
      e.preventDefault()
      textareaRef.current?.focus()
    }
  }

  return (
    <form
      onSubmit={(e: FormEvent) => e.preventDefault()}
      noValidate
      className="card bg-base-100 shadow-sm"
      aria-label="Submit an idea"
    >
      <div className="card-body gap-2 p-3">
        {/* On wide screens the row stretches, so the text box is exactly as tall as the button stack beside it. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch sm:gap-3">
          <div className="flex flex-1 flex-col">
            <label htmlFor={bodyId} className="sr-only">
              Idea
            </label>
            <textarea
              ref={textareaRef}
              id={bodyId}
              className={`textarea w-full resize-none sm:min-h-0 sm:flex-1 ${error ? "textarea-error" : ""}`}
              rows={2}
              placeholder="Share an idea, then pick where it goes"
              value={body}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : hintId}
              onChange={(e) => {
                setBody(e.target.value)
                if (error) setError(validateIdeaBody(e.target.value))
                notifyTyping()
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {/* Three submit buttons, one per category. */}
          <div
            role="group"
            aria-label="Submit as"
            className="join w-full sm:join-vertical sm:w-36 sm:shrink-0"
            onFocus={() => setPicking(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPicking(false)
            }}
          >
            {categories.map((c, i) => {
              const label = CATEGORY_META[c].label
              return (
                <button
                  key={c}
                  ref={(el) => {
                    buttonRefs.current[i] = el
                  }}
                  type="button"
                  aria-label={`Submit as ${label}`}
                  aria-keyshortcuts={`Alt+${i + 1}`}
                  title={`Submit as ${label} (${ALT_LABEL}${i + 1})`}
                  onClick={() => void submit(c)}
                  onKeyDown={(e) => onButtonKeyDown(e, i)}
                  className="btn join-item flex-1 justify-start gap-2 font-medium sm:btn-sm sm:w-full sm:flex-none"
                >
                  <CategoryIcon category={c} size="sm" />
                  {label}
                  <kbd className="kbd kbd-xs ml-auto hidden font-normal opacity-60 sm:inline-flex" aria-hidden="true">
                    {ALT_LABEL}
                    {i + 1}
                  </kbd>
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {error ? (
            <span id={errorId} className="text-error">
              {error}
            </span>
          ) : picking ? (
            <span id={hintId} className="hidden text-base-content/50 sm:inline">
              ↑↓ to choose · Enter to submit · Esc to keep editing
            </span>
          ) : (
            <span id={hintId} className="hidden text-base-content/50 sm:inline">
              Enter to pick a category · {shortcuts} to submit straight away · Shift+Enter for a new line
            </span>
          )}
          <span className="ml-auto flex min-w-0 items-center gap-3">
            {status}
            <CharCount value={body} />
          </span>
        </div>
      </div>
    </form>
  )
}
