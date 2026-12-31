import { useEffect } from 'react'

/** Keeps the screen on while music plays. Browsers offer this only over HTTPS or on this computer. */
export function useWakeLock(playing: boolean): void {
  useEffect(() => {
    if (!playing || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let done = false
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (done) void next.release()
        else lock = next
      } catch {
        // The browser can refuse, such as when the battery is low. The music goes on.
      }
    }
    void request()
    // The browser lets go whenever the page is hidden.
    document.addEventListener('visibilitychange', request)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [playing])
}
