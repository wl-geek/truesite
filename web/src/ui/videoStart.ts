/**
 * Tells the start page when its demo video was played but never started, so it can offer the YouTube copy.
 *
 * Seen on an iPad (2 Dec): play was tapped, the controls showed pause and 00:00 / 00:00 on a black frame, and the
 * player never asked for more of the file. No error event came. So besides `error`, this waits STALL_MS after
 * `play` and flags the video if no frame has arrived and the person has not paused it. It clears the flag once
 * the video plays after all, and reports changes only.
 */

/** How long a played video may sit without a frame before the page offers the YouTube copy. */
export const STALL_MS = 10_000

const HAVE_CURRENT_DATA = 2

/** The parts of an HTMLVideoElement the watcher reads (a stand-in in the tests). */
export interface WatchedVideo extends EventTarget {
  readyState: number
  paused: boolean
  currentTime: number
}

/**
 * Watches `video` (and its <source>, whose load errors do not reach the video) from the first `play`.
 * Calls `onChange(true)` when the video is stuck and `onChange(false)` when it starts after all.
 * Returns a function that stops watching.
 */
export function watchVideoStart(
  video: WatchedVideo,
  source: EventTarget | null,
  onChange: (stuck: boolean) => void,
): () => void {
  let stuck = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const set = (next: boolean) => {
    if (next === stuck) return
    stuck = next
    onChange(next)
  }
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const started = () => video.readyState >= HAVE_CURRENT_DATA || video.currentTime > 0

  const onPlay = () => {
    cancel()
    timer = setTimeout(() => {
      timer = undefined
      if (!video.paused && !started()) set(true)
    }, STALL_MS)
  }
  const onProgress = () => {
    if (!started()) return
    cancel()
    set(false)
  }
  const onPause = () => cancel()
  const onError = () => {
    cancel()
    set(true)
  }

  const on: [EventTarget, string, () => void][] = [
    [video, 'play', onPlay],
    [video, 'playing', onProgress],
    [video, 'loadeddata', onProgress],
    [video, 'timeupdate', onProgress],
    [video, 'pause', onPause],
    [video, 'error', onError],
  ]
  if (source) on.push([source, 'error', onError])
  for (const [target, type, fn] of on) target.addEventListener(type, fn)

  return () => {
    cancel()
    for (const [target, type, fn] of on) target.removeEventListener(type, fn)
  }
}
