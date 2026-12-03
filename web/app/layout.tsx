import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import Link from 'next/link'
import { Suspense } from 'react'

import { UserMenu } from '@/components/user-menu'

import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Wow Forever Sync',
  description: 'Your WoW: Forever characters, synced from the game.',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // Dark always: WoW's class and item colours are made for a dark background.
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b">
          <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
            <Link href="/" className="font-semibold tracking-tight">
              Wow Forever Sync
            </Link>
            {/* Reads the session, so it streams in after the static shell. */}
            <Suspense fallback={<span className="h-8" />}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
      </body>
    </html>
  )
}
