// Client-side Google Drive REST helpers. Access tokens come from /api/auth/google/token (see use-drive-session.ts).
// With the drive.file scope, the app only sees folders/files it created itself.

const API = 'https://www.googleapis.com/drive/v3'
export const FOLDER_MIME = 'application/vnd.google-apps.folder'
const ITEM_FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,webContentLink,iconLink'

export type DriveItem = {
  id: string
  name: string
  mimeType: string
  size?: string
  modifiedTime: string
  webViewLink?: string
  webContentLink?: string
  iconLink?: string
}

export class DriveError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export function toDriveError(status: number, body: string) {
  let message = `Google Drive request failed (${status})`
  try {
    message = JSON.parse(body)?.error?.message || message
  } catch {}
  if (status === 401) message = 'Your Google session expired. Please connect Drive again.'
  return new DriveError(message, status)
}

async function driveFetch<T>(url: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, ...init.headers } })
  if (!response.ok) throw toDriveError(response.status, await response.text())
  return (response.status === 204 ? undefined : await response.json()) as T
}

export const isFolder = (item: DriveItem) => item.mimeType === FOLDER_MIME
export const folderUrl = (folderId: string) => folderId === 'root' ? 'https://drive.google.com/drive/my-drive' : `https://drive.google.com/drive/folders/${folderId}`

/** READ: lists the (non-trashed) contents of a folder, folders first. */
export async function listFolder(accessToken: string, folderId: string): Promise<DriveItem[]> {
  const items: DriveItem[] = []
  let pageToken = ''
  do {
    const params = new URLSearchParams({
      q: `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
      fields: `nextPageToken,files(${ITEM_FIELDS})`,
      orderBy: 'folder,name_natural',
      pageSize: '1000',
      spaces: 'drive',
    })
    if (pageToken) params.set('pageToken', pageToken)
    const page = await driveFetch<{ files: DriveItem[]; nextPageToken?: string }>(`${API}/files?${params}`, accessToken)
    items.push(...page.files)
    pageToken = page.nextPageToken ?? ''
  } while (pageToken)
  return items
}

/** CREATE: a new folder inside parentId. */
export function createFolder(accessToken: string, name: string, parentId: string) {
  return driveFetch<DriveItem>(`${API}/files?fields=${ITEM_FIELDS}`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  })
}

/** UPDATE: rename a file or folder. */
export function renameItem(accessToken: string, id: string, name: string) {
  return driveFetch<DriveItem>(`${API}/files/${id}?fields=${ITEM_FIELDS}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

/** DELETE: moves a file or folder (with its contents) to the Drive trash, where it can still be restored for 30 days. */
export function trashItem(accessToken: string, id: string) {
  return driveFetch<DriveItem>(`${API}/files/${id}?fields=id`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  })
}

/** CREATE (file): uploads with Drive's resumable protocol (works for large files) and reports byte progress. */
export async function uploadFileToDrive(
  accessToken: string,
  file: File,
  folderId: string,
  onProgress: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<{ id: string }> {
  const session = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': file.type || 'application/octet-stream',
      'X-Upload-Content-Length': String(file.size),
    },
    body: JSON.stringify({ name: file.name, parents: [folderId] }),
  })
  if (!session.ok) throw toDriveError(session.status, await session.text())
  const uploadUrl = session.headers.get('Location')
  if (!uploadUrl) throw new DriveError('Google Drive did not return an upload location.', 0)

  // XHR is used (instead of fetch) because it exposes upload progress events.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', uploadUrl)
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.upload.onprogress = event => onProgress(event.loaded)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(file.size)
        resolve(JSON.parse(xhr.responseText))
      } else reject(toDriveError(xhr.status, xhr.responseText))
    }
    xhr.onerror = () => reject(new DriveError('Network error while uploading.', 0))
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(file)
  })
}
