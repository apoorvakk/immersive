import './styles.css'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'

import Lenis from 'lenis'
import gsap from 'gsap'
import ScrollTrigger from 'gsap/ScrollTrigger'

import vertexShader from './shaders/vertex.glsl'
import fragmentShader from './shaders/fragment.glsl'


import videoVertexShader from './shaders/video/vertex.glsl'
import videoFragmentShader from './shaders/video/fragment.glsl'

import { TrailTexture } from './TrailTexture.js'


gsap.registerPlugin(ScrollTrigger)

function init() {
  const lenis = new Lenis({ autoRaf: true })

  const scene = new THREE.Scene()

  const canvasContainer = document.querySelector('.canvasContainer')
  let width = canvasContainer.offsetWidth
  let height = canvasContainer.offsetHeight

  const manager = setUpLoadingManager(canvasContainer)

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setSize(width, height)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  canvasContainer.appendChild(renderer.domElement)

  const rtOptions = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false
  }

  let rtA = new THREE.WebGLRenderTarget(width, height, rtOptions)
  let rtB = new THREE.WebGLRenderTarget(width, height, rtOptions)


  const camera = new THREE.PerspectiveCamera(35, width / height, 0.01, 1000)
  camera.position.set(0, 0, 10)

  const textureLoader = new THREE.TextureLoader(manager)

  const loader = new GLTFLoader(manager)
  const draco = new DRACOLoader(manager)
  draco.setDecoderConfig({ type: 'js' })
  draco.setDecoderPath('https://www.gstatic.com/draco/v1/decoders/')
  loader.setDRACOLoader(draco)

  const trailTexture = new TrailTexture({
    size: 30,
    maxAge: 3000,
    radius: 0.2,
    intensity: 0.1,
    interpolate: 5,
    smoothing: 3,
    minForce: 0.1,
    velocityEffect: false
  })

  const autoTrailTexture = new TrailTexture({
    size: 30,
    maxAge: 3000,
    radius: 0.25,
    intensity: 0.1,
    interpolate: 3,
    smoothing: 0,
    minForce: 0.1
  })

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()

  const uniforms = {
    opacity: { value: 1 },
    resolution: { value: new THREE.Vector2(width, height) },
    darkMode: { value: 0 },
    plasterStrength: { value: 0.5 },
    contrast: { value: 0.6 },
    plaster: { value: textureLoader.load('/plaster.jpg') },
    brightness: { value: 0.3 },
    touchTexture: { value: null },
    autoTouchTexture: { value: null }
  }

  setupMouseEvents({
    raycaster,
    pointer,
    trailTexture,
    autoTrailTexture,
    getSize: () => ({ width, height })
  })

  loadModel(scene, loader, uniforms)

  // --------------------------------------------------
  // PLANE
  // --------------------------------------------------

  const video = document.createElement('video')
  video.src = '/video.mp4'
  video.muted = true
  video.loop = true
  video.playsInline = true
  video.autoplay = true

  video.play()

  const videoTexture = new THREE.VideoTexture(video)
  videoTexture.minFilter = THREE.LinearFilter
  videoTexture.magFilter = THREE.LinearFilter
  videoTexture.colorSpace = THREE.SRGBColorSpace

  const planeMouse = new THREE.Vector2(0.5, 0.5)

  const planeUniforms = {
    uVideo: { value: videoTexture },
    uMouse: { value: planeMouse },
    time: { value: 0 },
    uStrength: { value: 200.0 },
    uSamples: { value: 55 },
    resolution: { value: new THREE.Vector2(width, height) },

    uPrevFrame: { value: null },   // NEW
    uDecay: { value: 0.94 }        // NEW (trail length)
  }



  const planeGeometry = new THREE.PlaneGeometry(6.5, 4)

  const planeMaterial = new THREE.ShaderMaterial({
    uniforms: planeUniforms,
    vertexShader: videoVertexShader,
    fragmentShader: videoFragmentShader,
    transparent: true,
    depthTest: false
  })


  const plane = new THREE.Mesh(planeGeometry, planeMaterial)

  // START POSITION (IMPORTANT)
  plane.position.set(0, -7, 2)

  plane.renderOrder = 10
  scene.add(plane)


  window.addEventListener('pointermove', (e) => {
    const rect = renderer.domElement.getBoundingClientRect()

    planeMouse.x = (e.clientX - rect.left) / rect.width
    planeMouse.y = 1.0 - (e.clientY - rect.top) / rect.height
  })


  function resize() {
    width = canvasContainer.offsetWidth
    height = canvasContainer.offsetHeight

    uniforms.resolution.value.set(width, height)

    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    planeUniforms.resolution.value.set(width, height)


    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  window.addEventListener('resize', resize)

  // --------------------------------------------------
  // SIMPLE SCROLL-BASED ANIMATION (NO GSAP)
  // --------------------------------------------------
  document.addEventListener('scroll', () => {
    camera.position.y = -scrollY / 200

    const maxScroll =
      document.body.scrollHeight - window.innerHeight

    const progress = Math.min(scrollY / maxScroll, 1)

    // 🔥 PLANE MOVES FASTER
    const planeSpeed = 2.5
    const planeProgress = Math.min(progress * planeSpeed, 1)

    plane.position.y = THREE.MathUtils.lerp(
      -7,
      -1,
      planeProgress
    )

    const loadingWrap = document.querySelector('.loading-wrap')
    const title = document.querySelector('.scroller .title')

    if (scrollY > 30) {
      loadingWrap.classList.add('hidden')
      title.classList.remove('hidden')
    } else {
      title.classList.add('hidden')
      loadingWrap.classList.remove('hidden')
    }
  })

  const clock = new THREE.Clock()

  function render() {
    requestAnimationFrame(render)

    const delta = clock.getDelta()

    trailTexture.update(delta)
    autoTrailTexture.update(delta)

    uniforms.touchTexture.value = trailTexture.texture
    uniforms.autoTouchTexture.value = autoTrailTexture.texture

    planeUniforms.time.value += delta


    // feed previous frame
    planeUniforms.uPrevFrame.value = rtB.texture

    // render scene INTO rtA
    renderer.setRenderTarget(rtA)
    renderer.clear()
    renderer.render(scene, camera)

    // render final output to screen
    renderer.setRenderTarget(null)
    renderer.render(scene, camera)

      // swap buffers
      ;[rtA, rtB] = [rtB, rtA]

  }

  render()
}

function setupMouseEvents({ raycaster, pointer, trailTexture, autoTrailTexture, getSize }) {
  const fboScene = new THREE.Scene()
  const fboCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const fboMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial()
  )
  fboScene.add(fboMesh)

  const throttle = (fn, limit) => {
    let wait = false
    return (...args) => {
      if (!wait) {
        fn(...args)
        wait = true
        setTimeout(() => (wait = false), limit)
      }
    }
  }

  window.addEventListener(
    'pointermove',
    throttle(({ clientX, clientY }) => {
      const { width, height } = getSize()
      pointer.x = (clientX / width) * 2 - 1
      pointer.y = -(clientY / height) * 2 + 1

      raycaster.setFromCamera(pointer, fboCamera)
      const hit = raycaster.intersectObject(fboMesh)[0]
      if (hit) trailTexture.addTouch(hit.uv)
    }, 16)
  )

  function autoMove() {
    const start = { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 }
    const end = { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 }

    gsap.to(start, {
      delay: Math.random() * 2,
      x: end.x,
      y: end.y,
      duration: Math.random() * 2 + 1,
      ease: 'expo.inOut',
      onUpdate: () => {
        raycaster.setFromCamera(start, fboCamera)
        const hit = raycaster.intersectObject(fboMesh)[0]
        if (hit) autoTrailTexture.addTouch(hit.uv)
      },
      onComplete: autoMove
    })
  }

  autoMove()
}

function setUpLoadingManager(canvasContainer) {
  const manager = new THREE.LoadingManager()
  const scroller = document.querySelector('.scroller')
  const loadingBar = document.querySelector('.loading-wrap .mid .loading-bar')

  manager.onProgress = (_, loaded, total) => {
    loadingBar.style.width = `${Math.round((loaded / total) * 100)}%`
  }

  manager.onLoad = () => {
    canvasContainer.classList.remove('hidden')
    setTimeout(() => {
      scroller.classList.add('loaded')
      window.dispatchEvent(new Event('resize'))
    }, 1000)
  }

  return manager
}

function loadModel(scene, loader, uniforms) {
  loader.load('/model.glb', gltf => {
    gltf.scene.traverse(child => {
      console.log({
        name: child.name,
        type: child.type,
        isMesh: child.isMesh
      })

      if (!child.isMesh) return

      child.material = new THREE.ShaderMaterial({
        uniforms: {
          ...uniforms,
          map: { value: child.material.map },
          emissive: { value: child.material.emissiveMap }
        },
        vertexShader,
        fragmentShader
      })
    })

    scene.add(gltf.scene)
  })
}


document.addEventListener('DOMContentLoaded', init)
