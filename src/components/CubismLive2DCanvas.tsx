import React, { useEffect, useRef, useState } from 'react';
import * as PIXI from 'pixi.js';
import type { CompanionMood } from '../types';
import { subscribeAudioLevel } from '../utils/audioPlayer';

// Expose PIXI globally as required by pixi-live2d-display before importing it
(window as unknown as { PIXI: typeof PIXI }).PIXI = PIXI;

interface CubismLive2DCanvasProps {
  modelUrl: string;
  mood: CompanionMood;
  width?: number;
  height?: number;
  paused?: boolean;
  onPat?: () => void;
}

export const CubismLive2DCanvas: React.FC<CubismLive2DCanvasProps> = ({
  modelUrl,
  mood,
  width = 250,
  height = 320,
  paused = false,
  onPat,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const audioLevelRef = useRef(0);
  const speakingRef = useRef(false);
  const eyeOpenRef = useRef(1);
  const modelRef = useRef<any>(null);
  const pixiAppRef = useRef<PIXI.Application | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Subscribe to real-time Web Audio RMS amplitude (0 while loading/silent!)
  useEffect(() => {
    return subscribeAudioLevel((level, speaking) => {
      audioLevelRef.current = level;
      speakingRef.current = speaking;
    });
  }, []);

  // Pause PixiJS 60fps WebGL ticker completely when hidden (e.g. Anime Studio or minimized window) -> 0% GPU waste!
  useEffect(() => {
    const syncTicker = () => {
      const app = pixiAppRef.current;
      if (!app || !app.ticker) return;
      const shouldPause = paused || document.hidden;
      if (shouldPause) {
        if (app.ticker.started) app.ticker.stop();
      } else {
        if (!app.ticker.started) app.ticker.start();
      }
    };
    syncTicker();
    document.addEventListener('visibilitychange', syncTicker);
    return () => document.removeEventListener('visibilitychange', syncTicker);
  }, [paused]);

  // Natural smooth blinking loop (pauses cleanly when hidden/paused)
  useEffect(() => {
    if (paused) return;
    let rafId = 0;
    let nextBlinkAt = performance.now() + 2200;
    let blinkStartAt = 0;
    const BLINK_DURATION = 165;

    const tick = (now: number) => {
      if (!document.hidden && !pausedRef.current) {
        if (blinkStartAt > 0) {
          const p = (now - blinkStartAt) / BLINK_DURATION;
          if (p >= 1) {
            eyeOpenRef.current = 1;
            blinkStartAt = 0;
            nextBlinkAt = now + (Math.random() < 0.2 ? 180 : 2400 + Math.random() * 3400);
          } else {
            eyeOpenRef.current = Math.abs(p * 2 - 1);
          }
        } else if (now >= nextBlinkAt) {
          blinkStartAt = now;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [paused]);

  // React to app mood changes (Quiz / SRS / Mining)
  useEffect(() => {
    const model = modelRef.current;
    if (!model) return;
    try {
      if (mood === 'happy') {
        model.expression?.('Blushing');
        model.motion?.('Flick');
      } else if (mood === 'encourage') {
        model.expression?.('Surprised');
      } else if (mood === 'idle') {
        model.expression?.('Normal');
      }
    } catch {
      // ignore if custom model doesn't define these expression names
    }
  }, [mood]);

  // Initialize PixiJS + Cubism 4 Live2DModel
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !modelUrl) return;

    let disposed = false;
    let app: PIXI.Application | null = null;
    let removeMouseListener: (() => void) | null = null;

    setLoadError(null);

    (async () => {
      try {
        const wAny = window as unknown as { Live2DCubismCore?: unknown };
        if (!wAny.Live2DCubismCore) {
          throw new Error('Live2DCubismCore runtime script not loaded.');
        }

        const l2dMod = await import('pixi-live2d-display/cubism4');
        const { Live2DModel, SoundManager } = l2dMod;
        if (disposed) return;

        // Keep motion built-in wav sounds muted so they never overlap Japanese TTS study audio
        if (SoundManager) {
          SoundManager.volume = 0;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        app = new PIXI.Application({
          view: canvas,
          width,
          height,
          resolution: dpr,
          autoDensity: true,
          backgroundAlpha: 0,
          antialias: true,
        });
        pixiAppRef.current = app;
        if (pausedRef.current || document.hidden) {
          app.ticker?.stop();
        }

        const model = await Live2DModel.from(modelUrl, {
          autoInteract: false,
          autoUpdate: true,
        });

        if (disposed) {
          model.destroy();
          app.destroy(false);
          return;
        }

        modelRef.current = model;
        app.stage.addChild(model as unknown as PIXI.DisplayObject);

        // Fit model neatly inside canvas
        const naturalW = Math.max(1, model.width);
        const naturalH = Math.max(1, model.height);
        const fitScale = Math.min((width * 0.96) / naturalW, (height * 0.98) / naturalH);
        model.scale.set(fitScale);
        model.anchor.set(0.5, 1.0);
        model.x = width * 0.5;
        model.y = height * 1.0;

        // Hook right before Cubism coreModel.update() to apply exact RMS lip-sync & smooth blink
        const internal = model.internalModel as any;
        const setParamSafe = (coreModel: any, id: string, value: number) => {
          if (typeof coreModel?.setParameterValueById === 'function') {
            coreModel.setParameterValueById(id, value);
          }
        };

        if (internal && typeof internal.on === 'function') {
          internal.on('beforeModelUpdate', () => {
            const cm = internal.coreModel;
            if (!cm) return;

            // Real-time audio RMS lip-sync: 0 while loading/silent, smooth 0..1 when speaking!
            const mouthVal = speakingRef.current ? Math.min(1, audioLevelRef.current * 1.15) : 0;
            setParamSafe(cm, 'PARAM_MOUTH_OPEN_Y', mouthVal);
            setParamSafe(cm, 'ParamMouthOpenY', mouthVal);

            // Smooth natural blinking (only override when blinking is active)
            if (eyeOpenRef.current < 0.99) {
              setParamSafe(cm, 'PARAM_EYE_L_OPEN', eyeOpenRef.current);
              setParamSafe(cm, 'PARAM_EYE_R_OPEN', eyeOpenRef.current);
              setParamSafe(cm, 'ParamEyeLOpen', eyeOpenRef.current);
              setParamSafe(cm, 'ParamEyeROpen', eyeOpenRef.current);
            }
          });
        }

        // Smooth full-window cursor eye & head tracking (skipped when paused/hidden)
        const onMouseMove = (e: MouseEvent) => {
          if (pausedRef.current || document.hidden || !canvas || !modelRef.current) return;
          const rect = canvas.getBoundingClientRect();
          const localX = e.clientX - rect.left;
          const localY = e.clientY - rect.top;
          modelRef.current.focus(localX, localY);
        };
        window.addEventListener('mousemove', onMouseMove, { passive: true });
        removeMouseListener = () => window.removeEventListener('mousemove', onMouseMove);
      } catch (err) {
        if (!disposed) {
          console.error('[CubismLive2DCanvas] Failed to load model:', err);
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      disposed = true;
      removeMouseListener?.();
      pixiAppRef.current = null;
      if (modelRef.current) {
        try {
          if (modelRef.current.internalModel?.motionManager) {
            modelRef.current.destroy();
          }
        } catch {
          // ignore
        }
        modelRef.current = null;
      }
      if (app) {
        try {
          app.destroy(false, { children: true, texture: true, baseTexture: true });
        } catch {
          // ignore
        }
      }
    };
  }, [modelUrl, width, height]);

  const handleTap = () => {
    const model = modelRef.current;
    if (model) {
      try {
        model.motion?.('Tap');
        model.expression?.('Blushing');
        window.setTimeout(() => {
          if (modelRef.current === model) {
            model.expression?.('Normal');
          }
        }, 1600);
      } catch {
        // ignore
      }
    }
    onPat?.();
  };

  if (loadError) {
    return <div className="l2d-error-box">Live2D error: {loadError}</div>;
  }

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="cubism-l2d-canvas"
      onClick={handleTap}
      title="Live2D Companion (Click to interact • Drag handle to move)"
    />
  );
};
