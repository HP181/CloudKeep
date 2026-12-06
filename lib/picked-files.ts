// A file chosen for upload, with the folder path it should land in (relative to the upload target, '' = top level).
export type PickedFile = { file: File; dir: string }

const isHidden = (name: string) => name.startsWith('.') // .thumbnails, .nomedia, .DS_Store …

export const pickedKey = ({ file, dir }: PickedFile) => `${dir}|${file.name}|${file.size}|${file.lastModified}`

/** From <input type="file"> (with or without webkitdirectory). */
export function fromFileList(list: FileList | File[]): PickedFile[] {
  return Array.from(list).flatMap(file => {
    const parts = (file.webkitRelativePath || file.name).split('/')
    if (parts.some(isHidden)) return []
    if (file.size === 0 && file.type === '' && parts.length === 1) return [] // a folder dropped where folders aren't readable
    return [{ file, dir: parts.slice(0, -1).join('/') }]
  })
}

/** From a drag-and-drop: walks dropped folders recursively, keeping their structure. */
export async function fromDataTransfer(data: DataTransfer): Promise<PickedFile[]> {
  // Entries must be read synchronously inside the drop event, before any await.
  const entries = Array.from(data.items)
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry?.() ?? null)
  if (!entries.length || entries.some(entry => !entry)) return fromFileList(data.files)

  const result: PickedFile[] = []
  const walk = async (entry: FileSystemEntry, dir: string): Promise<void> => {
    if (isHidden(entry.name)) return
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
      result.push({ file, dir })
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      const childDir = dir ? `${dir}/${entry.name}` : entry.name
      // readEntries returns results in batches; keep reading until it returns an empty batch.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
        if (!batch.length) break
        for (const child of batch) await walk(child, childDir)
      }
    }
  }
  for (const entry of entries) await walk(entry!, '')
  return result
}

/** All distinct folder paths (including parents), parents before children. */
export function folderPaths(files: PickedFile[]): string[] {
  const paths = new Set<string>()
  for (const { dir } of files) {
    const parts = dir ? dir.split('/') : []
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join('/'))
  }
  return [...paths].sort((a, b) => a.split('/').length - b.split('/').length)
}
