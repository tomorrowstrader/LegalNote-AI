"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useRevealRef } from "@/lib/revealOnInteraction"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-[70] bg-[rgba(46,34,27,.38)] backdrop-blur-[3px] dark:bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, onPointerDownOutside, onInteractOutside, ...props }, ref) => {
  // Anything a click reveals inside the dialog (a confirm box, a reason field) scrolls into view.
  const setRefs = useRevealRef<HTMLDivElement>(ref)
  return (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={setRefs}
      className={cn(
        "ln-mobile-dialog fixed z-[70] grid gap-4 border bg-background p-6 shadow-lg duration-200 sm:p-7",
        // Below lg: top of the visual viewport, so the keyboard does not cover the field
        "left-1/2 w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 translate-y-0 rounded-2xl",
        "top-[max(0.75rem,env(safe-area-inset-top,0px))]",
        "max-h-[calc(var(--vvh,100dvh)-max(0.75rem,env(safe-area-inset-top,0px))-0.75rem)] overflow-x-hidden overflow-y-auto",
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
        // Desktop: centered modal
        "lg:top-[50%] lg:translate-y-[-50%] lg:rounded-[24px] lg:max-h-[90vh]",
        "lg:data-[state=closed]:zoom-out-95 lg:data-[state=open]:zoom-in-95",
        "lg:data-[state=closed]:slide-out-to-left-1/2 lg:data-[state=closed]:slide-out-to-top-[48%]",
        "lg:data-[state=open]:slide-in-from-left-1/2 lg:data-[state=open]:slide-in-from-top-[48%]",
        className
      )}
      // Keep portalled Select menus interactive while this dialog is open
      onPointerDownOutside={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("[data-radix-select-content]")) {
          event.preventDefault();
        }
        onPointerDownOutside?.(event);
      }}
      onInteractOutside={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("[data-radix-select-content]")) {
          event.preventDefault();
        }
        onInteractOutside?.(event);
      }}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-[rgba(176,138,69,.3)] bg-[rgba(255,253,248,.8)] text-[#4E3E32] opacity-90 transition hover:opacity-100 hover:border-[#B08A45] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/5 dark:text-[#E6D6C1] disabled:pointer-events-none">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // Left-aligned with room on the right, so a long title never runs under the close button.
      "flex flex-col space-y-1.5 pr-10 text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "ln-display text-[26px] font-normal leading-tight text-foreground",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
