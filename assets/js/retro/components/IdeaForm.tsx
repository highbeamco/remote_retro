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
  category: Category
  onCategoryChange: (category: Category) => void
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

export function IdeaForm({ categories, category, onCategoryChange, status }: IdeaFormProps) {
  const dispatch = useAppDispatch()
  const [body, setBody] = useState("")
  const [error, setError] = useState<string | null>(null)
  const notifyTyping = useThrottle(() => dispatch(sendTyping()), TYPING_THROTTLE_MS)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const bodyId = useId()
  const errorId = useId()
  const hintId = useId()

  const submit = async (as: Category) => {
    onCategoryChange(as)
    const problem = validateIdeaBody(body)
    if (problem) {
      setError(problem)
      return
    }
    const submitted = body.trim()
    setBody("")
    setError(null)
    const result = await dispatch(createIdea({ category: as, body: submitted }))
    // Restore the text if the server rejected it and the user hasn't started a new one.
    if (createIdea.rejected.match(result)) setBody((current) => current || submitted)
  }

  // With nothing typed, a category button just picks the category, so you can choose first and type after.
  const onCategoryClick = (c: Category) => {
    if (body.trim() === "") {
      onCategoryChange(c)
      setError(null)
      textareaRef.current?.focus()
      return
    }
    void submit(c)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const index = shortcutIndex(e)
    if (index !== null && categories[index]) {
      e.preventDefault()
      void submit(categories[index])
      return
    }
    submitOnEnter(e, () => void submit(category))
  }

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void submit(category)
      }}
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
              placeholder={CATEGORY_META[category].prompt}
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
          {/* Each category submits on its own; the highlighted one is what Enter uses. */}
          <div role="group" aria-label="Submit as" className="join w-full sm:join-vertical sm:w-36 sm:shrink-0">
            {categories.map((c, i) => {
              const label = CATEGORY_META[c].label
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`Submit as ${label}`}
                  aria-keyshortcuts={`Alt+${i + 1}`}
                  title={`Submit as ${label} (${ALT_LABEL}${i + 1})`}
                  onClick={() => onCategoryClick(c)}
                  className={[
                    "btn join-item flex-1 justify-start gap-2 font-medium sm:btn-sm sm:w-full sm:flex-none",
                    c === category ? "z-10 border-primary bg-primary/10 text-primary" : "",
                  ].join(" ")}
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
          ) : (
            <span id={hintId} className="hidden text-base-content/50 sm:inline">
              Enter submits as {CATEGORY_META[category].label} · Shift+Enter for a new line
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
