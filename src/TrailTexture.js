import * as THREE from 'three'

function smoothAverage(current, measurement, smoothing = 0.9) {
  return measurement * smoothing + current * (1.0 - smoothing)
}

const easeCircleOut = (x) => Math.sqrt(1 - Math.pow(x - 1, 2))

export function TrailTexture({
  size = 32,
  maxAge = 1500,
  radius = 0.25,
  intensity = 0.3,
  interpolate = 4,
  smoothing = 0,
  minForce = 0.1,
  velocityEffect = false,
  blend = 'screen',
  ease = easeCircleOut,
} = {}) {

  const trail = []
  let force = 0
  let lastUpdate = performance.now()
  let frameId = null

  const maxPoints = 1000
  const pointDistanceThreshold = 0.01

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size

  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'black'
  ctx.fillRect(0, 0, size, size)

  const texture = new THREE.Texture(canvas)
  texture.needsUpdate = true

  function clear() {
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, size, size)
  }

  function drawTouch(point) {
    const posX = point.x * size
    const posY = (1 - point.y) * size

    let life

    if (point.age < maxAge * 0.3) {
      life = ease(point.age / (maxAge * 0.3))
    } else {
      life = ease(
        1 - (point.age - maxAge * 0.3) / (maxAge * 0.7)
      )
    }

    if (velocityEffect) life *= point.force

    ctx.globalCompositeOperation = blend

    const r = size * radius * life

    const gradient = ctx.createRadialGradient(
      posX,
      posY,
      r * 0.25,
      posX,
      posY,
      r
    )

    gradient.addColorStop(0, `rgba(255,255,255,${intensity})`)
    gradient.addColorStop(1, `rgba(0,0,0,0)`)

    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(posX, posY, r, 0, Math.PI * 2)
    ctx.fill()
  }

  function update() {
    if (frameId) return

    frameId = requestAnimationFrame(() => {
      const now = performance.now()
      const delta = now - lastUpdate

      clear()

      let i = trail.length
      while (i--) {
        const point = trail[i]
        point.age += delta

        if (point.age > maxAge) {
          trail.splice(i, 1)
        } else {
          drawTouch(point)
        }
      }

      texture.needsUpdate = true
      lastUpdate = now
      frameId = null
    })
  }

  function addTouch(point) {
    const last = trail[trail.length - 1]
    const now = performance.now()

    if (last) {
      const dx = last.x - point.x
      const dy = last.y - point.y
      const distance = Math.sqrt(dx * dx + dy * dy)

      if (distance < pointDistanceThreshold) return

      const f = Math.max(minForce, Math.min(distance * 100, 1))
      force = smoothAverage(f, force, smoothing)

      if (interpolate && distance > 0.02) {
        const steps = Math.min(Math.ceil(distance / 0.02), 5)

        for (let i = 1; i < steps; i++) {
          if (trail.length >= maxPoints) trail.shift()

          trail.push({
            x: last.x - (dx / steps) * i,
            y: last.y - (dy / steps) * i,
            age: 0,
            force: f,
            timestamp: now
          })
        }
      }
    }

    if (trail.length >= maxPoints) trail.shift()

    trail.push({
      x: point.x,
      y: point.y,
      age: 0,
      force,
      timestamp: now
    })
  }

  return {
    texture,
    update,
    addTouch,
    canvas
  }
}
