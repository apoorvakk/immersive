import * as THREE from 'three';

// ============================================
// Shaders
// ============================================
export const quadVS = `
  precision highp float;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

const splatFS = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTarget;
  uniform vec2 point;
  uniform vec3 color;
  uniform float radius;
  uniform float aspect;
  
  void main() {
    vec2 p = vUv - point;
    p.x *= aspect;
    float r = radius;
    float a = exp(-dot(p, p) / r);
    vec3 base = texture2D(uTarget, vUv).rgb;
    gl_FragColor = vec4(base + color * a, 1.0);
  }
`;

const advectFS = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 texelSize;
  uniform float dt;
  uniform float dissipation;
  
  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 coord = vUv - dt * vel * texelSize;
    vec3 src = texture2D(uSource, coord).rgb;
    gl_FragColor = vec4(src * dissipation, 1.0);
  }
`;

export const imageVertexShader = `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uScale;
  
  void main() {
    vUv = uv;
    vec2 pos = position.xy * uScale;
    gl_Position = vec4(pos, 0.0, 1.0);
  }
`;

export const imageFragmentShader = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tMap;
  uniform sampler2D tFlowmap;
  uniform float uStrength;
  uniform int uSamples;
  
  void main() {
    vec2 uv = vUv;
    
    vec3 flow = texture2D(tFlowmap, vUv).rgb;
    vec2 offset = flow.rg * uStrength * 0.002;
    
    vec3 col = vec3(0.0);
    float count = float(max(uSamples, 1));
    
    for (int i = 0; i < 64; i++) {
      if (i >= uSamples) break;
      float f = float(i) / (count - 1.0);
      vec2 sampleUv = uv - offset * f;
      sampleUv = clamp(sampleUv, 0.0, 1.0);
      col += texture2D(tMap, sampleUv).rgb;
    }
    col /= count;
    
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ============================================
// Flowmap Class
// ============================================
export class Flowmap {
    constructor(renderer, width = 512, height = 512) {
        this.renderer = renderer;
        this.width = width;
        this.height = height;

        const rtOptions = {
            type: THREE.FloatType,
            format: THREE.RGBAFormat,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter
        };

        this._rt1 = new THREE.WebGLRenderTarget(width, height, rtOptions);
        this._rt2 = new THREE.WebGLRenderTarget(width, height, rtOptions);

        this._camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        this.scene = new THREE.Scene();
        const geom = new THREE.PlaneGeometry(2, 2);

        // Advect material
        this.advectMat = new THREE.ShaderMaterial({
            vertexShader: quadVS,
            fragmentShader: advectFS,
            uniforms: {
                uVelocity: { value: null },
                uSource: { value: null },
                texelSize: { value: new THREE.Vector2(1 / width, 1 / height) },
                dt: { value: 0.016 },
                dissipation: { value: 0.98 }
            }
        });
        this.advectQuad = new THREE.Mesh(geom, this.advectMat);
        this.scene.add(this.advectQuad);

        // Splat material
        this.splatMat = new THREE.ShaderMaterial({
            vertexShader: quadVS,
            fragmentShader: splatFS,
            uniforms: {
                uTarget: { value: null },
                point: { value: new THREE.Vector2(0.5, 0.5) },
                color: { value: new THREE.Vector3(0, 0, 0) },
                radius: { value: 0.1 },
                aspect: { value: 1.0 }
            }
        });
        this.splatQuad = new THREE.Mesh(geom.clone(), this.splatMat);

        this._tempScene = new THREE.Scene();
        this._tempScene.add(this.splatQuad);

        this.read = this._rt1;
        this.write = this._rt2;
    }

    swap() {
        const t = this.read;
        this.read = this.write;
        this.write = t;
    }

    splat(x, y, dx, dy, options = {}) {
        const scale = options.scale || 3.0;
        const radius = options.radius || 0.05;

        this.splatMat.uniforms.uTarget.value = this.read.texture;
        this.splatMat.uniforms.point.value.set(x, y);
        this.splatMat.uniforms.color.value.set(dx * scale, dy * scale, 0.0);
        this.splatMat.uniforms.radius.value = radius;
        this.splatMat.uniforms.aspect.value = 1.0;

        this.renderer.setRenderTarget(this.write);
        this.renderer.render(this._tempScene, this._camera);
        this.swap();
        this.renderer.setRenderTarget(null);
    }

    update(dt, dissipation = 0.985) {
        this.advectMat.uniforms.uVelocity.value = this.read.texture;
        this.advectMat.uniforms.uSource.value = this.read.texture;
        this.advectMat.uniforms.dt.value = dt;
        this.advectMat.uniforms.dissipation.value = dissipation;

        this.renderer.setRenderTarget(this.write);
        this.renderer.render(this.scene, this._camera);
        this.swap();
        this.renderer.setRenderTarget(null);
    }

    getTexture() {
        return this.read.texture;
    }

    dispose() {
        this._rt1.dispose();
        this._rt2.dispose();
        this.advectMat.dispose();
        this.splatMat.dispose();
    }
}

// ============================================
// VideoFluid - Main controller for fluid effect on an image/video
// ============================================
export class VideoFluid {
    constructor(renderer, options = {}) {
        this.renderer = renderer;
        this.options = {
            flowmapSize: options.flowmapSize || 512,
            strength: options.strength || 15.0,
            samples: options.samples || 55,
            scale: options.scale || 0.6,
            ...options
        };

        this.flowmap = new Flowmap(renderer, this.options.flowmapSize, this.options.flowmapSize);
        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        this.imageMesh = null;
        this.imageMaterial = null;
        this.imageScale = { x: this.options.scale, y: this.options.scale };
        this.imageBounds = { left: 0, right: 0, top: 0, bottom: 0 };

        this.prevMouse = null;

        this._setupEventListeners();
    }

    loadTexture(url) {
        return new Promise((resolve, reject) => {
            const textureLoader = new THREE.TextureLoader();
            textureLoader.load(
                url,
                (texture) => {
                    texture.minFilter = THREE.LinearFilter;
                    texture.magFilter = THREE.LinearFilter;
                    texture.colorSpace = THREE.SRGBColorSpace;
                    this._createImageMesh(texture);
                    resolve(texture);
                },
                undefined,
                reject
            );
        });
    }

    setVideoTexture(videoElement) {
        const texture = new THREE.VideoTexture(videoElement);
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.colorSpace = THREE.SRGBColorSpace;
        this._createImageMesh(texture);
        return texture;
    }

    _createImageMesh(texture) {
        this._updateScale();

        this.imageMaterial = new THREE.ShaderMaterial({
            vertexShader: imageVertexShader,
            fragmentShader: imageFragmentShader,
            uniforms: {
                tMap: { value: texture },
                tFlowmap: { value: this.flowmap.getTexture() },
                uScale: { value: new THREE.Vector2(this.imageScale.x, this.imageScale.y) },
                uStrength: { value: this.options.strength },
                uSamples: { value: this.options.samples }
            }
        });

        const geometry = new THREE.PlaneGeometry(2, 2);
        this.imageMesh = new THREE.Mesh(geometry, this.imageMaterial);
        this.scene.add(this.imageMesh);

        this._updateBounds();
    }

    _updateScale() {
        const aspect = window.innerWidth / window.innerHeight;
        if (aspect > 1) {
            this.imageScale.x = this.options.scale / aspect;
            this.imageScale.y = this.options.scale;
        } else {
            this.imageScale.x = this.options.scale;
            this.imageScale.y = this.options.scale * aspect;
        }
    }

    _updateBounds() {
        this.imageBounds = {
            left: (1 - this.imageScale.x) / 2 * window.innerWidth,
            right: (1 + this.imageScale.x) / 2 * window.innerWidth,
            top: (1 - this.imageScale.y) / 2 * window.innerHeight,
            bottom: (1 + this.imageScale.y) / 2 * window.innerHeight
        };
    }

    _screenToImageUV(screenX, screenY) {
        const u = (screenX - this.imageBounds.left) / (this.imageBounds.right - this.imageBounds.left);
        const v = 1 - (screenY - this.imageBounds.top) / (this.imageBounds.bottom - this.imageBounds.top);
        return { x: u, y: v };
    }

    _isOverImage(x, y) {
        return x >= this.imageBounds.left && x <= this.imageBounds.right &&
            y >= this.imageBounds.top && y <= this.imageBounds.bottom;
    }

    _handlePointerMove = (e) => {
        if (this._isOverImage(e.clientX, e.clientY)) {
            document.body.style.cursor = 'pointer';

            const uv = this._screenToImageUV(e.clientX, e.clientY);

            if (this.prevMouse) {
                const prevUV = this._screenToImageUV(this.prevMouse.x, this.prevMouse.y);
                const dx = uv.x - prevUV.x;
                const dy = uv.y - prevUV.y;

                if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
                    this.flowmap.splat(uv.x, uv.y, dx, dy);
                }
            }

            this.prevMouse = { x: e.clientX, y: e.clientY };
        } else {
            document.body.style.cursor = 'default';
            this.prevMouse = null;
        }
    };

    _handleTouchMove = (e) => {
        if (e.touches.length > 0) {
            const touch = e.touches[0];

            if (this._isOverImage(touch.clientX, touch.clientY)) {
                const uv = this._screenToImageUV(touch.clientX, touch.clientY);

                if (this.prevMouse) {
                    const prevUV = this._screenToImageUV(this.prevMouse.x, this.prevMouse.y);
                    const dx = uv.x - prevUV.x;
                    const dy = uv.y - prevUV.y;
                    this.flowmap.splat(uv.x, uv.y, dx, dy);
                }

                this.prevMouse = { x: touch.clientX, y: touch.clientY };
            }
        }
    };

    _handlePointerLeave = () => {
        this.prevMouse = null;
    };

    _setupEventListeners() {
        window.addEventListener('pointermove', this._handlePointerMove);
        window.addEventListener('touchmove', this._handleTouchMove);
        window.addEventListener('pointerleave', this._handlePointerLeave);
    }

    resize() {
        this._updateScale();
        this._updateBounds();

        if (this.imageMaterial) {
            this.imageMaterial.uniforms.uScale.value.set(this.imageScale.x, this.imageScale.y);
        }
    }

    update(dt) {
        this.flowmap.update(dt);

        if (this.imageMaterial) {
            this.imageMaterial.uniforms.tFlowmap.value = this.flowmap.getTexture();
        }
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        window.removeEventListener('pointermove', this._handlePointerMove);
        window.removeEventListener('touchmove', this._handleTouchMove);
        window.removeEventListener('pointerleave', this._handlePointerLeave);

        this.flowmap.dispose();

        if (this.imageMaterial) {
            this.imageMaterial.dispose();
        }

        if (this.imageMesh) {
            this.imageMesh.geometry.dispose();
        }
    }
}
