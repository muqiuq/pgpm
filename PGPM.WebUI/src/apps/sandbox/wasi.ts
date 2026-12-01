/**
 * A WASI host for one program: QuickJS-NG's `qjs`, the sandbox an app's code runs in (docs/25-apps.md §5.1; PLM's
 * `js/sandbox/wasi.js`, ported as it is).
 *
 * WASI preview 1 is how a WebAssembly program built for it reaches the outside world: it imports functions by name, and
 * what the host hands in is everything it can do. This host hands in the arguments, the clock, the run's input on
 * standard input and somewhere to write, and answers everything else with a refusal the C library understands. No
 * directory is ever handed in, so every path the engine tries fails inside the engine before it reaches here. There is
 * no socket import to refuse: the build asks for none.
 *
 * Exactly the 23 functions the published qjs-wasi.wasm imports, no more: a new release that asks for one this host lacks
 * fails to instantiate rather than running half-supplied, and the engine test compares the two lists.
 *
 * Plain WebAssembly and nothing of the page, so it runs in a worker and in Node alike (the eval runner, §9.12).
 */

/** The WASI error numbers this host answers with. */
export const ERRNO = {
  SUCCESS: 0,
  BADF: 8, // no such descriptor
  INVAL: 28,
  NOTCAPABLE: 76, // the descriptor exists, but may not do that
} as const

/** What each of the output streams keeps; anything beyond is counted and dropped. */
export const STREAM_CAP = 256 * 1024

/** `proc_exit`, and a run the host ends itself: unwinds the engine back to `start`. */
export class WasiExit {
  constructor(readonly code: number) {}
}

const STDIN = 0
const STDOUT = 1
const STDERR = 2
const isStdio = (fd: number) => fd === STDIN || fd === STDOUT || fd === STDERR

const FILETYPE_CHARACTER_DEVICE = 2
const RIGHT_FD_READ = 1n << 1n
const RIGHT_FD_WRITE = 1n << 6n
const RIGHT_POLL_FD_READWRITE = 1n << 27n

const EVENTTYPE_CLOCK = 0
const EVENTTYPE_FD_READ = 1
const EVENTRWFLAGS_HANGUP = 1

interface Stream {
  /** Whether a line asked for the run to end. */
  write(chunk: Uint8Array): boolean
  text(): string
  dropped(): number
}

/**
 * One output stream, kept to `cap` bytes; the rest is counted and dropped.
 *
 * Without `onLine` it keeps the first `cap` bytes. With it, each whole line is handed on as it completes and then let go,
 * so the cap holds the line still being written: many short lines never use it up, and one longer than the cap loses its
 * end. Its room is made as it is needed, up to the cap, from STREAM_CAP's at first.
 */
function stream(cap: number, onLine: ((line: string) => boolean) | null): Stream {
  let bytes = new Uint8Array(Math.min(cap, STREAM_CAP))
  const decoder = new TextDecoder()
  let used = 0
  let dropped = 0
  return {
    write(chunk) {
      let offset = 0
      while (offset < chunk.length) {
        const kept = Math.min(chunk.length - offset, cap - used)
        if (kept === 0) {
          dropped += chunk.length - offset
          return false
        }
        if (used + kept > bytes.length) {
          const grown = new Uint8Array(Math.min(cap, Math.max(used + kept, bytes.length * 2)))
          grown.set(bytes.subarray(0, used))
          bytes = grown
        }
        bytes.set(chunk.subarray(offset, offset + kept), used)
        const from = used
        used += kept
        offset += kept
        if (!onLine) continue
        // Only what arrived is searched, so many small writes stay cheap.
        const filled = bytes.subarray(0, used)
        let start = 0
        for (let at = filled.indexOf(10, from); at !== -1; at = filled.indexOf(10, at + 1)) {
          const line = decoder.decode(filled.subarray(start, at))
          start = at + 1
          if (onLine(line)) return true
        }
        bytes.copyWithin(0, start, used)
        used -= start
      }
      return false
    },
    text: () => decoder.decode(bytes.subarray(0, used)),
    dropped: () => dropped,
  }
}

export interface WasiOptions {
  args: string[]
  stdin?: Uint8Array
  cap?: number
  /** Each whole line of standard output while the engine runs; answering true ends the run there. */
  onLine?: ((line: string) => boolean) | null
  /** Asked, when the program reads on with all of its input read, for what comes next (a question's answer). */
  more?: (() => Uint8Array | null) | null
}

export interface WasiEnd {
  code: number | null
  crash: Error | null
  stdout: string
  stderr: string
  dropped: { stdout: number; stderr: number }
}

export interface WasiHost {
  imports: WebAssembly.Imports
  /** Run the program to its end. Never throws: an engine that failed is `crash`. */
  start(instance: WebAssembly.Instance): WasiEnd
}

type Fn = (...args: number[]) => number

/**
 * A host for one run. Each run gets its own: nothing is shared between runs but the compiled module.
 *
 * `stdin` is what the program reads on descriptor 0, and then it is at its end. `more` is asked, when the program reads
 * on with all of that read, for what comes next: the answer to a question it asked on standard output, say, which is how
 * `pgpm.ai()` waits for the AI. The engine stands still while it runs, so it may take its time, synchronously.
 *
 * `onLine` is told each whole line of standard output while the engine runs, and ends the run there by answering true –
 * as the program's own `proc_exit(0)` would. Lines handed on are not kept in `stdout`.
 */
export function createWasi({
  args,
  stdin = new Uint8Array(0),
  cap = STREAM_CAP,
  onLine = null,
  more = null,
}: WasiOptions): WasiHost {
  const encoder = new TextEncoder()
  const argBytes = args.map((arg) => encoder.encode(`${arg}\0`))
  const out = stream(cap, onLine)
  const err = stream(cap, null)
  /** What standard input holds now: the input, then whatever `more` gave. */
  let input = stdin
  /** How much of it has been read. */
  let read = 0
  let memory: WebAssembly.Memory | null = null

  // Views are made afresh on every call: a grown memory detaches the old buffer.
  const view = () => new DataView(memory!.buffer)
  const bytesAt = (ptr: number, len: number) => new Uint8Array(memory!.buffer, ptr, len)

  /** An operation on a descriptor this host does not support: stdio may not; anything else does not exist. */
  const refuse = (fd: number) => (isStdio(fd) ? ERRNO.NOTCAPABLE : ERRNO.BADF)
  /** A path is relative to a directory descriptor, and none is ever handed in. */
  const noPaths = () => ERRNO.NOTCAPABLE

  const wasi: Record<string, Fn> = {
    args_sizes_get(argcPtr, bufSizePtr) {
      const dv = view()
      dv.setUint32(argcPtr, argBytes.length, true)
      dv.setUint32(
        bufSizePtr,
        argBytes.reduce((sum, arg) => sum + arg.length, 0),
        true,
      )
      return ERRNO.SUCCESS
    },
    args_get(argvPtr, bufPtr) {
      const dv = view()
      let at = bufPtr
      argBytes.forEach((arg, i) => {
        dv.setUint32(argvPtr + i * 4, at, true)
        bytesAt(at, arg.length).set(arg)
        at += arg.length
      })
      return ERRNO.SUCCESS
    },

    // An empty environment: nothing of the device's is anybody's business in there.
    environ_sizes_get(countPtr, bufSizePtr) {
      const dv = view()
      dv.setUint32(countPtr, 0, true)
      dv.setUint32(bufSizePtr, 0, true)
      return ERRNO.SUCCESS
    },
    environ_get() {
      return ERRNO.SUCCESS
    },

    // The wall clock for Date, a monotonic one for performance.now(). Both in nanoseconds.
    clock_time_get(id, _precision, timePtr) {
      let ms: number
      if (id === 0) ms = Date.now()
      else if (id >= 1 && id <= 3) ms = performance.now()
      else return ERRNO.INVAL
      view().setBigUint64(timePtr, BigInt(Math.round(ms * 1e6)), true)
      return ERRNO.SUCCESS
    },

    fd_write(fd, iovs, iovsLen, writtenPtr) {
      if (fd !== STDOUT && fd !== STDERR) return ERRNO.BADF
      const target = fd === STDOUT ? out : err
      let written = 0
      let ended = false
      for (let i = 0; i < iovsLen; i++) {
        const dv = view()
        const ptr = dv.getUint32(iovs + i * 8, true)
        const len = dv.getUint32(iovs + i * 8 + 4, true)
        written += len
        if (!ended) ended = target.write(bytesAt(ptr, len))
      }
      // All of it counts as written, kept or not, so the engine never retries what was dropped.
      view().setUint32(writtenPtr, written, true)
      if (ended) throw new WasiExit(0)
      return ERRNO.SUCCESS
    },
    // Standard input is the run's input, as far as it goes, then whatever `more` has, and then at its end: a read there
    // answers 0, which the C library takes for the end of the file, for good.
    fd_read(fd, iovs, iovsLen, readPtr) {
      if (fd !== STDIN) return refuse(fd)
      if (read >= input.length) {
        const next = more?.()
        if (next?.length) {
          input = next
          read = 0
        }
      }
      let given = 0
      for (let i = 0; i < iovsLen && read < input.length; i++) {
        const dv = view()
        const ptr = dv.getUint32(iovs + i * 8, true)
        const len = dv.getUint32(iovs + i * 8 + 4, true)
        const chunk = input.subarray(read, read + len)
        bytesAt(ptr, chunk.length).set(chunk)
        read += chunk.length
        given += chunk.length
      }
      view().setUint32(readPtr, given, true)
      return ERRNO.SUCCESS
    },
    // 0, 1 and 2 are character devices that cannot seek. Nothing else exists.
    fd_fdstat_get(fd, statPtr) {
      if (!isStdio(fd)) return ERRNO.BADF
      const dv = view()
      dv.setUint8(statPtr, FILETYPE_CHARACTER_DEVICE)
      dv.setUint16(statPtr + 2, 0, true)
      const rights = (fd === STDIN ? RIGHT_FD_READ : RIGHT_FD_WRITE) | RIGHT_POLL_FD_READWRITE
      dv.setBigUint64(statPtr + 8, rights, true)
      dv.setBigUint64(statPtr + 16, 0n, true)
      return ERRNO.SUCCESS
    },
    // The C library asks for descriptors 3, 4, … until one does not exist, and takes those as the directories it may
    // open paths in. The first answer is "none".
    fd_prestat_get: () => ERRNO.BADF,
    fd_prestat_dir_name: () => ERRNO.BADF,
    fd_close: (fd) => refuse(fd),
    fd_fdstat_set_flags: (fd) => refuse(fd),
    fd_readdir: (fd) => refuse(fd),
    fd_seek: (fd) => refuse(fd),

    path_create_directory: noPaths,
    path_filestat_get: noPaths,
    path_filestat_set_times: noPaths,
    path_open: noPaths,
    path_remove_directory: noPaths,
    path_rename: noPaths,
    path_unlink_file: noPaths,

    // Everything waited for is ready at once: a sleep returns immediately, and a timer cannot keep a run waiting. Input
    // says how much of it is left, and that it has ended once nothing is; output is always writable.
    poll_oneoff(inPtr, outPtr, count, eventsPtr) {
      if (count === 0) return ERRNO.INVAL
      const dv = view()
      for (let i = 0; i < count; i++) {
        const sub = inPtr + i * 48
        const event = outPtr + i * 32
        const type = dv.getUint8(sub + 8)
        const fd = dv.getUint32(sub + 16, true)
        const known =
          type === EVENTTYPE_CLOCK || (type === EVENTTYPE_FD_READ ? fd === STDIN : fd === STDOUT || fd === STDERR)
        for (let b = 0; b < 32; b++) dv.setUint8(event + b, 0)
        dv.setBigUint64(event, dv.getBigUint64(sub, true), true)
        dv.setUint16(event + 8, known ? ERRNO.SUCCESS : ERRNO.BADF, true)
        dv.setUint8(event + 10, type)
        if (type === EVENTTYPE_FD_READ && fd === STDIN) {
          const left = input.length - read
          dv.setBigUint64(event + 16, BigInt(left), true)
          if (left === 0) dv.setUint16(event + 24, EVENTRWFLAGS_HANGUP, true)
        }
      }
      dv.setUint32(eventsPtr, count, true)
      return ERRNO.SUCCESS
    },

    proc_exit(code) {
      throw new WasiExit(code)
    },
  }

  return {
    imports: { wasi_snapshot_preview1: wasi },
    start(instance) {
      memory = instance.exports.memory as WebAssembly.Memory
      let code: number | null = null
      let crash: Error | null = null
      try {
        ;(instance.exports._start as () => void)()
        code = 0
      } catch (thrown) {
        if (thrown instanceof WasiExit) code = thrown.code
        else crash = thrown instanceof Error ? thrown : new Error(String(thrown))
      }
      return {
        code,
        crash,
        stdout: out.text(),
        stderr: err.text(),
        dropped: { stdout: out.dropped(), stderr: err.dropped() },
      }
    },
  }
}
