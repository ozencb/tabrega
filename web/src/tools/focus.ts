import type { MouseEvent } from 'react'

/** A click must not leave focus behind, or Space would press that button again instead of playing. */
export function keepFocus(event: MouseEvent): void {
  if ((event.target as Element).closest('button, [role=button]')) event.preventDefault()
}

/** The same for controls that need focus to work, unless they are used by keyboard. */
export function letGo(element: HTMLElement): void {
  if (element.matches('select:not(:focus-visible), input')) element.blur()
}
