import { useSyncExternalStore } from 'react'

/** Soft synthesised tones, so there are no sound files to load. */
const TONES = { move: [330], hint: [520], wrong: [220, 165], level: [523, 659, 784, 1047, 1319], right: [523, 659, 784], done: [523, 659, 784, 1047] } as const

const KEY = 'rematch-muted'
const listeners = new Set<() => void>()
let muted = false
try { muted = localStorage.getItem(KEY) === '1' } catch { /* storage is blocked: keep the choice for this visit only */ }
let audio: AudioContext | null = null

/** `lift` raises the pitch by that many semitones. */
export function play(name: keyof typeof TONES, lift = 0) {
  if (muted) return
  try {
    const ctx = (audio ??= new AudioContext())
    void ctx.resume()
    TONES[name].forEach((frequency, i) => {
      const tone = ctx.createOscillator()
      const gain = ctx.createGain()
      const at = ctx.currentTime + i * 0.1
      tone.type = 'triangle'
      tone.frequency.value = frequency * 2 ** (lift / 12)
      gain.gain.setValueAtTime(0.12, at)
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.18)
      tone.connect(gain).connect(ctx.destination)
      tone.start(at)
      tone.stop(at + 0.2)
    })
  } catch { /* no audio on this device */ }
}

export function useMuted(): [boolean, () => void] {
  const value = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => muted)
  return [value, () => {
    muted = !muted
    try { localStorage.setItem(KEY, muted ? '1' : '0') } catch { /* see above */ }
    listeners.forEach((f) => f())
  }]
}
