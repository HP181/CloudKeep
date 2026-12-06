'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ExternalLink, HardDrive, Loader2, LogOut } from 'lucide-react'
import type { DriveUser } from '@/lib/use-drive-session'

type Props = {
  user: DriveUser | null
  disconnectDisabled: boolean
  onDisconnect: () => Promise<void> | void
}

function Avatar({ user, size }: { user: DriveUser | null; size: number }) {
  const [broken, setBroken] = useState(false)
  const label = (user?.name || user?.email || '?').trim()
  const initials = label.split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join('')
  return user?.picture && !broken
    ? <img src={user.picture} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }}/>
    : <span className="grid shrink-0 place-items-center rounded-full bg-primary font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.4 }}>{initials}</span>
}

/** Header chip showing the connected Google account; opens a menu with account details and Disconnect. */
export function ProfileMenu({ user, disconnectDisabled, onDisconnect }: Props) {
  const [open, setOpen] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const firstName = user?.name?.split(' ')[0] || user?.email || 'Account'

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false) }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function disconnect() {
    setDisconnecting(true)
    try {
      await onDisconnect()
      setOpen(false)
    } finally {
      setDisconnecting(false)
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        className={`group flex items-center gap-2 rounded-full border bg-white py-1 pr-2.5 pl-1 text-[12px] font-bold text-foreground transition-all duration-200 hover:border-primary/40 hover:bg-primary-soft hover:shadow-[0_4px_14px_rgba(52,105,232,0.15)] ${open ? 'border-primary/40 bg-primary-soft shadow-[0_4px_14px_rgba(52,105,232,0.15)]' : 'border-border'}`}
        onClick={() => setOpen(value => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Google account: ${user?.email ?? 'connected'}`}
      >
        <span className="relative">
          <Avatar user={user} size={30}/>
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-white bg-[#1e8e3e]" aria-hidden="true"/>
        </span>
        <span className="max-w-[120px] truncate max-[420px]:hidden">{firstName}</span>
        <ChevronDown size={14} className={`text-muted-foreground transition-transform duration-200 group-hover:text-primary ${open ? 'rotate-180' : ''}`}/>
      </button>

      {open && (
        <div role="menu" className="absolute top-[calc(100%+8px)] right-0 z-50 w-[272px] origin-top-right animate-[menu-in_140ms_ease-out] rounded-2xl border border-line bg-white p-2 shadow-[0_18px_50px_rgba(21,41,68,0.16)]">
          <div className="flex items-center gap-3 rounded-xl p-3">
            <Avatar user={user} size={42}/>
            <div className="flex min-w-0 flex-col">
              <strong className="truncate text-[13px]">{user?.name || 'Google account'}</strong>
              {user?.email && <span className="truncate text-[11px] text-subtle">{user.email}</span>}
            </div>
          </div>
          <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg bg-[#e6f4ea] px-2.5 py-1.5 text-[11px] font-semibold text-[#1e7e34]">
            <HardDrive size={13}/> Connected to Google Drive
          </div>
          <a role="menuitem" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold text-foreground no-underline transition-colors hover:bg-primary-soft hover:text-primary">
            <ExternalLink size={15}/> Open Google Drive
          </a>
          <div className="my-1 h-px bg-line-soft"/>
          <button
            role="menuitem"
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13px] font-semibold text-danger transition-colors enabled:hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-55"
            onClick={disconnect}
            disabled={disconnectDisabled || disconnecting}
            title={disconnectDisabled ? 'Wait for the transfer to finish' : undefined}
          >
            {disconnecting ? <Loader2 size={15} className="animate-spin"/> : <LogOut size={15}/>} Disconnect
          </button>
        </div>
      )}
    </div>
  )
}
