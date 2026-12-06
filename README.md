<div align="center">

# ☁️ cloudkeep.

**Move your photos, videos, documents and PDFs into your own Google Drive, without the hassle.**

Drag, drop, connect, done. Any file type, whole folders, no 500-item limit, folder management, sharing, and a connection that stays active until you disconnect.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Google Drive API](https://img.shields.io/badge/Google_Drive-API_v3-4285F4?logo=googledrive&logoColor=white)

</div>

---

## ✨ Features

| | |
|---|---|
| 📁 **Any file type** | Photos, videos, PDFs, Word/Excel/PowerPoint, audio, archives. Each file gets an icon for its type. |
| 📂 **Folder uploads** | Pick or drag in whole folders. Subfolders are recreated in Drive and existing Cloudkeep folders are reused. Hidden system files (`.thumbnails`, `.nomedia`) are skipped. |
| ♾️ **No 500-item limit** | Picks add up: choose 500 from your phone's gallery, tap **Add more files**, repeat. The same file picked twice is only kept once. |
| 🚀 **Large uploads** | Uses Drive's resumable upload protocol, uploads 3 files at a time, and shows a live progress bar with a byte count. |
| 🔐 **Stays connected** | OAuth 2.0 with a refresh token stored in an encrypted, httpOnly cookie. Reload the page and you're still connected. |
| 🗂️ **Folders & files (CRUD)** | Browse folders with breadcrumbs, create folders, rename items, delete them (moved to the Drive trash), and open or download files. |
| 🖼️ **List & grid views** | Switch between a detailed list and a grid of cards with **photo and video previews**. The choice is remembered, and the panel scrolls on its own. |
| 🔗 **Sharing** | Share any file or folder: **Restricted** or **Anyone with the link** (Viewer / Commenter / Editor), add people by email (Google sends them the invite), change or remove access, copy the link, or **send the link by email** through your mail app or the device share menu. Emails you've shared with before are suggested, and shared items get a 👥 **Shared** tag. |
| 🎯 **Upload where you are** | Files upload into whichever folder is open in the browser panel. The last opened folder is remembered. |
| 📋 **Full selection list** | Every selected file is shown in a scrollable list with its folder path and size, and can be removed individually. It stays smooth with thousands of files. |
| ♻️ **Retry failed files** | Failed uploads stay selected with the reason shown, so you can retry. Cancel works mid-transfer. |
| 🔄 **Long transfers** | Access tokens are renewed automatically, so transfers longer than an hour keep going. |
| 🛡️ **Minimal permissions** | Requests only the `drive.file` scope: the app can only see files it created. |
| 📱 **Responsive** | Works on desktop and mobile, styled with Tailwind CSS. |

---

## 🧭 How it works

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant S as Next.js server<br/>(/api/auth/google/*)
    participant G as Google OAuth
    participant D as Google Drive API

    B->>S: Click "Connect" → GET /login
    S->>G: Redirect to consent screen (state + offline access)
    G->>S: GET /callback?code=…
    S->>G: Exchange code → access + refresh token
    S-->>B: Set encrypted httpOnly session cookie

    Note over B,S: On every page load / before tokens expire
    B->>S: GET /token
    S->>G: Refresh token → new access token (1h)
    S-->>B: { accessToken, expiresAt, user }

    Note over B,D: Files never pass through the server
    B->>D: List / create / rename / trash / share / resumable upload
```

- The **refresh token stays on the server side**, encrypted with AES-256-GCM inside an httpOnly cookie that page JavaScript can't read.
- The **browser only ever holds a short-lived access token**, and talks to Drive directly. Uploads don't pass through your server, so there's no body-size limit or bandwidth cost there.
- **Disconnect** revokes the grant at Google and clears the cookie.

---

## 🚀 Getting started

### Prerequisites

- **Node.js 20+** and npm
- A **Google Cloud** project (free)

### 1. Install

```bash
npm install
```

### 2. Set up Google Cloud

1. **Enable the API:** in [Google Cloud Console](https://console.cloud.google.com/) → *APIs & Services → Library*, enable **Google Drive API**.
2. **Consent screen:** in *Google Auth Platform → Branding / Audience*, fill in the app name and support email.
   - While the app is in **Testing**, add every Google account that will sign in under **Test users**.
3. **Create the OAuth client:** in *Google Auth Platform → Clients → Create client*, choose **Web application**.

   | Field | Value (local) | Value (production) |
   |---|---|---|
   | **Authorized JavaScript origins** | `http://localhost:3000` | `https://your-domain.com` |
   | **Authorized redirect URIs** | `http://localhost:3000/api/auth/google/callback` | `https://your-domain.com/api/auth/google/callback` |

   > ⚠️ Type these by hand. A pasted leading or trailing space makes Google reject the URI with *"cannot contain whitespace"*.

### 3. Configure environment variables

Copy the example file and fill it in:

```bash
cp .env.local.example .env.local
```

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | The OAuth client's **Client ID** |
| `GOOGLE_CLIENT_SECRET` | The **Client secret** of that *same* client |
| `SESSION_SECRET` | A random string of 32+ characters (generate it with the command below). It encrypts the session cookie and is **not** a Google value. |
| `APP_URL` *(optional)* | Your public base URL, if the app runs behind a proxy and the redirect URI comes out wrong |

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

### 4. Run it

```bash
npm run dev
```

Open **http://localhost:3000**, click **Connect Drive**, and start uploading. 🎉

---

## 📖 Using cloudkeep

1. **Connect Drive:** sign in with Google once. You stay connected across reloads until you click **Connected → Disconnect**.
2. **Pick a destination:** in **Your Drive → Folders & files**, open (or create) the folder you want to upload into. Use the **List / Grid** switch to change how items are shown.
3. **Add files:**
   - **Choose files** / **Add more files**: pick from your device as many times as you need.
   - **Upload a folder**: pick a whole folder; its subfolders come along.
   - **Drag & drop** files or folders onto the drop area.
4. **Upload:** click **Upload N files to “Folder”**, watch the progress, cancel any time, and retry anything that failed.
5. **Manage & share:** rename, delete, download, or click **Share** to set link access, invite people, copy the link, or email it.

---

## 🗂️ Project structure

```
.
├── app/
│   ├── api/auth/google/
│   │   ├── login/route.ts      # Starts OAuth: builds consent URL, sets CSRF state cookie
│   │   ├── callback/route.ts   # Verifies state, exchanges code, stores encrypted session
│   │   ├── token/route.ts      # Refresh token → short-lived access token for the browser
│   │   └── logout/route.ts     # Revokes the grant at Google, clears the cookie
│   ├── globals.css             # Tailwind import, theme tokens, base styles
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── transfer-workspace.tsx  # Page UI: drop zone, selection, connect, upload progress
│   ├── drive-browser.tsx       # Folder & file manager: list/grid views, create, rename, trash
│   └── share-dialog.tsx        # Share dialog: link access, people, roles, email the link
├── lib/
│   ├── google-drive.ts         # Drive REST calls + resumable upload with progress
│   ├── use-drive-session.ts    # React hook: connection status, token caching & renewal
│   ├── picked-files.ts         # Reads picked/dropped files & folders, keeps folder paths
│   └── session.ts              # AES-256-GCM cookie sealing + Google config (server only)
└── .env.local.example
```

---

## 🧩 Drive operations

All operations live in [`lib/google-drive.ts`](lib/google-drive.ts) and run in the browser with the current access token.

| Operation | Function | Drive API call |
|---|---|---|
| **Read:** list a folder | `listFolder(token, folderId)` | `GET /files?q='<id>' in parents and trashed=false` (paginated) |
| **Create:** new folder | `createFolder(token, name, parentId)` | `POST /files` with the folder MIME type |
| **Create:** folder for an upload | `findOrCreateFolder(token, name, parentId)` | Searches for an existing Cloudkeep folder with that name, otherwise `POST /files` |
| **Create:** upload a file | `uploadFileToDrive(token, file, folderId, onProgress)` | Resumable upload: `POST` to start a session, then `PUT` the bytes (XHR for progress) |
| **Update:** rename | `renameItem(token, id, name)` | `PATCH /files/{id}` |
| **Delete:** move to trash | `trashItem(token, id)` | `PATCH /files/{id}` with `{ trashed: true }` (restorable for 30 days) |
| **Share:** who has access | `listPermissions(token, id)` | `GET /files/{id}/permissions` |
| **Share:** add person / public link | `createPermission(token, id, …)` | `POST /files/{id}/permissions` (`type: user` sends Google's invite email; `type: anyone` creates a public link) |
| **Share:** change role / remove | `updatePermission` / `deletePermission` | `PATCH` / `DELETE /files/{id}/permissions/{permissionId}` |

---

## ☁️ Deploying to Vercel

1. Push the repo and import it in [Vercel](https://vercel.com/new).
2. Add `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `SESSION_SECRET` under **Settings → Environment Variables**.
3. Add your production URL to the OAuth client's **JavaScript origins** and **redirect URIs** (see step 2 above).
4. Deploy. Cookies are automatically marked `Secure` in production.

---

## 🔒 Security notes

- **Least privilege:** only `drive.file` plus basic profile scopes are requested. The app can't read files it didn't create.
- **CSRF-safe sign-in:** a random `state` value is stored in a short-lived httpOnly cookie and checked in the callback.
- **Encrypted session:** the refresh token is sealed with AES-256-GCM, and the key is derived from `SESSION_SECRET`.
- **No file proxying:** file contents go straight from the browser to Google and are never stored or relayed by the server.
- **Never commit secrets:** `.env*` files are git-ignored. Keep the downloaded `client_secret_*.json` outside the project, and rotate the secret if it's ever exposed.

---

## 🩺 Troubleshooting

| Problem | Fix |
|---|---|
| You have to reconnect every 7 days | Refresh tokens issued to apps in **Testing** expire after 7 days. Click **Publish app** on the Audience page. |
| The picker stops at ~500 items on a phone | That cap comes from the phone's gallery app, not cloudkeep. Picks add up, so tap **Add more files** again, or pick from the **Files** app or use **Upload a folder**. |
| Existing Drive files don't appear | Expected: the `drive.file` scope only shows items created by cloudkeep. |

---

## ⚠️ Known limitations

- **Only Cloudkeep's own items are visible.** With `drive.file`, files uploaded to Drive some other way don't show up in the panel.
- **Phone gallery pickers cap each pick at ~500 items.** Pick again (picks add up), use the Files app, or upload a whole folder.
- **"Compose email" opens your mail app** instead of sending directly, which avoids requesting the sensitive Gmail send permission.
- **Uploads go through your device's connection**, so keep the tab open and prefer Wi-Fi for large transfers.

---

## 📜 Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server on http://localhost:3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |

---

<div align="center">

Made for the moments worth keeping. 💙

</div>
