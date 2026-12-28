import { useTranslation } from 'react-i18next'
import ErrorState from '../states/ErrorState'
import './WidgetCrashFallback.css'

export interface WidgetCrashFallbackProps {
  slug: string
  title: string
  onRetry: () => void
}

export default function WidgetCrashFallback({ slug, title, onRetry }: WidgetCrashFallbackProps) {
  const { t } = useTranslation()
  const message = t('dashboard.widgets.crashed')

  return (
    <div className="widget-crash-fallback" data-widget-slug={slug}>
      <h2 className="widget-crash-fallback__title">{title}</h2>
      <ErrorState
        type="generic"
        hideHeading
        message={message}
        ariaLabel={`${title}. ${message}`}
        action={{ label: t('dashboard.widgets.retry'), onClick: onRetry }}
      />
    </div>
  )
}
