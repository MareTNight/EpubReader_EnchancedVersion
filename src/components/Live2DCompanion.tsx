import React, { useEffect, useRef, useState } from 'react';
import { EyeOff, Minimize2, Move } from 'lucide-react';
import type { AppSettings, CompanionMood } from '../types';
import { subscribeAudioLevel } from '../utils/audioPlayer';
import { getBundledHibikiUrl } from '../platform/env';
import { CubismLive2DCanvas } from './CubismLive2DCanvas';

import chibiIdleUrl from '../assets/companion/chibi_idle.png';
import chibiBlinkUrl from '../assets/companion/chibi_blink.png';
import chibiTalkUrl from '../assets/companion/chibi_talk.png';
import chibiHappyUrl from '../assets/companion/chibi_happy.png';

interface Live2DCompanionProps {
  settings: AppSettings;
  mood: CompanionMood;
  bubbleText: string | null;
  compactReadingMode?: boolean;
  bottomSafeOffset?: number;
  onHide: () => void;
}

type ExpressionKey = 'idle' | 'blink' | 'talk' | 'happy';

const VERTEX_SHADER_SRC = `
  attribute vec2 a_uv;
  varying vec2 v_uv;

  uniform float u_time;
  uniform vec2 u_look;
  uniform float u_bounce;
  uniform float u_talk;

  void main() {
    v_uv = a_uv;
    float u = a_uv.x;
    float v = a_uv.y;

    vec2 p = vec2((u - 0.5) * 1.66, (0.5 - v) * 1.72);

    float groundMask = smoothstep(0.92, 0.52, v);
    float breath = sin(u_time * 1.95) * 0.011;
    p.y += breath * groundMask;
    p.x *= 1.0 + breath * 0.35 * smoothstep(0.85, 0.58, v) * smoothstep(0.42, 0.58, v);

    float headMask = smoothstep(0.56, 0.44, v);
    vec2 neck = vec2((0.51 - 0.5) * 1.66, (0.5 - 0.54) * 1.72);
    vec2 rel = p - neck;
    float tilt = -u_look.x * 0.065 + sin(u_time * 1.25) * 0.018 + u_bounce * 0.045;
    float ct = cos(tilt * headMask);
    float st = sin(tilt * headMask);
    vec2 rotated = vec2(rel.x * ct - rel.y * st, rel.x * st + rel.y * ct);
    p = neck + rotated;

    float faceCenterMask = headMask * smoothstep(0.42, 0.14, abs(u - 0.51)) * smoothstep(0.14, 0.35, v);
    p.x += u_look.x * 0.022 * faceCenterMask;
    p.y -= u_look.y * 0.018 * faceCenterMask;

    float ahogeMask = smoothstep(0.16, 0.02, v) * smoothstep(0.28, 0.0, abs(u - 0.50));
    float ahogeSway = sin(u_time * 4.4) * 0.028 + sin(u_time * 7.2) * 0.012 * u_bounce - u_look.x * 0.032;
    p.x += ahogeSway * ahogeMask;
    p.y += abs(ahogeSway) * 0.25 * ahogeMask;

    float hairBandY = smoothstep(0.32, 0.54, v) * smoothstep(0.84, 0.64, v);
    float leftHair = smoothstep(0.36, 0.06, u) * hairBandY;
    float rightHair = smoothstep(0.66, 0.94, u) * hairBandY;
    float hairWaveL = sin(u_time * 2.35 - v * 6.0) * 0.026 + sin(u_time * 3.8 + u * 5.0) * 0.010;
    float hairWaveR = sin(u_time * 2.15 - v * 6.0 + 1.3) * 0.026 + sin(u_time * 3.5 - u * 5.0) * 0.010;
    p.x += (hairWaveL * leftHair + hairWaveR * rightHair);
    p.y += (hairWaveL * 0.45 * leftHair - hairWaveR * 0.45 * rightHair);

    float armMask = smoothstep(0.48, 0.62, v) * smoothstep(0.74, 0.64, v) * smoothstep(0.14, 0.32, abs(u - 0.51));
    p.y += (u_talk * 0.012 + u_bounce * 0.035) * armMask;

    p.y += u_bounce * 0.085 * smoothstep(0.98, 0.72, v);
    p.x *= 1.0 - u_bounce * 0.03;

    gl_Position = vec4(p, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;
  varying vec2 v_uv;
  uniform sampler2D u_tex;

  void main() {
    vec4 color = texture2D(u_tex, v_uv);
    if (color.a < 0.01) discard;
    gl_FragColor = color;
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function createArtMeshGrid(cols: number, rows: number): { vertices: Float32Array; indices: Uint16Array } {
  const vertices = new Float32Array((cols + 1) * (rows + 1) * 2);
  let ptr = 0;
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols; x++) {
      vertices[ptr++] = x / cols;
      vertices[ptr++] = y / rows;
    }
  }
  const indices = new Uint16Array(cols * rows * 6);
  let idx = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const a = y * (cols + 1) + x;
      const b = a + 1;
      const c = a + (cols + 1);
      const d = c + 1;
      indices[idx++] = a;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = b;
      indices[idx++] = d;
      indices[idx++] = c;
    }
  }
  return { vertices, indices };
}

export const Live2DCompanion: React.FC<Live2DCompanionProps> = ({
  settings,
  mood,
  bubbleText,
  compactReadingMode = false,
  bottomSafeOffset = 48,
  onHide,
}) => {
  const [pos, setPos] = useState({ x: 14, y: bottomSafeOffset });
  const [petSparkle, setPetSparkle] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [fallbackExpr, setFallbackExpr] = useState<ExpressionKey>('idle');
  const [mobileExpandedInReader, setMobileExpandedInReader] = useState(false);
  const [isSpeakingLive, setIsSpeakingLive] = useState(false);

  useEffect(() => {
    if (!compactReadingMode) setMobileExpandedInReader(false);
  }, [compactReadingMode]);

  useEffect(() => {
    setPos((prev) => ({ ...prev, y: Math.max(prev.y, bottomSafeOffset) }));
  }, [bottomSafeOffset]);

  const widgetRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const dragStartRef = useRef({ mx: 0, my: 0, sx: 0, sy: 0 });

  const targetLookRef = useRef({ x: 0, y: 0 });
  const currentLookRef = useRef({ x: 0, y: 0 });
  const audioLevelRef = useRef(0);
  const speakingRef = useRef(false);
  const blinkingRef = useRef(false);
  const moodRef = useRef<CompanionMood>(mood);
  const petRef = useRef(false);
  const bounceRef = useRef(0);

  moodRef.current = mood;
  petRef.current = petSparkle;

  useEffect(() => {
    if (mood === 'happy') bounceRef.current = 1.0;
  }, [mood]);

  // Subscribe to real-time Web Audio RMS amplitude (strictly 0 while loading/silent!)
  useEffect(() => {
    return subscribeAudioLevel((level, speaking) => {
      audioLevelRef.current = level;
      speakingRef.current = speaking;
      setIsSpeakingLive(speaking);
      if (webglFailed) {
        setFallbackExpr(speaking && level > 0.16 ? 'talk' : 'idle');
      }
    });
  }, [webglFailed]);

  // Natural blinking for Chibi rig
  useEffect(() => {
    if (settings.l2dMode !== 'builtin-sakura') return;
    let t1 = 0;
    let t2 = 0;
    const schedule = () => {
      t1 = window.setTimeout(() => {
        blinkingRef.current = true;
        if (webglFailed) setFallbackExpr('blink');
        t2 = window.setTimeout(() => {
          blinkingRef.current = false;
          if (webglFailed) setFallbackExpr('idle');
          if (Math.random() < 0.18) {
            t1 = window.setTimeout(() => {
              blinkingRef.current = true;
              t2 = window.setTimeout(() => {
                blinkingRef.current = false;
                schedule();
              }, 110);
            }, 130);
          } else {
            schedule();
          }
        }, 130);
      }, 2400 + Math.random() * 3400);
    };
    schedule();
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [settings.l2dMode, webglFailed]);

  // Cursor tracking for Chibi rig
  useEffect(() => {
    if (settings.l2dMode !== 'builtin-sakura') return;
    const onMove = (e: MouseEvent) => {
      const el = widgetRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.38;
      targetLookRef.current = {
        x: Math.max(-1, Math.min(1, (e.clientX - cx) / 480)),
        y: Math.max(-1, Math.min(1, (e.clientY - cy) / 420)),
      };
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [settings.l2dMode]);

  // WebGL 60fps Live2D ArtMesh Loop (Chibi mode)
  useEffect(() => {
    if (!settings.l2dEnabled || settings.l2dMode !== 'builtin-sakura') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true });
    if (!gl) {
      setWebglFailed(true);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      setWebglFailed(true);
      return;
    }

    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setWebglFailed(true);
      return;
    }

    gl.useProgram(prog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const { vertices, indices } = createArtMeshGrid(28, 36);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const aUvLoc = gl.getAttribLocation(prog, 'a_uv');
    gl.enableVertexAttribArray(aUvLoc);
    gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, 0, 0);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const uTimeLoc = gl.getUniformLocation(prog, 'u_time');
    const uLookLoc = gl.getUniformLocation(prog, 'u_look');
    const uBounceLoc = gl.getUniformLocation(prog, 'u_bounce');
    const uTalkLoc = gl.getUniformLocation(prog, 'u_talk');
    const uTexLoc = gl.getUniformLocation(prog, 'u_tex');

    const textures: Partial<Record<ExpressionKey, WebGLTexture>> = {};
    const urls: Record<ExpressionKey, string> = {
      idle: chibiIdleUrl,
      blink: chibiBlinkUrl,
      talk: chibiTalkUrl,
      happy: chibiHappyUrl,
    };

    let disposed = false;
    for (const key of Object.keys(urls) as ExpressionKey[]) {
      const img = new Image();
      img.onload = () => {
        if (disposed) return;
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        textures[key] = tex;
      };
      img.src = urls[key];
    }

    let rafId = 0;
    const startTs = performance.now();

    const render = (now: number) => {
      if (disposed) return;
      const t = (now - startTs) / 1000;

      currentLookRef.current.x += (targetLookRef.current.x - currentLookRef.current.x) * 0.1;
      currentLookRef.current.y += (targetLookRef.current.y - currentLookRef.current.y) * 0.1;
      bounceRef.current *= 0.91;
      if (bounceRef.current < 0.005) bounceRef.current = 0;

      let expr: ExpressionKey = 'idle';
      if (petRef.current || moodRef.current === 'happy') {
        expr = 'happy';
      } else if (speakingRef.current && audioLevelRef.current > 0.16) {
        expr = 'talk';
      } else if (blinkingRef.current) {
        expr = 'blink';
      }

      const tex = textures[expr] || textures.idle;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (tex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(uTexLoc, 0);
        gl.uniform1f(uTimeLoc, t);
        gl.uniform2f(uLookLoc, currentLookRef.current.x, currentLookRef.current.y);
        gl.uniform1f(uBounceLoc, bounceRef.current);
        gl.uniform1f(uTalkLoc, speakingRef.current ? audioLevelRef.current : 0.0);

        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      for (const tex of Object.values(textures)) {
        if (tex) gl.deleteTexture(tex);
      }
      if (vbo) gl.deleteBuffer(vbo);
      if (ibo) gl.deleteBuffer(ibo);
      gl.deleteProgram(prog);
    };
  }, [settings.l2dEnabled, settings.l2dMode]);

  if (!settings.l2dEnabled) return null;

  // Smart context-aware mode on Android/Mobile EPUB Reading:
  // Auto-collapse into a tiny unobtrusive avatar pill so EPUB text is 100% readable!
  if (compactReadingMode && !mobileExpandedInReader) {
    return (
      <div className="l2d-mobile-pill-wrap">
        {bubbleText && <div className="l2d-speech-bubble l2d-pill-bubble">{bubbleText}</div>}
        <button
          type="button"
          className={`l2d-mobile-avatar-pill ${isSpeakingLive ? 'speaking-ring' : ''}`}
          onClick={() => setMobileExpandedInReader(true)}
          title="Mở Live2D Companion"
        >
          <img src={chibiIdleUrl} alt="Live2D Companion" className="l2d-avatar-thumb" />
        </button>
      </div>
    );
  }

  const startDrag = (e: React.MouseEvent | React.TouchEvent) => {
    const pt = 'touches' in e ? e.touches[0] : e;
    if (!('touches' in e)) e.preventDefault();
    draggingRef.current = true;
    dragStartRef.current = { mx: pt.clientX, my: pt.clientY, sx: pos.x, sy: pos.y };
    const onMove = (ev: MouseEvent | TouchEvent) => {
      if (!draggingRef.current) return;
      const p = 'touches' in ev ? ev.touches[0] : ev;
      const nx = Math.max(
        4,
        Math.min(window.innerWidth - 160, dragStartRef.current.sx + (p.clientX - dragStartRef.current.mx))
      );
      const ny = Math.max(
        4,
        Math.min(window.innerHeight - 200, dragStartRef.current.sy - (p.clientY - dragStartRef.current.my))
      );
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      draggingRef.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onUp);
  };

  const scale = settings.l2dScale || 1.0;
  const isHappy = petSparkle || mood === 'happy';
  const isCustomVideo =
    settings.l2dMode === 'custom-media' && settings.l2dCustomUrl.toLowerCase().endsWith('.webm');

  const fallbackImgUrl = isHappy
    ? chibiHappyUrl
    : fallbackExpr === 'talk'
      ? chibiTalkUrl
      : fallbackExpr === 'blink'
        ? chibiBlinkUrl
        : chibiIdleUrl;

  const triggerSparkle = () => {
    bounceRef.current = 1.0;
    setPetSparkle(true);
    window.setTimeout(() => setPetSparkle(false), 1250);
  };

  const cubismModelUrl =
    settings.l2dMode === 'hibiki-l2d'
      ? getBundledHibikiUrl()
      : settings.l2dMode === 'custom-l2d-zip' && settings.l2dCustomUrl
        ? settings.l2dCustomUrl
        : null;

  return (
    <div
      ref={widgetRef}
      className="l2d-companion-widget"
      style={{
        left: `${pos.x}px`,
        bottom: `${pos.y}px`,
        transform: `scale(${scale})`,
        transformOrigin: 'bottom left',
      }}
    >
      {bubbleText && <div className="l2d-speech-bubble">{bubbleText}</div>}

      <div className="l2d-controls-overlay">
        <button
          type="button"
          className="l2d-mini-btn"
          onMouseDown={startDrag}
          onTouchStart={startDrag}
          title="Drag"
        >
          <Move size={11} />
        </button>
        {compactReadingMode && (
          <button
            type="button"
            className="l2d-mini-btn"
            onClick={() => setMobileExpandedInReader(false)}
            title="Thu gọn thành icon"
          >
            <Minimize2 size={11} />
          </button>
        )}
        <button type="button" className="l2d-mini-btn" onClick={onHide} title="Hide">
          <EyeOff size={11} />
        </button>
      </div>

      {cubismModelUrl ? (
        <div className="cubism-l2d-stage">
          {isHappy && (
            <div className="chibi-sparkles" aria-hidden="true">
              <span className="sp-1">✦</span>
              <span className="sp-2">♥</span>
              <span className="sp-3">✦</span>
            </div>
          )}
          <CubismLive2DCanvas
            modelUrl={cubismModelUrl}
            mood={isHappy ? 'happy' : mood}
            width={240}
            height={310}
            onPat={triggerSparkle}
          />
        </div>
      ) : settings.l2dMode === 'custom-html' && settings.l2dCustomUrl ? (
        <iframe
          src={settings.l2dCustomUrl}
          className="l2d-custom-iframe"
          title="Custom Live2D Model"
          sandbox="allow-scripts allow-same-origin"
        />
      ) : settings.l2dMode === 'custom-media' && settings.l2dCustomUrl ? (
        isCustomVideo ? (
          <video
            src={settings.l2dCustomUrl}
            className="l2d-custom-media"
            autoPlay
            loop
            muted
            playsInline
          />
        ) : (
          <img src={settings.l2dCustomUrl} alt="Companion" className="l2d-custom-media" />
        )
      ) : (
        <div
          className={`chibi-l2d-stage ${isHappy ? 'is-happy' : ''}`}
          onClick={triggerSparkle}
          title="Live2D Chibi Companion (Click to pat • Drag handle to move)"
        >
          {isHappy && (
            <div className="chibi-sparkles" aria-hidden="true">
              <span className="sp-1">✦</span>
              <span className="sp-2">♥</span>
              <span className="sp-3">✦</span>
            </div>
          )}

          {webglFailed ? (
            <img src={fallbackImgUrl} alt="Chibi Companion" className="chibi-fallback-img" />
          ) : (
            <canvas ref={canvasRef} width={420} height={520} className="chibi-webgl-canvas" />
          )}
        </div>
      )}
    </div>
  );
};
