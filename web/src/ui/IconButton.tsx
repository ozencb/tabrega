import type { ComponentProps } from 'react'
import { Icon, type IconName } from './Icon.tsx'

interface Props extends Omit<ComponentProps<'button'>, 'children'> {
  icon: IconName
  label: string
}

export function IconButton({ icon, label, className = '', ...props }: Props) {
  return (
    <button type="button" className={`button ${className}`} aria-label={label} title={label} {...props}>
      <Icon name={icon} />
    </button>
  )
}
