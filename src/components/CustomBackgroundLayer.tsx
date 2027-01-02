import React, { useEffect, useRef } from 'react';
import type { AppSettings } from '../types';

interface CustomBackgroundLayerProps {
  settings: AppSettings;
  paused?: boolean;
}

export const CustomBackgroundLayer: React.FC<CustomBackgroundLayerProps> = ({
  settings,
  paused = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgType = settings.customBgType;

  // Pause background wallpaper <video> whenever covered (e.g. Anime Studio) or window minimized
  useEffect(() => {
    const syncVideo = () => {
      const v = videoRef.current;
      if (!v) return;
      if (paused || document.hidden) v.pause();
      else v.play().catch(() => {});
    };
    syncVideo();
    document.addEventListener('visibilitychange', syncVideo);
    return () => document.removeEventListener('visibilitychange', syncVideo);
  }, [paused, bgType, settings.customBgUrl]);

  useEffect(() => {
    if (
      paused ||
      (bgType !== 'ambient-sakura' &&
        bgType !== 'ambient-rain' &&
        bgType !== 'ambient-stars')
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const count = bgType === 'ambient-rain' ? 95 : bgType === 'ambient-stars' ? 110 : 38;
    const particles = Array.from({ length: count }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 2 + Math.random() * (bgType === 'ambient-sakura' ? 6 : 2.5),
      vx: bgType === 'ambient-sakura' ? -0.6 - Math.random() * 0.9 : bgType === 'ambient-rain' ? -1.2 : 0,
      vy:
        bgType === 'ambient-rain'
          ? 7 + Math.random() * 6
          : bgType === 'ambient-sakura'
            ? 0.8 + Math.random() * 1.1
            : 0.05 + Math.random() * 0.15,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.03,
      alpha: 0.3 + Math.random() * 0.55,
    }));

    const draw = (t: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        p.x += p.vx + (bgType === 'ambient-sakura' ? Math.sin(t * 0.001 + p.angle) * 0.45 : 0);
        p.y += p.vy;
        p.angle += p.spin;

        if (p.y > canvas.height + 20) {
          p.y = -15;
          p.x = Math.random() * canvas.width;
        }
        if (p.x < -20) p.x = canvas.width + 15;
        if (p.x > canvas.width + 20) p.x = -15;

        if (bgType === 'ambient-sakura') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = `rgba(244, 162, 184, ${p.alpha})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (bgType === 'ambient-rain') {
          ctx.strokeStyle = `rgba(125, 195, 225, ${p.alpha * 0.7})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 3, p.y + 16);
          ctx.stroke();
        } else {
          const twinkle = 0.45 + 0.55 * Math.sin(t * 0.002 + p.angle * 5);
          ctx.fillStyle = `rgba(255, 244, 214, ${p.alpha * twinkle})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [bgType, paused]);

  if (bgType === 'none') return null;

  const mediaStyle: React.CSSProperties = {
    opacity: settings.customBgOpacity,
    filter: settings.customBgBlur > 0 ? `blur(${settings.customBgBlur}px)` : undefined,
  };

  return (
    <div className="custom-bg-layer" aria-hidden="true">
      {bgType === 'image' && settings.customBgUrl && (
        <img src={settings.customBgUrl} alt="" className="custom-bg-media" style={mediaStyle} />
      )}
      {bgType === 'video' && settings.customBgUrl && (
        <video
          ref={videoRef}
          src={settings.customBgUrl}
          className="custom-bg-media"
          style={mediaStyle}
          autoPlay={!paused}
          loop
          muted
          playsInline
        />
      )}
      {(bgType === 'ambient-sakura' ||
        bgType === 'ambient-rain' ||
        bgType === 'ambient-stars') && (
        <canvas
          ref={canvasRef}
          className="custom-bg-canvas"
          style={{ opacity: Math.min(1, settings.customBgOpacity + 0.35) }}
        />
      )}
    </div>
  );
};
