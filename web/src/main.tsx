import '@fontsource-variable/nunito-sans/wght.css'
import '@fontsource-variable/literata/wght.css'
import './themes.css'
import './theme.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link, RouterProvider } from 'react-router'
import { isDemo } from './demo.ts'
import { LibraryPage } from './library/LibraryPage.tsx'
import { applySettings, savedSettings } from './theme.ts'
import { DemoBar } from './ui/DemoBar.tsx'
import { PopupsProvider } from './ui/popups.tsx'
import { ToastProvider } from './ui/Toast.tsx'

applySettings(savedSettings())

const queryClient = new QueryClient({
  defaultOptions: {
    // Tabrega often runs on this computer or the local network, so the browser's idea of being
    // online says nothing about it. Refetching on reconnect would interrupt playing and editing.
    queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

function NotFound() {
  return (
    <main className="notice">
      <h1>There is nothing here</h1>
      <Link className="button primary" to="/">
        Go to the library
      </Link>
    </main>
  )
}

const router = createBrowserRouter([
  { path: '/', element: <LibraryPage /> },
  // Loaded on demand, so the library opens without waiting for the score engine.
  { path: '/songs/:id', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./player/PlayerPage.tsx')).PlayerPage }) },
  { path: '/songs/:id/edit', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./editor/EditorPage.tsx')).EditorPage }) },
  { path: '/paste', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./paste/PastePage.tsx')).PastePage }) },
  { path: '/jam', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./jam/JamStartPage.tsx')).JamStartPage }) },
  { path: '/jam/new', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./jam/JamPage.tsx')).BlankJam }) },
  { path: '/jam/tracks/:slug', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./jam/JamPage.tsx')).BuiltInJam }) },
  { path: '/jam/songs/:id', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./jam/JamPage.tsx')).SavedJam }) },
  { path: '/tools', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/ToolsPage.tsx')).ToolsPage }) },
  { path: '/tools/tuner', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/TunerPage.tsx')).TunerPage }) },
  { path: '/tools/chords', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/ChordPage.tsx')).ChordPage }) },
  { path: '/tools/fretboard', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/QuizPage.tsx')).QuizPage }) },
  { path: '/tools/ear', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/EarPage.tsx')).EarPage }) },
  { path: '/tools/metronome', HydrateFallback: () => null, lazy: async () => ({ Component: (await import('./tools/MetronomePage.tsx')).MetronomePage }) },
  { path: '*', element: <NotFound /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <PopupsProvider>
          {isDemo && <DemoBar />}
          <RouterProvider router={router} />
        </PopupsProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
