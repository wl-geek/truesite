import { afterEach, describe, expect, it, vi } from 'vitest'
import { STALL_MS, watchVideoStart, type WatchedVideo } from './videoStart'

afterEach(() => { vi.useRealTimers() })

/** A stand-in <video>: an event target with the few fields the watcher reads. */
function fakeVideo(init: Partial<Pick<WatchedVideo, 'readyState' | 'paused' | 'currentTime'>> = {}) {
  const target = new EventTarget()
  const video = Object.assign(target, { readyState: 0, paused: true, currentTime: 0, ...init }) as EventTarget & WatchedVideo
  const fire = (type: string) => target.dispatchEvent(new Event(type))
  return { video, fire }
}

function setup(init?: Parameters<typeof fakeVideo>[0]) {
  vi.useFakeTimers()
  const { video, fire } = fakeVideo(init)
  const source = new EventTarget()
  const seen: boolean[] = []
  const stop = watchVideoStart(video, source, (stuck) => seen.push(stuck))
  const play = () => { video.paused = false; fire('play') }
  return { video, fire, source, seen, stop, play }
}

describe('watchVideoStart', () => {
  it('stays quiet when the video starts normally', () => {
    const { video, fire, seen, play } = setup()
    play()
    video.readyState = 4
    fire('playing')
    vi.advanceTimersByTime(STALL_MS * 2)
    expect(seen).toEqual([])
  })

  it('flags a video that was played but has no frame after the wait (the iPad: 00:00 / 00:00, black)', () => {
    const { seen, play } = setup()
    play()
    vi.advanceTimersByTime(STALL_MS - 1)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(1)
    expect(seen).toEqual([true])
  })

  it('does not flag a slow start that has a frame by the deadline', () => {
    const { video, seen, play } = setup()
    play()
    video.readyState = 2 // HAVE_CURRENT_DATA: a frame is on screen, still buffering
    vi.advanceTimersByTime(STALL_MS)
    expect(seen).toEqual([])
  })

  it('does not flag a video the person paused before it started', () => {
    const { video, fire, seen, play } = setup()
    play()
    video.paused = true
    fire('pause')
    vi.advanceTimersByTime(STALL_MS * 2)
    expect(seen).toEqual([])
  })

  it('flags at once when the video or its source fails to load', () => {
    const a = setup()
    a.fire('error')
    expect(a.seen).toEqual([true])
    a.stop()
    const b = setup()
    b.source.dispatchEvent(new Event('error'))
    expect(b.seen).toEqual([true])
  })

  it('clears the flag once the video plays after all', () => {
    const { video, fire, seen, play } = setup()
    play()
    vi.advanceTimersByTime(STALL_MS)
    expect(seen).toEqual([true])
    video.readyState = 4
    video.currentTime = 1.2
    fire('timeupdate')
    expect(seen).toEqual([true, false])
    fire('timeupdate')
    expect(seen).toEqual([true, false]) // reports changes only
  })

  it('stops listening and cancels the wait when the page leaves', () => {
    const { fire, seen, stop, play } = setup()
    play()
    stop()
    vi.advanceTimersByTime(STALL_MS * 2)
    fire('error')
    expect(seen).toEqual([])
  })
})
