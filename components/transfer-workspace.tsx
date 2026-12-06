'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Cloud, FolderUp, ExternalLink, File as FileGeneric, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, Files, FolderOpen, HardDrive, Images, Info, Loader2, LockKeyhole, LogOut, Plus, ShieldCheck, Sparkles, Upload, X } from 'lucide-react'
import { DriveError, findOrCreateFolder, folderUrl, uploadFileToDrive } from '@/lib/google-drive'
import { folderPaths, fromDataTransfer, fromFileList, pickedKey, type PickedFile } from '@/lib/picked-files'
import { useDriveSession } from '@/lib/use-drive-session'
import { DriveBrowser, type Crumb } from './drive-browser'
import { ProfileMenu } from './profile-menu'

const UPLOAD_CONCURRENCY = 3
const ROOT: Crumb = { id: 'root', name: 'My Drive' }
const PATH_KEY = 'cloudkeep:drive-path'

const DRIVE_ERRORS: Record<string, string> = {
  access_denied: 'Google Drive access was not granted.',
  not_configured: 'Google Drive is not configured on the server: set NEXT_PUBLIC_GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and SESSION_SECRET in .env.local, then restart the dev server.',
  invalid_state: 'The sign-in attempt expired or was tampered with. Please try connecting again.',
  drive_permission_missing: 'Please allow access to Google Drive files on the Google consent screen (tick the Drive checkbox).',
  no_refresh_token: 'Google did not return a long-lived token. Remove Cloudkeep from your Google account permissions and connect again.',
}

function FileTypeIcon({ file, size }: { file: File; size: number }) {
  const type = file.type
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (type.startsWith('image/')) return <FileImage size={size}/>
  if (type.startsWith('video/')) return <FileVideo size={size}/>
  if (type.startsWith('audio/')) return <FileAudio size={size}/>
  if (/sheet|excel|csv/.test(type) || ['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return <FileSpreadsheet size={size}/>
  if (/zip|rar|7z|tar|gzip/.test(type) || ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return <FileArchive size={size}/>
  if (type === 'application/pdf' || type.startsWith('text/') || /word|document|presentation|powerpoint/.test(type) || ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'ppt', 'pptx', 'md'].includes(ext)) return <FileText size={size}/>
  return <FileGeneric size={size}/>
}

const plural = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`

type TransferState = {
  status: 'idle' | 'preparing' | 'uploading' | 'done' | 'cancelled'
  completed: number
  failed: { name: string; reason: string }[]
  uploadedBytes: number
  totalBytes: number
  folder?: Crumb
}
const IDLE_TRANSFER: TransferState = { status: 'idle', completed: 0, failed: [], uploadedBytes: 0, totalBytes: 0 }

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index > 1 ? 2 : 0)} ${units[index]}`
}

export function TransferWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [canPickFolder, setCanPickFolder] = useState(false)
  const [files, setFiles] = useState<PickedFile[]>([])
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const drive = useDriveSession()
  const [path, setPath] = useState<Crumb[]>([ROOT])
  const [refreshKey, setRefreshKey] = useState(0)
  const [transfer, setTransfer] = useState<TransferState>(IDLE_TRANSFER)
  const abortRef = useRef<AbortController | null>(null)
  const totalSize = files.reduce((total, { file }) => total + file.size, 0)
  const selectedFolders = folderPaths(files).length
  const connected = drive.status === 'connected'
  const uploading = transfer.status === 'uploading' || transfer.status === 'preparing'
  const currentFolder = path[path.length - 1]

  // Show the result of the Google sign-in redirect, then clean the URL. Restore the last opened folder.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const error = params.get('drive_error')
    if (params.get('drive') === 'connected') setNotice('Google Drive connected. Your connection stays active until you disconnect.')
    else if (error) setNotice(DRIVE_ERRORS[error] ?? `Could not connect Google Drive (${error}).`)
    if (params.has('drive') || error) window.history.replaceState(null, '', window.location.pathname)
    try {
      const saved = JSON.parse(localStorage.getItem(PATH_KEY) ?? 'null')
      if (Array.isArray(saved) && saved[0]?.id === 'root') setPath(saved)
    } catch {}
  }, [])

  const navigate = useCallback((next: Crumb[]) => {
    setPath(next)
    localStorage.setItem(PATH_KEY, JSON.stringify(next))
  }, [])

  // Drive said 401 although we had a token: drop it and re-check the session (flips to disconnected if revoked).
  const { invalidate, getAccessToken } = drive
  const onAuthError = useCallback(() => {
    invalidate()
    getAccessToken().catch(() => setNotice('Your Google Drive access was revoked or expired. Please connect again.'))
  }, [invalidate, getAccessToken])

  async function disconnectDrive() {
    if (uploading) return
    await drive.disconnect()
    navigate([ROOT])
    setTransfer(IDLE_TRANSFER)
    setNotice('Disconnected from Google Drive.')
  }

  async function startTransfer() {
    if (!files.length) { setNotice('Add some files first.'); return }
    if (!connected) { setNotice('Please connect Google Drive first.'); return }

    const target = currentFolder
    const queue = [...files]
    const progress = new Array<number>(queue.length).fill(0)
    const controller = new AbortController()
    abortRef.current = controller
    setNotice('')
    setTransfer({ ...IDLE_TRANSFER, status: 'preparing', totalBytes: totalSize, folder: target })

    // Recreate the picked folder structure inside the target folder (parents first), reusing folders that already exist.
    const folderIds = new Map<string, string>([['', target.id]])
    try {
      for (const path of folderPaths(queue)) {
        if (controller.signal.aborted) break
        const slash = path.lastIndexOf('/')
        const parentId = folderIds.get(slash === -1 ? '' : path.slice(0, slash))!
        const created = await findOrCreateFolder(await getAccessToken(), path.slice(slash + 1), parentId)
        folderIds.set(path, created.id)
      }
    } catch (error) {
      if (error instanceof DriveError && error.status === 401) onAuthError()
      setTransfer(IDLE_TRANSFER)
      setNotice(error instanceof Error ? `Could not create folders in Drive: ${error.message}` : 'Could not create folders in Drive.')
      abortRef.current = null
      return
    }
    setTransfer(current => ({ ...current, status: controller.signal.aborted ? 'cancelled' : 'uploading' }))

    const uploaded = new Set<PickedFile>()
    let next = 0
    const worker = async () => {
      while (next < queue.length && !controller.signal.aborted) {
        const index = next++
        const picked = queue[index]
        const { file } = picked
        try {
          // Fetch the token per file so long transfers keep working after the 1-hour access token expires.
          const accessToken = await getAccessToken()
          await uploadFileToDrive(accessToken, file, folderIds.get(picked.dir) ?? target.id, loaded => {
            progress[index] = loaded
            const uploadedBytes = progress.reduce((a, b) => a + b, 0)
            setTransfer(current => ({ ...current, uploadedBytes }))
          }, controller.signal)
          uploaded.add(picked)
          setTransfer(current => ({ ...current, completed: current.completed + 1 }))
        } catch (error) {
          if (controller.signal.aborted) return
          progress[index] = 0
          if (error instanceof DriveError && error.status === 401) { controller.abort(); onAuthError() }
          setTransfer(current => ({ ...current, failed: [...current.failed, { name: picked.dir ? `${picked.dir}/${file.name}` : file.name, reason: error instanceof Error ? error.message : 'Upload failed' }] }))
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, worker))

    // Keep only files that did not make it, so the user can retry them.
    setFiles(current => current.filter(picked => !uploaded.has(picked)))
    setTransfer(current => ({ ...current, status: controller.signal.aborted ? 'cancelled' : 'done' }))
    setRefreshKey(key => key + 1)
    abortRef.current = null
  }

  function cancelTransfer() {
    abortRef.current?.abort()
  }

  const connectButton = (className: string, label: string) => drive.status === 'loading'
    ? <button className={className} disabled><Loader2 size={15} className="animate-spin"/> Checking…</button>
    : connected
      ? <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4ea] px-3 py-1.5 text-[12px] font-bold text-[#1e7e34]"><Check size={14}/> Connected</span>
      : <button className={className} onClick={drive.connect}>{label} <ArrowRight size={15}/></button>
  const percent = transfer.totalBytes ? Math.round((transfer.uploadedBytes / transfer.totalBytes) * 100) : 0

  // Folder picking (webkitdirectory) has no per-pick item cap, unlike phone gallery pickers (often 500 items).
  useEffect(() => {
    const input = folderInputRef.current
    if (input && 'webkitdirectory' in input) {
      input.setAttribute('webkitdirectory', '')
      setCanPickFolder(true)
    }
  }, [])

  // Picks add up: each "Choose files" adds to the selection, and the same file picked twice is only kept once.
  function addFiles(candidates: PickedFile[]) {
    if (!candidates.length) {
      setNotice('Those items could not be added. Pick files, or a folder that contains files.')
      return
    }
    const seen = new Set(files.map(pickedKey))
    const added = candidates.filter(picked => {
      const key = pickedKey(picked)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const skipped = candidates.length - added.length
    if (added.length) setFiles(current => [...current, ...added])
    const total = files.length + added.length
    setNotice(
      `${added.length ? `${plural(added.length)} added` : 'No new files added'}${skipped ? ` (${skipped} already selected)` : ''}. ` +
      `${plural(total)} selected in total. Your phone's gallery may limit each pick to about 500 items, so tap “Add more files” as often as you need.`,
    )
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-[76px] items-center justify-between border-b border-[#e6edf5] bg-white px-[max(5%,calc((100vw_-_1280px)/2))] max-[760px]:h-[68px]">
        <a className="flex items-center gap-[9px] text-[23px] font-[750] tracking-[-1px] text-foreground no-underline" href="/" aria-label="Cloudkeep home">
          <span className="grid size-[33px] place-items-center rounded-[11px] bg-primary text-white"><Cloud size={20} strokeWidth={2.4}/></span>
          <span>cloudkeep<span className="text-primary">.</span></span>
        </a>
        <div className="flex items-center gap-7">
          <span className="flex items-center gap-[9px] text-[12px] font-semibold text-muted-foreground max-[760px]:hidden"><LockKeyhole size={14}/> Private by design</span>
          {connected
            ? <ProfileMenu user={drive.user} disconnectDisabled={uploading} onDisconnect={disconnectDrive}/>
            : connectButton('flex items-center gap-[9px] rounded-lg border border-border bg-white px-3.5 py-2.5 text-[12px] font-bold text-foreground transition-all duration-200 enabled:hover:border-primary/40 enabled:hover:bg-primary-soft enabled:hover:text-primary enabled:hover:shadow-[0_4px_14px_rgba(52,105,232,0.15)] disabled:cursor-not-allowed disabled:opacity-60 max-[420px]:text-[11px]', 'Connect Drive')}
        </div>
      </header>

      <main className="mx-auto w-[min(1120px,90%)] flex-1 pt-[61px] pb-[45px] max-[760px]:pt-[43px]">
        <div className="mb-10 text-center max-[760px]:mb-7">
          <div className={`${SMALL_LABEL} flex items-center justify-center gap-2 text-[10px]`}><span className="size-[7px] rounded-full bg-primary"/> YOUR FILES, SAFELY MOVED</div>
          <h1 className="my-4 text-[clamp(38px,4vw,55px)] font-[750] leading-[1.08] tracking-[-2.4px] max-[760px]:text-[40px]">Make room for<br/><span className="text-primary">more memories.</span></h1>
          <p className="mx-auto max-w-[480px] text-[15px] leading-[1.65] text-muted-foreground">Bring your photos, videos, documents and PDFs together in Google Drive, without the hassle. Pick your files and let them find their new home.</p>
        </div>

        {connected && <DriveBrowser getAccessToken={getAccessToken} onAuthError={onAuthError} path={path} onNavigate={navigate} refreshKey={refreshKey} busy={uploading} onNotice={setNotice}/>}

        <div className="grid grid-cols-[minmax(0,1.36fr)_minmax(290px,0.85fr)] items-stretch gap-[22px] max-[760px]:grid-cols-1">
          <section className={`${CARD} p-[27px] max-[420px]:p-5`} aria-labelledby="transfer-title">
            <div className="flex justify-between gap-3">
              <div>
                <div className={`${SMALL_LABEL} text-[10px]`}>YOUR TRANSFER</div>
                <h2 id="transfer-title" className="mt-2 mb-[5px] text-[21px] tracking-[-0.7px] max-[420px]:text-[19px]">Let&apos;s get your files there.</h2>
                <p className="text-[13px] text-muted-foreground">Two simple steps. One less thing to worry about.</p>
              </div>
              <span className="grid size-[38px] place-items-center rounded-[11px] bg-primary-soft text-primary"><Sparkles size={19}/></span>
            </div>

            <div className="mt-[25px] mb-[17px] flex items-center gap-[11px]">
              <Step active={!!files.length || !connected} done={!!files.length} number={1} label="Add files"/>
              <div className="h-px flex-1 bg-[#e4ebf4]"/>
              <Step active={!!files.length || connected} done={connected} number={2} label="Connect Drive"/>
            </div>

            <div
              className={`flex min-h-[249px] flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed p-5 text-center ${dragging ? 'border-primary bg-primary-soft' : 'border-[#b7c9e7] bg-[#f8faff]'}`}
              onDragOver={event => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={event => {
                event.preventDefault()
                setDragging(false)
                if (uploading) return
                setNotice('Reading dropped files…')
                fromDataTransfer(event.dataTransfer).then(addFiles).catch(() => setNotice('Some dropped items could not be read. Try “Choose folder” instead.'))
              }}
            >
              <div className="relative mb-2 h-[58px] w-[76px]">
                <span className="absolute top-[5px] left-[6px] grid h-[45px] w-[49px] -rotate-12 place-items-center rounded-[9px] bg-[#dce8ff] text-[#8da9eb]"><Files size={25}/></span>
                <span className="absolute top-[5px] right-[7px] grid h-[45px] w-[49px] rotate-[9deg] place-items-center rounded-[9px] border border-border bg-white text-primary shadow-[0_4px_12px_rgba(39,77,150,0.1)]"><FileText size={28}/></span>
                <span className="absolute right-0 bottom-[2px] grid size-[25px] place-items-center rounded-full border-2 border-[#f8faff] bg-primary text-white"><Plus size={15}/></span>
              </div>
              <h3 className="mt-[3px] mb-[5px] text-[16px] tracking-[-0.3px]">Drop your files or folders here</h3>
              <p className="mb-4 text-[12px] text-muted-foreground">or choose them from your device</p>
              <input ref={inputRef} type="file" multiple className="sr-only" aria-label="Choose files" onChange={event => { if (event.target.files) addFiles(fromFileList(event.target.files)); event.target.value = '' }}/>
              <input ref={folderInputRef} type="file" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={event => { if (event.target.files) addFiles(fromFileList(event.target.files)); event.target.value = '' }}/>
              <div className="flex flex-wrap justify-center gap-2">
                <button className={PRIMARY_BUTTON} onClick={() => inputRef.current?.click()} disabled={uploading}><Plus size={17}/> {files.length ? 'Add more files' : 'Choose files'}</button>
                {canPickFolder && <button className="inline-flex items-center gap-[7px] rounded-lg border border-border bg-white px-[18px] py-[11px] text-[12px] font-bold text-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-60" onClick={() => folderInputRef.current?.click()} disabled={uploading}><FolderUp size={17}/> {files.length ? 'Add a folder' : 'Upload a folder'}</button>}
              </div>
              <span className="mt-3 text-[11px] text-subtle">Photos, videos, documents, PDFs &amp; any other file type</span>
              <span className="mt-1 max-w-[360px] text-[11px] leading-[1.5] text-subtle">No limit on how many: picks add up. Phone galleries cap each pick at ~500, so tap again for more, or pick from the <strong>Files</strong> app or upload a whole folder. Folders keep their structure in Drive.</span>
            </div>

            {files.length > 0 && (
              <div className="mt-[14px] rounded-[10px] border border-line p-[14px]">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col gap-1">
                    <strong className="text-[13px]">{plural(files.length)} selected{selectedFolders ? ` in ${selectedFolders} ${selectedFolders === 1 ? 'folder' : 'folders'}` : ''}</strong>
                    <span className="text-[11px] text-subtle">{formatBytes(totalSize)} total</span>
                  </div>
                  <button className={TEXT_BUTTON} disabled={uploading} onClick={() => { setFiles([]); setNotice('Selection cleared.') }}>Clear all</button>
                </div>
                <SelectedList files={files} disabled={uploading} onRemove={index => setFiles(current => current.filter((_, i) => i !== index))}/>
              </div>
            )}

            <div className="flex items-center gap-3 py-5">
              <div className={ICON_TILE}><HardDrive size={20}/></div>
              <div className="flex flex-1 flex-col gap-[5px]">
                <strong className="text-[13px]">{connected ? 'Google Drive connected' : 'Connect Google Drive'}</strong>
                <span className="text-[11px] text-subtle">{connected ? (drive.user?.email ? `${drive.user.name} · ${drive.user.email}` : 'Ready to receive your files') : 'Choose where your files go'}</span>
              </div>
              {connectButton('inline-flex items-center gap-[7px] rounded-lg border border-border bg-white px-3 py-[9px] text-[12px] font-bold text-primary transition-all duration-200 enabled:hover:border-primary/40 enabled:hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-60', 'Connect')}
            </div>

            {connected && files.length > 0 && !uploading && <button className={`${PRIMARY_BUTTON} mb-[18px] w-full justify-center`} onClick={startTransfer}><Upload size={17}/> Upload {plural(files.length)} to “{currentFolder.name}”</button>}

            {transfer.status !== 'idle' && (
              <div className="mb-[18px] rounded-[10px] border border-line p-[14px]" aria-live="polite">
                <div className="flex items-center justify-between gap-2.5">
                  <strong className="text-[13px]">{transfer.status === 'preparing' ? 'Creating folders in Google Drive…' : uploading ? 'Uploading to Google Drive…' : transfer.status === 'cancelled' ? 'Transfer cancelled' : transfer.failed.length ? 'Transfer finished with some errors' : `All done! Your files are in “${transfer.folder?.name}”.`}</strong>
                  <span className="text-[11px] text-subtle">{transfer.completed} uploaded{transfer.failed.length ? ` · ${transfer.failed.length} failed` : ''} · {percent}%</span>
                </div>
                <div className="my-2.5 h-2 overflow-hidden rounded-full bg-primary-soft"><div className="h-full rounded-full bg-primary transition-[width] duration-200 ease-[ease]" style={{ width: `${percent}%` }}/></div>
                <div className="flex items-center justify-between gap-2.5">
                  <span className="text-[11px] text-subtle">{formatBytes(transfer.uploadedBytes)} of {formatBytes(transfer.totalBytes)}</span>
                  {uploading
                    ? <button className={LINK_BUTTON} onClick={cancelTransfer}>Cancel</button>
                    : transfer.folder && <a className={LINK_BUTTON} href={folderUrl(transfer.folder.id)} target="_blank" rel="noreferrer">Open folder <ExternalLink size={13}/></a>}
                </div>
                {!uploading && transfer.failed.length > 0 && (
                  <ul className="mt-2.5 flex flex-col gap-1 text-[11px] text-danger">
                    {transfer.failed.slice(0, 5).map((failure, index) => <li key={`${failure.name}-${index}`}><strong>{failure.name}</strong>: {failure.reason}</li>)}
                    {transfer.failed.length > 5 && <li>And {transfer.failed.length - 5} more. Failed files stay selected so you can retry.</li>}
                  </ul>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 border-t border-line-soft pt-[17px] text-[11px] text-subtle">
              <ShieldCheck size={16} className="shrink-0 text-primary"/><span>Your files stay on your device until you start a transfer.</span>
            </div>
          </section>

          <aside className={`${CARD} bg-[#fafdff] p-7 max-[760px]:p-6`}>
            <div className="flex items-center gap-3">
              <span className={ICON_TILE}><Cloud size={19}/></span>
              <div>
                <div className={`${SMALL_LABEL} text-[9px]`}>A LITTLE PEACE OF MIND</div>
                <h2 className="mt-2 mb-[5px] text-[18px] tracking-[-0.7px]">Made for your memories.</h2>
              </div>
            </div>
            <p className="mt-6 mb-[27px] text-[13px] leading-[1.7] text-muted-foreground">Whether it&apos;s a few favorites or your whole camera roll, keep everything together in a place you trust.</p>
            <div className="flex flex-col gap-[25px]">
              <Benefit icon={<Images size={19}/>} title="Big collections welcome" text="Select more than 500 files. Add as many as you need."/>
              <Benefit icon={<ShieldCheck size={19}/>} title="Your files, your Drive" text="Your files are intended to go directly to your own Google Drive."/>
              <Benefit icon={<FolderOpen size={19}/>} title="Room for the big stuff" text="Transfers over 15 GB need enough available Google storage."/>
            </div>
            <div className="mt-[29px] flex gap-2.5 rounded-[10px] bg-primary-soft p-[15px] text-primary">
              <Info size={17} className="shrink-0"/>
              <p className="text-[11px] leading-[1.6] text-muted-foreground"><strong className="text-foreground">Good to know</strong><br/>Keep this tab open during your transfer and make sure you have a stable internet connection.</p>
            </div>
          </aside>
        </div>

        {notice && (
          <div role="status" className="mt-[18px] flex items-center gap-[9px] rounded-[10px] bg-primary-soft px-[15px] py-[13px] leading-[1.5] text-foreground">
            <Info size={16} className="shrink-0 text-primary"/>{notice}
            <button className="ml-auto text-primary" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={15}/></button>
          </div>
        )}

        <div className="mt-[26px] flex justify-center gap-[34px] text-[11px] text-[#7b8da3] max-[760px]:flex-wrap max-[760px]:gap-x-5 max-[760px]:gap-y-3">
          {['No 500-file limit', 'Your Google account, your control', 'Built for large collections'].map(text => <span key={text} className="flex items-center gap-1.5"><Check size={15} className="text-primary"/> {text}</span>)}
        </div>
      </main>

      <footer className="flex justify-between border-t border-[#e5ebf3] px-[max(5%,calc((100vw_-_1120px)/2))] py-6 text-[11px] text-[#99a7b7] max-[420px]:gap-[15px]">
        <span>© {new Date().getFullYear()} cloudkeep</span><span>Made for the moments worth keeping.</span>
      </footer>
    </div>
  )
}

const CARD = 'rounded-2xl border border-line bg-white shadow-card'
const SMALL_LABEL = 'font-extrabold tracking-[1.3px] text-primary'
const ICON_TILE = 'grid size-[42px] shrink-0 place-items-center rounded-[11px] bg-primary-soft text-primary'
const PRIMARY_BUTTON = 'inline-flex items-center gap-[7px] rounded-lg bg-primary px-[18px] py-[11px] text-[12px] font-bold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60'
const TEXT_BUTTON = 'text-primary disabled:cursor-not-allowed disabled:opacity-60'
const LINK_BUTTON = 'inline-flex items-center gap-[5px] text-[12px] font-bold text-primary no-underline'

const ROW_HEIGHT = 36
const LIST_HEIGHT = 288 // 8 rows visible; the rest scrolls

/** Scrollable list of selected files. Only the rows in view are rendered, so thousands of files stay smooth. */
function SelectedList({ files, disabled, onRemove }: { files: PickedFile[]; disabled: boolean; onRemove: (index: number) => void }) {
  const [scrollTop, setScrollTop] = useState(0)
  const height = Math.min(files.length * ROW_HEIGHT, LIST_HEIGHT)
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4)
  const last = Math.min(files.length, Math.ceil((scrollTop + LIST_HEIGHT) / ROW_HEIGHT) + 4)

  return (
    <div
      className="mt-3 overflow-y-auto overscroll-contain rounded-lg border border-line-soft [scrollbar-color:#c5d3e8_transparent] [scrollbar-width:thin]"
      style={{ height }}
      onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
      tabIndex={0}
      aria-label="Selected files"
    >
      <ul className="relative" style={{ height: files.length * ROW_HEIGHT }}>
        {files.slice(first, last).map(({ file, dir }, offset) => {
          const index = first + offset
          return (
            <li key={`${dir}/${file.name}-${file.lastModified}-${index}`} className="absolute inset-x-0 flex items-center gap-[9px] px-2.5" style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}>
              <span className="text-primary"><FileTypeIcon file={file} size={16}/></span>
              <span className="flex-1 truncate text-[12px]" title={dir ? `${dir}/${file.name}` : file.name}>{dir && <span className="text-subtle">{dir}/</span>}{file.name}</span>
              <span className="text-[11px] text-subtle">{formatBytes(file.size)}</span>
              <button className={TEXT_BUTTON} aria-label={`Remove ${file.name}`} disabled={disabled} onClick={() => onRemove(index)}><X size={15}/></button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Step({ active, done, number, label }: { active: boolean; done: boolean; number: number; label: string }) {
  return (
    <div className={`flex items-center gap-2 whitespace-nowrap text-[12px] font-bold max-[420px]:text-[11px] ${active ? 'text-primary' : 'text-subtle'}`}>
      <span className={`grid size-6 place-items-center rounded-full border text-[11px] ${active ? 'border-primary bg-primary text-white' : 'border-border'}`}>{done ? <Check size={12}/> : number}</span> {label}
    </div>
  )
}

function Benefit({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex items-start gap-[13px]">
      <span className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-primary-soft text-primary">{icon}</span>
      <div><strong className="text-[13px]">{title}</strong><p className="mt-1.5 text-[12px] leading-[1.6] text-muted-foreground">{text}</p></div>
    </div>
  )
}
