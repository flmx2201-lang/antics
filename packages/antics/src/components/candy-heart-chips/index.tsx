import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { AnticHost, TAU, clamp, rand, useAnticCanvas, useEnabled, type AnticProps, type Frame } from '../../core'
import { isCovered } from '../../core/press'

export interface CandyHeartChipsProps extends AnticProps {
  /** The tags to start with. A new list drops in fresh hearts. */
  chips?: string[]
  /** Sweet colours, used in turn. */
  colors?: string[]
  /** Colour of the stamped letters. Default dark pink. */
  inkColor?: string
  /** Width of a heart in px. Default 82. */
  size?: number
  /** Height of the space they lie in, in px. Default 220. */
  height?: number
  /** Show the little field for stamping new ones. Default true. */
  stamp?: boolean
  /** Placeholder of that field. Default "Stamp your own". */
  placeholder?: string
  /** Most hearts at once. Default 16. */
  max?: number
  /** Called with the tags left after one is added or snapped. */
  onChange?: (chips: string[]) => void
  className?: string
  style?: CSSProperties
}

interface Heart {
  id: number
  /** The tag as it was written. */
  tag: string
  /** What fits on the heart. */
  text: string
  color: number
}
interface Body {
  x: number
  y: number
  ox: number
  oy: number
  vx: number
  vy: number
  a: number
  va: number
  still: number
  ground: boolean
}
interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  a: number
  va: number
  color: string
  /** 1 and 2 are the two halves; otherwise the radius of a crumb below 1, in hearts. */
  half: number
}

const { hypot, sin, cos, min, max: most, abs, exp } = Math
const CHIPS = ['BE MINE', 'CUTIE', 'HUG ME', 'YES', 'TRUE LOVE', 'WOW', 'SWEET', 'HEY YOU', 'U + ME']
const COLORS = ['#ffb3c7', '#bfeccb', '#fff0a6', '#c9d8ff', '#e3c8fb', '#ffd2a8']
// a plump heart in a box from -50 to 50
const PATH = 'M0 42C-11 34-47 14-47-13-47-33-32-42-20-42-10-42-3-37 0-29 3-37 10-42 20-42 32-42 47-33 47-13 47 14 11 34 0 42Z'

/** Two short lines read better than one long one. */
const lines = (text: string) => {
  const i = text.indexOf(' ')
  return i > 0 && text.length > 5 ? [text.slice(0, i), text.slice(i + 1)] : [text]
}

/**
 * Tags as candy hearts in a loose heap. Pick them up, throw them about and
 * stack them; tap one and it snaps in half and is gone. Type a word and a
 * freshly stamped heart drops in.
 */
export function CandyHeartChips({
  chips = CHIPS,
  colors = COLORS,
  inkColor = '#d6336c',
  size = 82,
  height = 220,
  stamp = true,
  placeholder = 'Stamp your own',
  max = 16,
  onChange,
  className,
  style,
  ...schedule
}: CandyHeartChipsProps) {
  const enabled = useEnabled(schedule)
  const [hearts, setHearts] = useState<Heart[]>([])
  const els = useRef(new Map<number, HTMLButtonElement>()).current
  const tray = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const focusIndex = useRef<number | null>(null)
  useEffect(() => {
    const index = focusIndex.current
    focusIndex.current = null
    if (index === null || document.activeElement !== document.body) return
    // A queued heart can fill the gap, so wait for its button to mount.
    const next = hearts[index] ?? hearts.at(-1)
    const target = next ? els.get(next.id) : input.current ?? tray.current
    target?.focus({ preventScroll: true })
  }, [hearts, els])
  const s = useRef({
    next: 0,
    bodies: new Map<number, Body>(),
    pieces: [] as Piece[],
    held: -1,
    moved: false,
    gx: 0,
    gy: 0,
    down: false,
    w: 0,
    size: 0,
    sent: '',
    rest: [] as string[], // tags there is no room for yet
  }).current
  const r = size * 0.43
  /** How close to a wall the middle of a heart can get. */
  const edge = size * 0.49
  const paint = (i: number) => colors[i % colors.length] ?? COLORS[0]

  const make = (tag: string): Heart => ({ id: s.next, tag, text: tag.slice(0, 14).toUpperCase(), color: s.next++ })
  const list = chips.join('|')
  useEffect(() => {
    // our own change coming back is not a new list
    const same = s.sent === list + max
    s.sent = ''
    if (same) return
    s.bodies.clear()
    s.rest = chips.slice(max)
    setHearts(chips.slice(0, max).map(make))
  }, [list, max])

  /** Show these, fill up with tags that are still waiting, and tell the app about all of them. */
  const change = (now: Heart[]) => {
    while (now.length < max && s.rest.length) now.push(make(s.rest.shift()!))
    setHearts(now)
    const tags = [...now.map((o) => o.tag), ...s.rest]
    s.sent = tags.join('|') + max
    onChange?.(tags)
  }

  const find = (x: number, y: number) => {
    let best = -1
    let near = r * 1.08
    for (const [id, b] of s.bodies) {
      const d = hypot(b.x - x, b.y - y)
      if (d < near) {
        near = d
        best = id
      }
    }
    return best
  }

  const snap = (id: number) => {
    const b = s.bodies.get(id)
    const heart = hearts.find((o) => o.id === id)
    if (!b || !heart) return
    const color = paint(heart.color)
    for (const half of [1, 2]) {
      const k = half === 1 ? -1 : 1
      s.pieces.push({ x: b.x, y: b.y, vx: b.vx * 0.3 + k * rand(90, 170), vy: -rand(170, 260), a: b.a, va: k * rand(2, 5), color, half })
    }
    for (let i = 0; i < 16; i++) s.pieces.push({ x: b.x + rand(-6, 6), y: b.y + rand(-20, 20), vx: rand(-190, 190), vy: rand(-260, 40), a: 0, va: 0, color, half: rand(0.02, 0.055) })
    s.pieces = s.pieces.slice(-120)
    s.bodies.delete(id)
    // the rest of the heap settles into the gap
    for (const o of s.bodies.values()) o.still = 0
    if (els.get(id) === document.activeElement) focusIndex.current = hearts.indexOf(heart)
    change(hearts.filter((o) => o.id !== id))
    wake()
  }

  const draw = ({ ctx, w, h, dt, pointer, reduced }: Frame) => {
    if (w < 40) return false
    const all = [...s.bodies]
    if (s.w !== w || s.size !== size) {
      s.w = w
      s.size = size
      for (const [, b] of all) b.still = 0
    }
    // new hearts come in from the top
    const first = !all.length
    const per = most(1, (w / (r * 2.1)) | 0)
    hearts.forEach((o, i) => {
      if (s.bodies.has(o.id)) return
      // the opening lot is laid out in rows just above where it lands
      const x = first ? r + (i % per) * r * 2.1 : w / 2 + rand(-60, 60)
      const y = first ? h - r * 1.4 - ((i / per) | 0) * r * 2.1 : -r
      s.bodies.set(o.id, { x: clamp(x, edge, w - edge), y, ox: 0, oy: 0, vx: rand(-30, 30), vy: 0, a: rand(-0.3, 0.3), va: 0, still: 0, ground: false })
    })
    const bodies = [...s.bodies.values()]

    if (pointer.down && !s.down) {
      s.held = find(pointer.x, pointer.y)
      const b = s.bodies.get(s.held)
      s.moved = false
      if (b) {
        s.gx = pointer.x - b.x
        s.gy = pointer.y - b.y
      }
    }
    const held = s.bodies.get(s.held)
    if (held) {
      if (hypot(pointer.x - s.gx - held.x, pointer.y - s.gy - held.y) > 5) s.moved = true
      if (!pointer.down) {
        held.vx = clamp(pointer.vx, -1300, 1300)
        held.vy = clamp(pointer.vy, -1100, 1100)
        const id = s.held
        s.held = -1
        if (!s.moved) snap(id)
      }
    } else s.held = -1
    s.down = pointer.down

    let busy = s.held >= 0
    // short steps even when frames are slow, or a heap would never settle
    const steps = reduced ? 60 : most(1, Math.ceil(dt / 0.0045))
    const q = reduced ? 1 / 60 : dt / steps
    for (let k = 0; k < steps && q; k++) {
      for (const b of bodies) {
        b.ox = b.x
        b.oy = b.y
        b.ground = false
        if (b === held && s.held >= 0) {
          b.x += (clamp(pointer.x - s.gx, edge, w - edge) - b.x) * 0.4
          b.y += (clamp(pointer.y - s.gy, edge, h - edge) - b.y) * 0.4
          b.still = 0
        } else if (b.still <= 0.35) {
          b.vy += 1700 * q
          b.x += b.vx * q
          b.y += b.vy * q
        }
      }
      // push apart whatever overlaps, a few times over so that it holds in a heap
      for (let it = 0; it < 3; it++) {
        for (let i = 0; i < bodies.length; i++) {
          for (let j = i + 1; j < bodies.length; j++) {
            const a = bodies[i]
            const b = bodies[j]
            const dx = b.x - a.x
            // two in exactly the same spot part up and down
            const dy = b.y - a.y || 0.5
            const d = hypot(dx, dy)
            const lap = r * 2 - d
            if (lap < -1.5) continue
            // touching counts as leaning
            a.ground = b.ground = true
            if (lap < 0.4) continue
            const into = ((a.vx - b.vx) * dx + (a.vy - b.vy) * dy) / d
            if (!it && into > 130) {
              // a glancing knock sets them turning
              const slip = ((a.vx - b.vx) * -dy + (a.vy - b.vy) * dx) / d
              a.va += slip * 0.008
              b.va += slip * 0.008
            }
            if (into > 90 || lap > 4) a.still = b.still = 0
            // the one in the hand does not give way
            const give = held && s.held >= 0 ? (a === held ? 0 : b === held ? 1 : 0.5) : 0.5
            a.x -= (dx / d) * lap * give
            a.y -= (dy / d) * lap * give
            b.x += (dx / d) * lap * (1 - give)
            b.y += (dy / d) * lap * (1 - give)
          }
        }
        for (const b of bodies) {
          if (b.y > h - edge) {
            b.y = h - edge
            b.ground = true
          }
          b.x = clamp(b.x, edge, w - edge)
        }
      }
      for (const b of bodies) {
        const fell = b.vy
        const across = b.vx
        // speed is whatever movement was really possible
        const drag = b.ground ? (hypot(b.x - b.ox, b.y - b.oy) < 45 * q ? 0.2 : exp(-3.5 * q)) : 1
        b.vx = clamp((b.x - b.ox) / q, -1300, 1300) * drag
        b.vy = clamp((b.y - b.oy) / q, -1300, 1300) * drag
        if (b.y >= h - edge && fell > 130) b.vy = -fell * 0.28
        if (abs(across) > 60 && (b.x <= edge || b.x >= w - edge)) b.vx = -across * 0.4
        // they roll a little, then settle so that the words can be read
        const up = b.a - Math.round(b.a / TAU) * TAU
        b.va += (-(up - sin(b.x) * 0.2) * 34 + b.vx * 0.05) * q
        b.va *= exp(-5 * q)
        const slow = b.ground && hypot(b.vx, b.vy) < 30 && abs(b.va) < 0.5 && cos(b.a) > 0.8
        if (b.still <= 0.35) {
          b.a += b.va * q
          b.still = slow ? b.still + q : most(0, b.still - q)
        } else b.vx = b.vy = b.va = 0
      }
    }
    for (const [id, b] of s.bodies) {
      const el = els.get(id)
      if (el) {
        el.style.transform = `translate(${(b.x - size / 2).toFixed(1)}px,${(b.y - size / 2).toFixed(1)}px) rotate(${b.a.toFixed(3)}rad)`
        el.style.zIndex = id === s.held ? '3' : '1'
      }
      if (b.still <= 0.35) busy = true
    }

    ctx.clearRect(0, 0, w, h)
    for (let i = s.pieces.length - 1; i >= 0; i--) {
      const p = s.pieces[i]
      p.vy += 1100 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.a += p.va * dt
      const fade = clamp((h + 10 - p.y) / 34, 0, 1)
      if (!fade || reduced) {
        s.pieces.splice(i, 1)
        continue
      }
      busy = true
      ctx.save()
      ctx.globalAlpha = fade
      ctx.translate(p.x, p.y)
      ctx.rotate(p.a)
      ctx.scale(size / 100, size / 100)
      ctx.fillStyle = p.color
      if (p.half < 1) {
        ctx.beginPath()
        ctx.arc(0, 0, p.half * 100, 0, TAU)
        ctx.fill()
      } else {
        // clip to one side of a jagged break
        const k = p.half === 1 ? -60 : 60
        ctx.beginPath()
        ctx.moveTo(k, -60)
        for (let n = 0; n <= 6; n++) ctx.lineTo(n % 2 ? 6 : -6, -50 + n * 16)
        ctx.lineTo(k, 60)
        ctx.clip()
        ctx.fill(new Path2D(PATH))
        ctx.strokeStyle = 'rgba(255,255,255,.8)'
        ctx.lineWidth = 4
        ctx.stroke()
      }
      ctx.restore()
    }
    return reduced ? false : busy
  }

  const { ref, wake } = useAnticCanvas(draw, enabled)
  useGrab(ref, (x, y) => find(x, y) >= 0, enabled)

  const add = (e: KeyboardEvent<HTMLInputElement>) => {
    const text = e.currentTarget.value.trim()
    if (e.key !== 'Enter' || !text) return
    e.preventDefault()
    e.currentTarget.value = ''
    // a full tray makes room by dropping the oldest
    const now = [...hearts, make(text)]
    for (const o of now.splice(0, now.length - max)) s.bodies.delete(o.id)
    change(now)
  }

  return (
    <div ref={tray} role="group" aria-label="Candy hearts" tabIndex={-1} className={className} style={style}>
      <AnticHost canvasRef={ref} style={enabled ? { height, overflow: 'hidden' } : { display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {hearts.map((o) => {
          const rows = lines(o.text)
          const font = min(rows.length > 1 ? 19 : 24, 104 / most(...rows.map((l) => l.length)))
          return (
            <button
              key={o.id}
              ref={(el) => {
                if (el) els.set(o.id, el)
                else els.delete(o.id)
              }}
              type="button"
              aria-label={`Remove ${o.tag}`}
              onKeyDown={(e) => {
                if (['Enter', ' ', 'Delete', 'Backspace'].includes(e.key)) {
                  e.preventDefault()
                  snap(o.id)
                }
              }}
              style={{ position: enabled ? 'absolute' : 'static', left: 0, top: 0, width: size, height: size, padding: 0, border: 0, borderRadius: '45%', background: 'none', cursor: 'grab', transform: enabled ? 'translateY(-200px)' : 'none' }}
            >
              <svg viewBox="-50 -50 100 100" width="100%" height="100%" style={{ display: 'block', overflow: 'visible' }}>
                <path d={PATH} fill="rgba(60,0,40,.28)" transform="translate(0 4)" />
                <path d={PATH} fill={paint(o.color)} />
                <path d={PATH} fill="rgba(120,30,80,.13)" />
                <path d={PATH} fill={paint(o.color)} transform="translate(0 -1.500) scale(.91)" />
                <path d={PATH} fill="none" stroke="rgba(255,255,255,.7)" strokeWidth="2.500" transform="translate(0 -1.500) scale(.88)" />
                <path d="M-36-16C-35-26-27-31-19-31" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".75" />
                {rows.map((l, i) => (
                  <text key={i} y={(rows.length > 1 ? (i - 0.55) * font * 1.02 : 0) + font * 0.34 - 5} textAnchor="middle" fill={inkColor} fontSize={font} fontWeight="800" fontFamily="ui-rounded,'Arial Rounded MT Bold',system-ui,sans-serif">
                    {l}
                  </text>
                ))}
              </svg>
            </button>
          )
        })}
      </AnticHost>
      {stamp && (
        <input
          ref={input}
          onKeyDown={add}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={14}
          style={{ display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 10, padding: '10px 14px', font: 'inherit', fontSize: 15, color: 'inherit', background: 'rgba(128,128,160,.14)', border: '1px solid rgba(128,128,160,.35)', borderRadius: 10 }}
        />
      )}
    </div>
  )
}

/** A press that lands on the toy is the toy's: no text selection and no scrolling. */
function useGrab(ref: RefObject<HTMLCanvasElement | null>, hit: (x: number, y: number) => unknown, enabled: boolean) {
  const latest = useRef(hit)
  latest.current = hit
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !enabled) return
    const root = document.documentElement
    const events = ['mousedown', 'mousemove', 'touchstart'] as const
    const on = (e: MouseEvent | TouchEvent) => {
      const p = 'touches' in e ? e.touches[0] : e
      const r = canvas.getBoundingClientRect()
      const over = latest.current(p.clientX - r.left, p.clientY - r.top)
      if (e.type === 'mousemove') root.style.cursor = over ? 'grab' : ''
      else if (over && !isCovered(e, canvas)) e.preventDefault()
    }
    for (const type of events) window.addEventListener(type, on, { passive: false })
    return () => {
      for (const type of events) window.removeEventListener(type, on)
      root.style.cursor = ''
    }
  }, [enabled, ref])
}
