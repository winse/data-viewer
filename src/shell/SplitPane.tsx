import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface SplitPaneProps {
  direction?: 'horizontal' | 'vertical';
  initialPrimaryPercent?: number;
  minPrimaryPercent?: number;
  maxPrimaryPercent?: number;
  primary: React.ReactNode;
  secondary: React.ReactNode;
  onResizeEnd?: (percent: number) => void;
  className?: string;
}

export const SplitPane: React.FC<SplitPaneProps> = ({
  direction = 'horizontal',
  initialPrimaryPercent = 30,
  minPrimaryPercent = 15,
  maxPrimaryPercent = 75,
  primary,
  secondary,
  onResizeEnd,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(initialPrimaryPercent);
  const [dragging, setDragging] = useState(false);

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!dragging || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const raw =
        direction === 'horizontal'
          ? ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100
          : ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      const clamped = Math.max(minPrimaryPercent, Math.min(maxPrimaryPercent, raw));
      setPercent(clamped);
    },
    [dragging, direction, minPrimaryPercent, maxPrimaryPercent],
  );

  const handleMouseUp = useCallback(() => {
    if (!dragging) return;
    setDragging(false);
    onResizeEnd?.(percent);
  }, [dragging, onResizeEnd, percent]);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, handleMouseMove, handleMouseUp]);

  const isHorizontal = direction === 'horizontal';

  return (
    <div
      ref={containerRef}
      className={`dv-split-pane dv-split-${direction} ${dragging ? 'is-dragging' : ''} ${className}`}
      style={{
        display: 'flex',
        flexDirection: isHorizontal ? 'row' : 'column',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <div
        className="dv-split-primary"
        style={{
          [isHorizontal ? 'width' : 'height']: `${percent}%`,
          overflow: 'auto',
          flexShrink: 0,
        }}
      >
        {primary}
      </div>
      <div
        className="dv-split-handle"
        role="separator"
        aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
        onMouseDown={() => setDragging(true)}
        style={{
          [isHorizontal ? 'width' : 'height']: '5px',
          cursor: isHorizontal ? 'col-resize' : 'row-resize',
          flexShrink: 0,
        }}
      />
      <div className="dv-split-secondary" style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
        {secondary}
      </div>
    </div>
  );
};
