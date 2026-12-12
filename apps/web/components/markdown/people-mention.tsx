"use client"

import { AtSign, GlobeIcon, User } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState, useEffect, useRef, useId, type ReactNode } from "react"

import { BilibiliIcon, GithubIcon, TwitterIcon } from "@/components/ui/icons"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/shadcn/avatar"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/shadcn/popover"
import { Link } from "@/i18n/navigation"
import { resolveMentionPerson, type GeneratedPerson } from "@/lib/articles/people"
import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

const triggerClassName =
  "border-border bg-foreground/5 text-muted-foreground group-hover:bg-foreground group-hover:text-background focus-visible:outline-foreground mx-1 inline-flex items-center gap-0.5 border px-1 font-mono text-[0.8em] tracking-wide no-underline transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2"

interface PeopleMentionLabels {
  bilibili: string
  description: string
  email: string
  fallback: string
  github: string
  panel: string
  profile: string
  social: string
  twitter: string
  website: string
}

function PeopleMentionTrigger({
  children,
  containerRef,
  person,
  profileLabel,
  popupId,
  onMouseEnter,
  onMouseLeave,
}: {
  children: ReactNode
  containerRef: React.RefObject<HTMLSpanElement | null>
  person: GeneratedPerson
  profileLabel: string
  popupId: string
  onMouseEnter: () => void
  onMouseLeave: () => void
}) {
  const triggerContent = (
    <>
      <AtSign aria-hidden="true" className="size-3 shrink-0" />
      {children}
    </>
  )
  const ariaLabel = `${profileLabel}: ${person.name}`

  return (
    <span
      ref={containerRef}
      className="group relative inline-block"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}>
      {person.profileHandle !== null ? (
        <PopoverTrigger
          render={
            <Link
              href={`/authors/${encodeURIComponent(person.profileHandle)}`}
              aria-label={ariaLabel}
              aria-haspopup="dialog"
              aria-describedby={popupId}
              className={triggerClassName}
            />
          }>
          {triggerContent}
        </PopoverTrigger>
      ) : (
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={ariaLabel}
              aria-haspopup="dialog"
              aria-describedby={popupId}
              className={triggerClassName}
            />
          }>
          {triggerContent}
        </PopoverTrigger>
      )}
    </span>
  )
}

function PersonAvatar({ person }: { person: GeneratedPerson }) {
  return (
    <div className="size-12">
      <Avatar className="border-border-strong bg-foreground/10 ring-foreground/20 relative box-border flex aspect-square size-full items-center justify-center overflow-hidden border-2 p-1 ring-1">
        {person.profile ? (
          <AvatarImage
            src={person.profile}
            alt={person.name}
            loading="lazy"
            className="object-cover"
          />
        ) : (
          <AvatarFallback className="text-muted-foreground bg-transparent">
            <User aria-hidden="true" className="size-5" />
          </AvatarFallback>
        )}
      </Avatar>
    </div>
  )
}

function PersonSocialLinks({
  labels,
  person,
}: {
  labels: PeopleMentionLabels
  person: GeneratedPerson
}) {
  const hasSocial = Object.keys(person.social).length > 0
  if (!hasSocial) return null

  return (
    <div className="mt-2">
      <p className="text-muted-foreground mb-1 font-mono text-[10px] tracking-widest">
        {labels.social}
      </p>
      <div className="flex flex-wrap gap-2">
        {person.social.github && (
          <a
            href={person.social.github}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline">
            <GithubIcon />
            {labels.github}
          </a>
        )}
        {person.social.bilibili && (
          <a
            href={person.social.bilibili}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline">
            <BilibiliIcon />
            {labels.bilibili}
          </a>
        )}
        {person.social.twitter && (
          <a
            href={person.social.twitter}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline">
            <TwitterIcon />
            {labels.twitter}
          </a>
        )}
        {person.social.website && (
          <a
            href={person.social.website}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline">
            <GlobeIcon aria-hidden="true" className="size-3" />
            {labels.website}
          </a>
        )}
        {person.social.custom?.map((link) => (
          <a
            key={link.label}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground inline-flex items-center gap-1 font-mono text-xs underline-offset-2 hover:underline">
            <GlobeIcon aria-hidden="true" className="size-3" />
            {link.label}
          </a>
        ))}
      </div>
    </div>
  )
}

function PersonDetails({
  labels,
  person,
}: {
  labels: PeopleMentionLabels
  person: GeneratedPerson
}) {
  if (person.isFallback) {
    return <p className="text-muted-foreground mt-3 font-mono text-xs">{labels.fallback}</p>
  }

  return (
    <>
      {person.description && (
        <div className="mt-3">
          <p className="text-muted-foreground mb-0.5 font-mono text-[10px] tracking-widest">
            {labels.description}
          </p>
          <p className="text-muted-foreground text-xs/relaxed whitespace-pre-wrap">
            {person.description}
          </p>
        </div>
      )}
      {person.email && (
        <div className="mt-2">
          <p className="text-muted-foreground mb-0.5 font-mono text-[10px] tracking-widest">
            {labels.email}
          </p>
          <a
            href={`mailto:${person.email}`}
            className="text-muted-foreground font-mono text-xs underline-offset-2 hover:underline">
            {person.email}
          </a>
        </div>
      )}
      <PersonSocialLinks labels={labels} person={person} />
    </>
  )
}

function PersonPopoverContent({
  labels,
  onMouseEnter,
  onMouseLeave,
  person,
  popupId,
}: {
  labels: PeopleMentionLabels
  onMouseEnter: () => void
  onMouseLeave: () => void
  person: GeneratedPerson
  popupId: string
}) {
  return (
    <PopoverContent
      id={popupId}
      align="start"
      sideOffset={8}
      aria-label={`${labels.profile}: ${person.name}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="border-border-strong bg-overlay/70 w-72 max-w-[calc(100vw-2rem)] border p-4 backdrop-blur-sm sm:w-80">
      <p className="text-muted-foreground mb-3 font-mono text-[10px] tracking-wide">
        {labels.panel}
      </p>
      <div className="flex items-center gap-3">
        <PersonAvatar person={person} />
        <span className="font-mono text-sm font-medium tracking-wide">{person.name}</span>
      </div>
      <PersonDetails labels={labels} person={person} />
    </PopoverContent>
  )
}

export function PeopleMention({ children, ...props }: MarkdownComponentProps) {
  const personKey = (props["data-person-key"] as string) ?? ""
  const normalizedPersonKey = personKey.trim()
  const [isOpen, setIsOpen] = useState(false)
  const generatedId = useId()
  const popupId = `people-popup-${generatedId}`
  const containerRef = useRef<HTMLSpanElement>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const t = useTranslations("PeopleMention")

  const person = resolveMentionPerson(normalizedPersonKey)

  /**
   * Hover-intent open: only open after the cursor has remained
   * over the trigger for HOVER_DELAY ms.  Quick flick-throughs
   * are ignored because cancelOpen() clears the pending timer
   * on mouseLeave.
   */
  const HOVER_DELAY = 200

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
  }

  const cancelOpen = () => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
  }

  const openDelayed = () => {
    if (isOpen) return
    cancelOpen()
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      handleOpenChange(true)
    }, HOVER_DELAY)
  }

  const closeDelayed = () => {
    cancelOpen()
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      setIsOpen(false)
    }, 300)
  }

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
      if (openTimerRef.current) clearTimeout(openTimerRef.current)
    },
    [],
  )

  const labels: PeopleMentionLabels = {
    bilibili: t("bilibiliLabel"),
    description: t("descriptionLabel"),
    email: t("emailLabel"),
    fallback: t("fallbackLabel"),
    github: t("githubLabel"),
    panel: t("panelLabel"),
    profile: t("profileLabel"),
    social: t("socialLabel"),
    twitter: t("twitterLabel"),
    website: t("websiteLabel"),
  }

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PeopleMentionTrigger
        containerRef={containerRef}
        onMouseEnter={openDelayed}
        onMouseLeave={closeDelayed}
        person={person}
        profileLabel={labels.profile}
        popupId={popupId}>
        {children}
      </PeopleMentionTrigger>
      <PersonPopoverContent
        labels={labels}
        onMouseEnter={cancelClose}
        onMouseLeave={closeDelayed}
        person={person}
        popupId={popupId}
      />
    </Popover>
  )
}
