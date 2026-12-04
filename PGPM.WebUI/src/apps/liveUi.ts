import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { ref } from 'vue'

/**
 * What a live app asks of the page it is shown on (docs/30-live-apps.md §6.10, §7.2): `ev.confirm()` as PGPM's own
 * confirmation dialog, and `pgpm.notify()` as a toast and a dot on the app until it is opened again.
 */

/** The apps with a notice the user hasn't looked at: a dot in *Apps* and on the *Dashboard*. */
export const noticedApps = ref<ReadonlySet<string>>(new Set())

export function seenApp(appId: string) {
  if (!noticedApps.value.has(appId)) return
  const next = new Set(noticedApps.value)
  next.delete(appId)
  noticedApps.value = next
}

export function useLiveUi(appName: () => string) {
  const confirm = useConfirm()
  const toast = useToast()
  return {
    confirm: (question: { text: string; ok: string | null; cancel: string | null; danger: boolean }) =>
      new Promise<boolean>((resolve) =>
        confirm.require({
          header: appName(),
          message: question.text,
          icon: question.danger ? 'pi pi-exclamation-triangle' : 'pi pi-question-circle',
          acceptProps: { label: question.ok ?? 'OK', severity: question.danger ? 'danger' : undefined },
          rejectProps: { label: question.cancel ?? 'Cancel', severity: 'secondary', text: true },
          accept: () => resolve(true),
          reject: () => resolve(false),
          onHide: () => resolve(false),
        }),
      ),
    notify: (appId: string, text: string) => {
      toast.add({ severity: 'info', summary: appName(), detail: text, life: 8000 })
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') return
      noticedApps.value = new Set([...noticedApps.value, appId])
    },
  }
}
