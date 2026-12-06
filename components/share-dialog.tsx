'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, Copy, Globe, Loader2, Lock, Mail, Send, Share2, Trash2, UserPlus, X } from 'lucide-react'
import {
  createPermission, deletePermission, DriveError, isFolder, listPermissions, updatePermission,
  type DriveItem, type DrivePermission, type ShareRole,
} from '@/lib/google-drive'

type Props = {
  item: DriveItem
  getAccessToken: () => Promise<string>
  onAuthError: () => void
  onClose: (changed: boolean) => void
  onNotice: (message: string) => void
}

const ROLE_LABELS: Record<ShareRole, string> = { reader: 'Viewer', commenter: 'Commenter', writer: 'Editor' }
const ROLES = Object.keys(ROLE_LABELS) as ShareRole[]
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/
const CONTACTS_KEY = 'cloudkeep:share-contacts'

function loadContacts(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter(value => typeof value === 'string') : []
  } catch {
    return []
  }
}

/** Remembers addresses you shared with, to suggest them next time (stored only in this browser). */
function rememberContacts(emails: string[]) {
  const merged = [...new Set([...emails.map(email => email.toLowerCase()), ...loadContacts()])].slice(0, 200)
  localStorage.setItem(CONTACTS_KEY, JSON.stringify(merged))
}

export function ShareDialog({ item, getAccessToken, onAuthError, onClose, onNotice }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const changed = useRef(false)
  const [permissions, setPermissions] = useState<DrivePermission[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [canNativeShare, setCanNativeShare] = useState(false)
  const [savedContacts, setSavedContacts] = useState<string[]>([])

  // "Add people" form
  const [people, setPeople] = useState<string[]>([])
  const [peopleRole, setPeopleRole] = useState<ShareRole>('reader')
  const [notify, setNotify] = useState(true)
  const [peopleMessage, setPeopleMessage] = useState('')

  // "Send link by email" form
  const [recipients, setRecipients] = useState<string[]>([])
  const [linkMessage, setLinkMessage] = useState('')

  const folder = isFolder(item)
  const kind = folder ? 'folder' : 'file'
  const link = item.webViewLink ?? ''
  const anyone = permissions?.find(permission => permission.type === 'anyone')
  const members = (permissions ?? []).filter(permission => permission.type !== 'anyone')
    .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))

  const suggestions = useMemo(() => {
    const fromAccess = (permissions ?? []).flatMap(permission => permission.emailAddress ? [permission.emailAddress.toLowerCase()] : [])
    return [...new Set([...savedContacts, ...fromAccess])]
  }, [permissions, savedContacts])

  useEffect(() => {
    dialogRef.current?.showModal()
    setSavedContacts(loadContacts())
    setCanNativeShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function')
  }, [])

  useEffect(() => {
    let cancelled = false
    getAccessToken()
      .then(token => listPermissions(token, item.id))
      .then(result => { if (!cancelled) setPermissions(result) })
      .catch(err => { if (!cancelled) setError(describe(err, 'Could not load sharing settings.')) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  function describe(err: unknown, fallback: string) {
    if (err instanceof DriveError && err.status === 401) onAuthError()
    return err instanceof Error ? err.message : fallback
  }

  async function run(key: string, action: (token: string) => Promise<void>, fallback: string) {
    setBusy(key)
    setError('')
    try {
      await action(await getAccessToken())
      changed.current = true
    } catch (err) {
      setError(describe(err, fallback))
    } finally {
      setBusy(null)
    }
  }

  function setGeneralAccess(value: 'restricted' | 'anyone') {
    if (value === 'restricted' && anyone) {
      run('general', async token => {
        await deletePermission(token, item.id, anyone.id)
        setPermissions(current => current?.filter(permission => permission.id !== anyone.id) ?? null)
      }, 'Could not restrict access.')
    } else if (value === 'anyone' && !anyone) {
      run('general', async token => {
        const created = await createPermission(token, item.id, { type: 'anyone', role: 'reader' })
        setPermissions(current => [...(current ?? []), created])
      }, 'Could not turn on link sharing. Your Google Workspace admin may block public links.')
    }
  }

  function changeRole(permission: DrivePermission, role: ShareRole) {
    run(permission.id, async token => {
      const updated = await updatePermission(token, item.id, permission.id, role)
      setPermissions(current => current?.map(entry => entry.id === updated.id ? updated : entry) ?? null)
    }, 'Could not change the role.')
  }

  function removeAccess(permission: DrivePermission) {
    run(permission.id, async token => {
      await deletePermission(token, item.id, permission.id)
      setPermissions(current => current?.filter(entry => entry.id !== permission.id) ?? null)
    }, 'Could not remove access.')
  }

  function addPeople() {
    if (!people.length) return
    run('people', async token => {
      const created: DrivePermission[] = []
      for (const emailAddress of people) {
        created.push(await createPermission(token, item.id, { type: 'user', role: peopleRole, emailAddress }, { notify, message: peopleMessage.trim() }))
      }
      setPermissions(current => [...(current ?? []).filter(entry => !created.some(c => c.id === entry.id)), ...created])
      rememberContacts(people)
      setSavedContacts(loadContacts())
      onNotice(`Shared “${item.name}” with ${people.length === 1 ? people[0] : `${people.length} people`}${notify ? '. Google has emailed them.' : ' without notifying them.'}`)
      setPeople([])
      setPeopleMessage('')
    }, 'Could not share with these people.')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy automatically. Select the link and copy it.')
    }
  }

  const mailSubject = `Shared with you: ${item.name}`
  const mailBody = `${linkMessage.trim() ? `${linkMessage.trim()}\n\n` : ''}I've shared the ${kind} “${item.name}” with you on Google Drive:\n${link}\n`
  const mailto = `mailto:${recipients.join(',')}?subject=${encodeURIComponent(mailSubject)}&body=${encodeURIComponent(mailBody)}`

  async function nativeShare() {
    try {
      await navigator.share({ title: item.name, text: linkMessage.trim() || `“${item.name}” on Google Drive`, url: link })
    } catch {
      // user dismissed the share sheet
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => onClose(changed.current)}
      onClick={event => { if (event.target === dialogRef.current) dialogRef.current?.close() }}
      className="m-auto w-[min(560px,calc(100vw-24px))] max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl border border-line bg-white p-0 text-foreground shadow-card backdrop:bg-[#152944]/40"
      aria-labelledby="share-title"
    >
      <div className="p-6 max-[420px]:p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold tracking-[1.3px] text-primary">SHARE {kind.toUpperCase()}</div>
            <h2 id="share-title" className="mt-1.5 truncate text-[19px] tracking-[-0.5px]">“{item.name}”</h2>
          </div>
          <button className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-primary-soft hover:text-primary" onClick={() => dialogRef.current?.close()} aria-label="Close"><X size={17}/></button>
        </div>

        {error && <div className="mt-4 rounded-[10px] bg-danger-soft px-3 py-2.5 text-[12px] text-danger" role="alert">{error}</div>}

        {/* Add people */}
        <section className="mt-5">
          <h3 className={SECTION_TITLE}><UserPlus size={15}/> Add people</h3>
          <div className="mt-2 flex gap-2 max-[480px]:flex-col">
            <EmailChips id="share-people" emails={people} onChange={setPeople} suggestions={suggestions} placeholder="Add email addresses"/>
            <RoleSelect value={peopleRole} onChange={setPeopleRole} label="Role for new people"/>
          </div>
          {people.length > 0 && (
            <div className="mt-2.5 flex flex-col gap-2.5">
              <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                <input type="checkbox" className="size-4 accent-primary" checked={notify} onChange={event => setNotify(event.target.checked)}/>
                Notify people (Google sends them an email with the link)
              </label>
              {notify && <textarea className={`${FIELD} min-h-[70px] resize-y`} value={peopleMessage} onChange={event => setPeopleMessage(event.target.value)} placeholder="Message (optional)" aria-label="Message for the invitation email" maxLength={1000}/>}
              <div className="flex justify-end">
                <button className={PRIMARY} onClick={addPeople} disabled={busy === 'people'}>{busy === 'people' ? <Loader2 size={15} className="animate-spin"/> : <Send size={15}/>} {notify ? 'Share & notify' : 'Share'}</button>
              </div>
            </div>
          )}
        </section>

        {/* People with access */}
        <section className="mt-5">
          <h3 className={SECTION_TITLE}>People with access</h3>
          {!permissions ? (
            <div className="mt-2 flex items-center gap-2 text-[12px] text-subtle"><Loader2 size={14} className="animate-spin"/> Loading…</div>
          ) : (
            <ul className="mt-2 flex flex-col">
              {members.map(permission => {
                const name = permission.displayName || permission.emailAddress || permission.domain || 'Unknown'
                return (
                  <li key={permission.id} className={`flex items-center gap-3 py-2 ${busy === permission.id ? 'opacity-60' : ''}`}>
                    {permission.photoLink
                      ? <img src={permission.photoLink} alt="" className="size-8 shrink-0 rounded-full" referrerPolicy="no-referrer"/>
                      : <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[12px] font-bold text-primary">{name.charAt(0).toUpperCase()}</span>}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] font-semibold">{name}</span>
                      {permission.emailAddress && permission.displayName && <span className="truncate text-[11px] text-subtle">{permission.emailAddress}</span>}
                    </div>
                    {permission.role === 'owner' || !ROLES.includes(permission.role as ShareRole)
                      ? <span className="text-[12px] text-subtle">{permission.role === 'owner' ? 'Owner' : permission.role}</span>
                      : (
                        <>
                          <RoleSelect value={permission.role as ShareRole} onChange={role => changeRole(permission, role)} label={`Role for ${name}`} disabled={!!busy}/>
                          <button className="grid size-8 shrink-0 place-items-center rounded-[7px] text-muted-foreground enabled:hover:bg-danger-soft enabled:hover:text-danger disabled:opacity-55" onClick={() => removeAccess(permission)} disabled={!!busy} aria-label={`Remove ${name}`} title="Remove access"><Trash2 size={15}/></button>
                        </>
                      )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* General access */}
        <section className="mt-5">
          <h3 className={SECTION_TITLE}>General access</h3>
          <div className="mt-2 flex items-center gap-3 rounded-[10px] border border-line p-3">
            <span className={`grid size-9 shrink-0 place-items-center rounded-full ${anyone ? 'bg-[#e6f4ea] text-[#1e8e3e]' : 'bg-[#f1f4f9] text-muted-foreground'}`}>{anyone ? <Globe size={17}/> : <Lock size={17}/>}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <select
                className="w-fit rounded-md bg-transparent py-0.5 text-[13px] font-semibold outline-none hover:bg-primary-soft disabled:opacity-55"
                value={anyone ? 'anyone' : 'restricted'}
                onChange={event => setGeneralAccess(event.target.value as 'restricted' | 'anyone')}
                disabled={!permissions || busy === 'general'}
                aria-label="General access"
              >
                <option value="restricted">Restricted</option>
                <option value="anyone">Anyone with the link</option>
              </select>
              <span className="text-[11px] text-subtle">{anyone ? `Anyone on the internet with the link can ${anyone.role === 'writer' ? 'edit' : anyone.role === 'commenter' ? 'comment' : 'view'}` : 'Only people with access can open with the link'}</span>
            </div>
            {busy === 'general' && <Loader2 size={15} className="animate-spin text-primary"/>}
            {anyone && <RoleSelect value={anyone.role as ShareRole} onChange={role => changeRole(anyone, role)} label="Role for anyone with the link" disabled={!!busy}/>}
          </div>

          <div className="mt-2.5 flex gap-2">
            <input className={`${FIELD} text-subtle`} value={link} readOnly aria-label="Link" onFocus={event => event.target.select()}/>
            <button className={SECONDARY} onClick={copyLink}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? 'Copied' : 'Copy link'}</button>
          </div>
        </section>

        {/* Send link by email */}
        <section className="mt-5 rounded-[12px] bg-[#f6f9fd] p-4">
          <h3 className={SECTION_TITLE}><Mail size={15}/> Send link by email</h3>
          <p className="mt-1 text-[11px] leading-[1.5] text-subtle">Opens your email app with the link filled in. Nothing is sent until you press send there.</p>
          {!anyone && permissions && (
            <p className="mt-2 rounded-lg bg-[#fff6e5] px-2.5 py-2 text-[11px] leading-[1.5] text-[#8a5a00]">
              Access is <strong>Restricted</strong>, so recipients can only open the link if you add them under “Add people”, or switch General access to “Anyone with the link”.
            </p>
          )}
          <div className="mt-2.5 flex flex-col gap-2">
            <EmailChips id="share-recipients" emails={recipients} onChange={setRecipients} suggestions={suggestions} placeholder="Recipients"/>
            <textarea className={`${FIELD} min-h-[60px] resize-y`} value={linkMessage} onChange={event => setLinkMessage(event.target.value)} placeholder="Message (optional)" aria-label="Message to include with the link" maxLength={1000}/>
            <div className="flex flex-wrap justify-end gap-2">
              {canNativeShare && <button className={SECONDARY} onClick={nativeShare}><Share2 size={15}/> Share via…</button>}
              <a
                className={`${PRIMARY} ${recipients.length ? '' : 'pointer-events-none opacity-55'}`}
                href={recipients.length ? mailto : undefined}
                aria-disabled={!recipients.length}
                onClick={() => { rememberContacts(recipients); setSavedContacts(loadContacts()) }}
              >
                <Mail size={15}/> Compose email
              </a>
            </div>
          </div>
        </section>
      </div>
    </dialog>
  )
}

function RoleSelect({ value, onChange, label, disabled }: { value: ShareRole; onChange: (role: ShareRole) => void; label: string; disabled?: boolean }) {
  return (
    <select className="h-9 shrink-0 rounded-lg border border-border bg-white px-2 text-[12px] font-semibold text-foreground outline-none focus:border-primary disabled:opacity-55" value={value} onChange={event => onChange(event.target.value as ShareRole)} aria-label={label} disabled={disabled}>
      {ROLES.map(role => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
    </select>
  )
}

/** Email input that turns addresses into chips (Enter, comma, space or paste) with suggestions from past shares. */
function EmailChips({ id, emails, onChange, suggestions, placeholder }: { id: string; emails: string[]; onChange: (emails: string[]) => void; suggestions: string[]; placeholder: string }) {
  const [draft, setDraft] = useState('')
  const [invalid, setInvalid] = useState('')

  function commit(text: string) {
    const parts = text.split(/[\s,;]+/).map(part => part.trim().toLowerCase()).filter(Boolean)
    if (!parts.length) return
    const bad = parts.filter(part => !EMAIL_RE.test(part))
    const good = parts.filter(part => EMAIL_RE.test(part) && !emails.includes(part))
    if (good.length) onChange([...emails, ...new Set(good)])
    setInvalid(bad.length ? `Not a valid email: ${bad.join(', ')}` : '')
    setDraft(bad.join(', '))
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (['Enter', ',', ';', ' '].includes(event.key) && draft.trim()) {
      event.preventDefault()
      commit(draft)
    } else if (event.key === 'Backspace' && !draft && emails.length) {
      onChange(emails.slice(0, -1))
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-white px-2 py-1 focus-within:border-primary focus-within:shadow-[0_0_0_3px_#eef3ff]">
        {emails.map(email => (
          <span key={email} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary-soft py-0.5 pr-1 pl-2.5 text-[12px] text-primary">
            <span className="truncate">{email}</span>
            <button className="grid size-4 place-items-center rounded-full hover:bg-primary hover:text-white" onClick={() => onChange(emails.filter(entry => entry !== email))} aria-label={`Remove ${email}`}><X size={11}/></button>
          </span>
        ))}
        <input
          className="min-w-[140px] flex-1 bg-transparent py-1 text-[13px] outline-none"
          list={`${id}-suggestions`}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={draft}
          onChange={event => {
            const value = event.target.value
            // Picking a suggestion from the datalist fills the whole value: turn it into a chip right away.
            if (suggestions.includes(value.trim().toLowerCase())) commit(value)
            else setDraft(value)
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft.trim() && commit(draft)}
          onPaste={event => {
            const text = event.clipboardData.getData('text')
            if (/[\s,;]/.test(text.trim())) { event.preventDefault(); commit(text) }
          }}
          placeholder={emails.length ? '' : placeholder}
          aria-label={placeholder}
        />
        <datalist id={`${id}-suggestions`}>
          {suggestions.filter(email => !emails.includes(email)).map(email => <option key={email} value={email}/>)}
        </datalist>
      </div>
      {invalid && <span className="text-[11px] text-danger">{invalid}</span>}
    </div>
  )
}

const SECTION_TITLE = 'flex items-center gap-1.5 text-[13px] font-bold'
const FIELD = 'w-full min-w-0 rounded-lg border border-border bg-white px-2.5 py-2 text-[13px] text-foreground outline-none focus:border-primary focus:shadow-[0_0_0_3px_#eef3ff]'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12px] font-bold text-white no-underline hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60'
const SECONDARY = 'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-[12px] font-bold text-primary hover:bg-primary-soft'
