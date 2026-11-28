import { useToast } from 'primevue/usetoast'
import { ApiError } from '@/api/client'
import { useSyncStore } from '@/stores/sync'

/** The second line of a local action's confirmation while its change can't reach the server (docs/19 §3.3). */
export const savedLocally = 'Saved on this device – sent when online'

/** Toasts with one voice: success briefly, errors until read. */
export function useNotify() {
  const toast = useToast()
  return {
    success(summary: string, detail?: string) {
      toast.add({ severity: 'success', summary, detail, life: 3000 })
    },
    /**
     * A local action's confirmation (docs/19 §3.3): as `success`; while changes don't get through (the sync indicator
     * is red, or turns red with this one), a second line says what really happened.
     */
    saved(summary: string, detail?: string) {
      if (!useSyncStore().stuck) {
        toast.add({ severity: 'success', summary, detail, life: 3000 })
        return
      }
      toast.add({
        severity: 'success',
        summary,
        detail: detail ? `${detail}\n${savedLocally}` : savedLocally,
        life: 5000,
      })
    },
    info(summary: string, detail?: string) {
      toast.add({ severity: 'info', summary, detail, life: 5000 })
    },
    error(error: unknown, summary = 'Something went wrong') {
      const detail =
        error instanceof ApiError
          ? error.code === 'missing_right'
            ? 'You lack the right for this.'
            : error.message
          : error instanceof Error
            ? error.message
            : String(error)
      toast.add({ severity: 'error', summary, detail, life: 8000 })
    },
  }
}
