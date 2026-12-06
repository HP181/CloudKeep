// Client-side Google Drive REST helpers. Access tokens come from /api/auth/google/token (see use-drive-session.ts).
// With the drive.file scope, the app only sees folders/files it created itself.

const API = 'https://www.googleapis.com/drive/v3'
export const FOLDER_MIME = 'application/vnd.google-apps.folder'
const ITEM_FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,webContentLink,iconLink,thumbnailLink,shared'

export type DriveItem = {
  id: string
  name: string
  mimeType: string
  size?: string
  modifiedTime: string
  webViewLink?: string
  webContentLink?: string
  iconLink?: string
  shared?: boolean
  thumbnailLink?: string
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

/** Reuses a folder with this name inside parentId if Cloudkeep already created one, otherwise creates it. */
export async function findOrCreateFolder(accessToken: string, name: string, parentId: string) {
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const params = new URLSearchParams({
    q: `name = '${escape(name)}' and '${escape(parentId)}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: `files(${ITEM_FIELDS})`,
    pageSize: '1',
    spaces: 'drive',
  })
  const existing = await driveFetch<{ files: DriveItem[] }>(`${API}/files?${params}`, accessToken)
  return existing.files[0] ?? createFolder(accessToken, name, parentId)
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

// ---------- Sharing (permissions) ----------

export type ShareRole = 'reader' | 'commenter' | 'writer'
export type DrivePermission = {
  id: string
  type: 'user' | 'group' | 'domain' | 'anyone'
  role: ShareRole | 'owner' | 'organizer' | 'fileOrganizer'
  emailAddress?: string
  displayName?: string
  photoLink?: string
  domain?: string
}
const PERMISSION_FIELDS = 'id,type,role,emailAddress,displayName,photoLink,domain'

/** Who has access to an item, including the "anyone with the link" entry if it exists. */
export async function listPermissions(accessToken: string, fileId: string) {
  const result = await driveFetch<{ permissions: DrivePermission[] }>(
    `${API}/files/${fileId}/permissions?fields=permissions(${PERMISSION_FIELDS})`,
    accessToken,
  )
  return result.permissions
}

/**
 * Shares an item. For people (type "user"), Google emails them itself unless notify is false;
 * "anyone" (public link) never sends email.
 */
export function createPermission(
  accessToken: string,
  fileId: string,
  permission: { type: 'user'; role: ShareRole; emailAddress: string } | { type: 'anyone'; role: ShareRole },
  options: { notify?: boolean; message?: string } = {},
) {
  const params = new URLSearchParams({ fields: PERMISSION_FIELDS })
  if (permission.type === 'user') {
    params.set('sendNotificationEmail', String(options.notify ?? true))
    if (options.notify !== false && options.message) params.set('emailMessage', options.message)
  }
  return driveFetch<DrivePermission>(`${API}/files/${fileId}/permissions?${params}`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(permission.type === 'anyone' ? { ...permission, allowFileDiscovery: false } : permission),
  })
}

export function updatePermission(accessToken: string, fileId: string, permissionId: string, role: ShareRole) {
  return driveFetch<DrivePermission>(`${API}/files/${fileId}/permissions/${permissionId}?fields=${PERMISSION_FIELDS}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  })
}

export function deletePermission(accessToken: string, fileId: string, permissionId: string) {
  return driveFetch<void>(`${API}/files/${fileId}/permissions/${permissionId}`, accessToken, { method: 'DELETE' })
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
