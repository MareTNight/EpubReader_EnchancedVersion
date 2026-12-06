import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

interface MobileBottomSheetProps {
  open: boolean;
  title?: React.ReactNode;
  initialDetent?: 'peek' | 'expanded';
  onClose: () => void;
  children: React.ReactNode;
}

export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  open,
  title,
  initialDetent = 'peek',
  onClose,
  children,
}) => {
  const [detent, setDetent] = useState<'peek' | 'expanded'>(initialDetent);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setDetent(initialDetent);
      setDragOffsetY(0);
    }
  }, [open, initialDetent]);

  if (!open) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    // Allow dragging up (negative) slightly and down (positive) freely
    setDragOffsetY(Math.max(-120, dy));
  };

  const handleTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    const dy = dragOffsetY;
    dragStartYRef.current = null;
    setDragOffsetY(0);

    if (dy < -55) {
      setDetent('expanded');
    } else if (dy > 90) {
      if (detent === 'expanded') {
        setDetent('peek');
      } else {
        onClose();
      }
    }
  };

  return (
    <div className="m3-sheet-backdrop" onClick={onClose}>
      <div
        className={`m3-bottom-sheet detent-${detent}`}
        style={
          dragOffsetY !== 0
            ? { transform: `translateY(${Math.max(0, dragOffsetY)}px)`, transition: 'none' }
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="m3-sheet-drag-zone"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="m3-sheet-handle" />
          <div className="m3-sheet-header">
            <div className="m3-sheet-title">{title}</div>
            <div className="m3-sheet-header-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDetent((d) => (d === 'peek' ? 'expanded' : 'peek'))}
                aria-label="Toggle sheet height"
              >
                {detent === 'peek' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
          </div>
        </div>

        <div className="m3-sheet-content">{children}</div>
      </div>
    </div>
  );
};
