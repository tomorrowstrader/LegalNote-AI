import { useToast, MAX_TOAST_DURATION } from "@/hooks/use-toast"
import { usePopupsKeepClear } from "@/lib/meetingNotices"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

export function Toaster() {
  const { toasts } = useToast()
  // During a live meeting the browser's floating meeting video sits bottom right, and a capture
  // panel may sit in any corner: pop-ups then come in at the top centre, clear of both.
  const keepClear = usePopupsKeepClear()

  return (
    <ToastProvider duration={MAX_TOAST_DURATION}>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport className={keepClear ? "sm:left-1/2 sm:right-auto sm:top-0 sm:bottom-auto sm:-translate-x-1/2 sm:flex-col sm:[&>li[data-state=open]]:slide-in-from-top-full" : undefined} />
    </ToastProvider>
  )
}
