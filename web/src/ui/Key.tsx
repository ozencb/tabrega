/** A key hint on a control. Hidden where there is no keyboard. */
export function Key({ k }: { k: string }) {
  return (
    <kbd className="hint" aria-hidden="true">
      {k}
    </kbd>
  )
}
