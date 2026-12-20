import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

type Props = {
  children: ReactNode
  variant?: 'normal' | 'primary'
  ref?: Ref<HTMLButtonElement>
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>

export function Button({
  children,
  variant = 'normal',
  className = '',
  type = 'button',
  ref,
  ...rest
}: Props) {
  const classes = ['btn', 'btn-label', variant === 'primary' ? 'btn-primary' : 'btn-normal', className]
    .filter(Boolean)
    .join(' ')

  return (
    <button ref={ref} type={type} className={classes} {...rest}>
      {children}
    </button>
  )
}
