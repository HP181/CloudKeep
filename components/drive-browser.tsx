'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, Download, LayoutGrid, List, Share2, Users, ExternalLink, File as FileGeneric, Folder, FolderPlus, HardDrive, Loader2, Pencil, RefreshCw, Trash2, X, Check } from 'lucide-react'
import { ShareDialog } from './share-dialog'
import { createFolder, DriveError, folderUrl, isFolder, listFolder, renameItem, trashItem, type DriveItem } from '@/lib/google-drive'

export type Crumb = { id: string; name: string }
type ViewMode = 'list' | 'grid'
const VIEW_KEY = 'cloudkeep:drive-view'

type Props = {
  getAccessToken: () => Promise<string>
  onAuthError: () => void
  path: Crumb[]
  onNavigate: (path: Crumb[]) => void
  refreshKey: number
  busy: boolean
  onNotice: (message: string) => void
}

function formatBytes(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index > 1 ? 2 : 0)} ${units[index]}`
}

const formatDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function DriveBrowser({ getAccessToken, onAuthError, path, onNavigate, refreshKey, busy, onNotice }: Props) {
  const folder = path[path.length - 1]
  const [items, setItems] = useState<DriveItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [sharing, setSharing] = useState<DriveItem | null>(null)
  const [view, setView] = useState<ViewMode>('list')
  const [brokenThumbs, setBrokenThumbs] = useState<Set<string>>(() => new Set())
  const requestId = useRef(0)

  useEffect(() => {
    const saved = localStorage.getItem(VIEW_KEY)
    if (saved === 'list' || saved === 'grid') setView(saved)
  }, [])

  const describe = useCallback((err: unknown, fallback: string) => {
    if (err instanceof DriveError && err.status === 401) onAuthError()
    return err instanceof Error ? err.message : fallback
  }, [onAuthError])

  const load = useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setError('')
    try {
      const result = await listFolder(await getAccessToken(), folder.id)
      if (id === requestId.current) setItems(result)
    } catch (err) {
      if (id === requestId.current) setError(describe(err, 'Could not load this folder.'))
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [folder.id, getAccessToken, describe])

  useEffect(() => {
    setCreating(false)
    setRenaming(null)
    setConfirmDelete(null)
    load()
  }, [load, refreshKey])

  async function run(key: string, action: (token: string) => Promise<void>, fallback: string) {
    setPending(key)
    try {
      await action(await getAccessToken())
    } catch (err) {
      onNotice(describe(err, fallback))
    } finally {
      setPending(null)
    }
  }

  function submitNewFolder(event: FormEvent) {
    event.preventDefault()
    const name = newFolderName.trim()
    if (!name) return
    run('new-folder', async token => {
      const created = await createFolder(token, name, folder.id)
      setItems(current => [...current, created].sort((a, b) => Number(isFolder(b)) - Number(isFolder(a)) || a.name.localeCompare(b.name, undefined, { numeric: true })))
      setCreating(false)
      setNewFolderName('')
      onNotice(`Folder “${name}” created.`)
    }, 'Could not create the folder.')
  }

  function submitRename(event: FormEvent) {
    event.preventDefault()
    if (!renaming) return
    const name = renaming.name.trim()
    const original = items.find(item => item.id === renaming.id)
    if (!name || name === original?.name) { setRenaming(null); return }
    run(renaming.id, async token => {
      const updated = await renameItem(token, renaming.id, name)
      setItems(current => current.map(item => item.id === updated.id ? updated : item))
      setRenaming(null)
      onNotice(`Renamed to “${name}”.`)
    }, 'Could not rename this item.')
  }

  function remove(item: DriveItem) {
    run(item.id, async token => {
      await trashItem(token, item.id)
      setItems(current => current.filter(entry => entry.id !== item.id))
      setConfirmDelete(null)
      onNotice(`“${item.name}” moved to Google Drive trash.`)
    }, 'Could not delete this item.')
  }

  const folderCount = items.filter(isFolder).length

  function changeView(mode: ViewMode) {
    setView(mode)
    localStorage.setItem(VIEW_KEY, mode)
  }

  const itemIcon = (item: DriveItem, size: number) => isFolder(item)
    ? <Folder size={size}/>
    : item.iconLink ? <img src={item.iconLink} alt="" width={size > 20 ? 28 : 16} height={size > 20 ? 28 : 16}/> : <FileGeneric size={size}/>

  const itemName = (item: DriveItem) => isFolder(item)
    ? <button className={ITEM_NAME} onClick={() => onNavigate([...path, { id: item.id, name: item.name }])} disabled={busy} title={item.name}>{item.name}</button>
    : <a className={ITEM_NAME} href={item.webViewLink} target="_blank" rel="noreferrer" title={item.name}>{item.name}</a>

  const renameForm = (item: DriveItem) => (
    <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={submitRename}>
      <input className={INPUT} autoFocus value={renaming?.name ?? ''} onChange={event => setRenaming({ id: item.id, name: event.target.value })} aria-label={`New name for ${item.name}`} maxLength={255} onKeyDown={event => { if (event.key === 'Escape') setRenaming(null) }}/>
      <button className={`${SOLID_BUTTON} px-2`} type="submit" disabled={pending === item.id} aria-label="Save name">{pending === item.id ? <Loader2 size={14} className="animate-spin"/> : <Check size={14}/>}</button>
      <button className={`${GHOST_BUTTON} px-2`} type="button" onClick={() => setRenaming(null)} aria-label="Cancel rename"><X size={14}/></button>
    </form>
  )

  const deleteConfirm = (item: DriveItem, compact: boolean) => (
    <div className={`flex shrink-0 items-center gap-2 text-[12px] text-danger ${compact ? 'mt-0.5 flex-wrap' : ''}`}>
      <span className={compact ? 'w-full text-[11px]' : 'max-[600px]:hidden'}>{isFolder(item) ? 'Trash folder and its contents?' : 'Move to trash?'}</span>
      <button className={`${SOLID_BUTTON} border-danger bg-danger`} onClick={() => remove(item)} disabled={pending === item.id}>{pending === item.id ? <Loader2 size={14} className="animate-spin"/> : 'Delete'}</button>
      <button className={GHOST_BUTTON} onClick={() => setConfirmDelete(null)}>Cancel</button>
    </div>
  )

  const itemActions = (item: DriveItem, buttonClass: string) => (
    <div className="flex shrink-0 items-center gap-0.5">
      {!isFolder(item) && item.webContentLink && <a className={buttonClass} href={item.webContentLink} title="Download" aria-label={`Download ${item.name}`}><Download size={15}/></a>}
      {item.webViewLink && <a className={buttonClass} href={item.webViewLink} target="_blank" rel="noreferrer" title="Open in Google Drive" aria-label={`Open ${item.name} in Google Drive`}><ExternalLink size={15}/></a>}
      <button className={buttonClass} title="Share" aria-label={`Share ${item.name}`} onClick={() => { setConfirmDelete(null); setRenaming(null); setSharing(item) }} disabled={!!pending}><Share2 size={15}/></button>
      <button className={buttonClass} title="Rename" aria-label={`Rename ${item.name}`} onClick={() => { setConfirmDelete(null); setRenaming({ id: item.id, name: item.name }) }} disabled={busy || !!pending}><Pencil size={15}/></button>
      <button className={`${buttonClass} enabled:hover:bg-danger-soft enabled:hover:text-danger`} title="Delete" aria-label={`Delete ${item.name}`} onClick={() => { setRenaming(null); setConfirmDelete(item.id) }} disabled={busy || !!pending}><Trash2 size={15}/></button>
    </div>
  )

  return (
    <section className="mb-[22px] rounded-2xl border border-line bg-white p-[27px] shadow-card max-[600px]:p-5" aria-labelledby="drive-browser-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-extrabold tracking-[1.3px] text-primary">YOUR DRIVE</div>
          <h2 id="drive-browser-title" className="mt-1.5 text-[20px]">Folders &amp; files</h2>
          <p className="mt-1.5 text-[12px] text-subtle">New uploads go into the folder open here. Only items created with Cloudkeep are shown.</p>
        </div>
        <div className="flex gap-2">
          <button className={`${TOOLBAR_BUTTON} border-border bg-white text-primary`} onClick={load} disabled={loading} title="Refresh"><RefreshCw size={15} className={loading ? 'animate-spin' : ''}/> Refresh</button>
          <button className={`${TOOLBAR_BUTTON} border-primary bg-primary text-white`} onClick={() => { setCreating(true); setNewFolderName('') }} disabled={busy || creating}><FolderPlus size={15}/> New folder</button>
        </div>
      </div>

      <nav className="mt-5 mb-3 flex flex-wrap items-center gap-1 rounded-[10px] bg-[#f6f9fd] px-3 py-2.5 text-[12px] text-subtle" aria-label="Folder path">
        {path.map((crumb, index) => (
          <span key={crumb.id} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight size={14}/>}
            {index === path.length - 1
              ? <strong className="inline-flex items-center gap-[5px] px-1 py-0.5 text-[12px] text-foreground">{index === 0 && <HardDrive size={14}/>} {crumb.name}</strong>
              : <button className="inline-flex items-center gap-[5px] px-1 py-0.5 text-[12px] font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-55" onClick={() => onNavigate(path.slice(0, index + 1))} disabled={busy}>{index === 0 && <HardDrive size={14}/>} {crumb.name}</button>}
          </span>
        ))}
        <a className="ml-auto inline-flex items-center gap-1 font-semibold text-primary no-underline" href={folderUrl(folder.id)} target="_blank" rel="noreferrer">Open in Drive <ExternalLink size={12}/></a>
      </nav>

      {creating && (
        <form className="mb-2.5 flex items-center gap-2 rounded-[10px] border border-dashed border-[#b9cdf6] px-3 py-2.5 text-primary" onSubmit={submitNewFolder}>
          <Folder size={17}/>
          <input className={INPUT} autoFocus value={newFolderName} onChange={event => setNewFolderName(event.target.value)} placeholder="Folder name" aria-label="New folder name" maxLength={255} onKeyDown={event => { if (event.key === 'Escape') setCreating(false) }}/>
          <button className={SOLID_BUTTON} type="submit" disabled={!newFolderName.trim() || pending === 'new-folder'}>{pending === 'new-folder' ? <Loader2 size={14} className="animate-spin"/> : <Check size={14}/>} Create</button>
          <button className={GHOST_BUTTON} type="button" onClick={() => setCreating(false)}>Cancel</button>
        </form>
      )}

      {error ? (
        <div className={`${EMPTY} text-danger`}>{error} <button className="font-bold text-primary" onClick={load}>Try again</button></div>
      ) : loading && !items.length ? (
        <div className={`${EMPTY} text-subtle`}><Loader2 size={18} className="animate-spin"/> Loading…</div>
      ) : !items.length ? (
        <div className={`${EMPTY} text-subtle`}>This folder is empty. Create a folder or upload files below.</div>
      ) : (
        <>
          <div className="mt-1 mb-2 flex items-center justify-between gap-3">
            <span className="text-[11px] text-subtle">{folderCount} {folderCount === 1 ? 'folder' : 'folders'} · {items.length - folderCount} {items.length - folderCount === 1 ? 'file' : 'files'}</span>
            <div className="inline-flex rounded-lg border border-border bg-white p-0.5" role="group" aria-label="View">
              {([['list', List, 'List view'], ['grid', LayoutGrid, 'Grid view']] as const).map(([mode, Icon, label]) => (
                <button key={mode} className={`grid h-7 w-8 place-items-center rounded-md ${view === mode ? 'bg-primary-soft text-primary' : 'text-muted-foreground hover:text-primary'}`} onClick={() => changeView(mode)} aria-pressed={view === mode} aria-label={label} title={label}><Icon size={15}/></button>
              ))}
            </div>
          </div>

          <div className="max-h-[440px] overflow-y-auto overscroll-contain rounded-[10px] [scrollbar-color:#c5d3e8_transparent] [scrollbar-width:thin] max-[600px]:max-h-[60vh]">
            {view === 'list' ? (
              <ul className="rounded-[10px] border border-line">
                {items.map(item => {
                  const folderItem = isFolder(item)
                  return (
                    <li key={item.id} className={`flex min-h-[54px] items-center gap-3 border-t border-line-soft px-3 py-2.5 first:border-t-0 hover:bg-[#fafcff] ${pending === item.id ? 'opacity-60' : ''}`}>
                      <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${folderItem ? 'bg-primary-soft text-primary' : 'bg-[#f1f4f9] text-muted-foreground'}`}>{itemIcon(item, 17)}</span>
                      {renaming?.id === item.id ? renameForm(item) : (
                        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                          {itemName(item)}
                          <span className="flex items-center gap-1 text-[11px] text-subtle max-[600px]:hidden">{item.shared && <><Users size={12} className="text-primary" aria-label="Shared"/> Shared ·</>} {folderItem ? 'Folder' : formatBytes(Number(item.size ?? 0))} · {formatDate(item.modifiedTime)}</span>
                        </div>
                      )}
                      {confirmDelete === item.id ? deleteConfirm(item, false) : renaming?.id !== item.id && itemActions(item, ICON_ACTION)}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3 p-0.5">
                {items.map(item => {
                  const folderItem = isFolder(item)
                  const thumbnail = !folderItem && item.thumbnailLink && !brokenThumbs.has(item.id) ? item.thumbnailLink : null
                  const preview = (
                    <div className={`grid aspect-[4/3] w-full place-items-center overflow-hidden ${folderItem ? 'bg-primary-soft text-primary' : 'bg-[#f6f9fd] text-muted-foreground'}`}>
                      {thumbnail
                        ? <img src={thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setBrokenThumbs(current => new Set(current).add(item.id))}/>
                        : itemIcon(item, 34)}
                    </div>
                  )
                  return (
                    <li key={item.id} className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-white transition-shadow hover:border-[#c5d3e8] hover:shadow-[0_6px_18px_rgba(33,58,95,0.08)] ${pending === item.id ? 'opacity-60' : ''}`}>
                      {folderItem
                        ? <button className="block disabled:cursor-not-allowed" onClick={() => onNavigate([...path, { id: item.id, name: item.name }])} disabled={busy} aria-label={`Open folder ${item.name}`} tabIndex={-1}>{preview}</button>
                        : <a className="block" href={item.webViewLink} target="_blank" rel="noreferrer" aria-label={`Open ${item.name}`} tabIndex={-1}>{preview}</a>}
                      <div className="flex min-w-0 flex-1 flex-col gap-1 border-t border-line-soft p-2.5">
                        {renaming?.id === item.id ? renameForm(item) : (
                          <>
                            {itemName(item)}
                            <span className="flex items-center gap-1 truncate text-[11px] text-subtle">{item.shared && <Users size={12} className="shrink-0 text-primary" aria-label="Shared"/>}{folderItem ? 'Folder' : formatBytes(Number(item.size ?? 0))}</span>
                          </>
                        )}
                        {confirmDelete === item.id
                          ? deleteConfirm(item, true)
                          : renaming?.id !== item.id && <div className="-mx-1 mt-0.5">{itemActions(item, GRID_ACTION)}</div>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
      {sharing && (
        <ShareDialog
          item={sharing}
          getAccessToken={getAccessToken}
          onAuthError={onAuthError}
          onNotice={onNotice}
          onClose={changed => { setSharing(null); if (changed) load() }}
        />
      )}
    </section>
  )
}

const DISABLED = 'disabled:cursor-not-allowed disabled:opacity-55'
const TOOLBAR_BUTTON = `inline-flex items-center gap-1.5 rounded-lg border px-3 py-[9px] text-[12px] font-bold ${DISABLED}`
const SOLID_BUTTON = `inline-flex items-center gap-[5px] rounded-[7px] border border-primary bg-primary px-2.5 py-[7px] text-[12px] font-bold text-white ${DISABLED}`
const GHOST_BUTTON = `inline-flex items-center gap-[5px] rounded-[7px] border border-border bg-white px-2.5 py-[7px] text-[12px] font-bold text-muted-foreground ${DISABLED}`
const INPUT = 'min-w-0 flex-1 rounded-[7px] border border-border px-2.5 py-2 text-[13px] text-foreground outline-none focus:border-primary focus:shadow-[0_0_0_3px_#eef3ff]'
const ITEM_NAME = `truncate text-left text-[13px] font-semibold text-foreground no-underline hover:text-primary hover:underline ${DISABLED}`
const ICON_ACTION = `grid size-8 place-items-center rounded-[7px] text-muted-foreground hover:bg-primary-soft hover:text-primary ${DISABLED}`
const GRID_ACTION = `grid size-7 place-items-center rounded-[7px] text-muted-foreground hover:bg-primary-soft hover:text-primary ${DISABLED}`
const EMPTY = 'flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-border px-3 py-[34px] text-[13px]'
