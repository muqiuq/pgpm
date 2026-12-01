import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** An element's width as it changes (a ResizeObserver), for charts drawn in pixels; `fallback` until it is measured. */
export function useWidth(element: Ref<HTMLElement | null | undefined>, fallback = 640): Ref<number> {
  const width = ref(fallback)
  let observer: ResizeObserver | null = null
  onMounted(() => {
    const el = element.value
    if (!el) return
    if (el.clientWidth) width.value = el.clientWidth
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      if (w > 0 && w !== width.value) width.value = w
    })
    observer.observe(el)
  })
  onBeforeUnmount(() => observer?.disconnect())
  return width
}
