import { Geist } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import './globals.css'

const geist = Geist({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: 'Cloudkeep — Your files, together',
  description: 'Bring your photos, videos and documents together in Google Drive.',
}
export const viewport: Viewport = { themeColor: '#f5f8fc' }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className="bg-background"><body className={`${geist.className} font-sans antialiased`}>{children}</body></html>
}
