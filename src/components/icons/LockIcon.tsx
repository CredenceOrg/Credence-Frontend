import Icon, { type IconProps } from './Icon'

export type LockIconProps = Omit<IconProps, 'children'>

export default function LockIcon({ width = 12, height = 12, ...props }: LockIconProps) {
  return (
    <Icon width={width} height={height} viewBox="0 0 24 24" {...props}>
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </Icon>
  )
}
