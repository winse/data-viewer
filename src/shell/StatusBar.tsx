import React from 'react';

export interface StatusBarItem {
  id: string;
  content: React.ReactNode;
  align?: 'left' | 'right';
}

export interface StatusBarProps {
  items: StatusBarItem[];
  className?: string;
}

export const StatusBar: React.FC<StatusBarProps> = ({ items, className = '' }) => {
  const left = items.filter((i) => i.align !== 'right');
  const right = items.filter((i) => i.align === 'right');

  return (
    <footer className={`dv-status-bar ${className}`}>
      <div className="dv-status-bar-group">
        {left.map((item) => (
          <span key={item.id} className="dv-status-bar-item">
            {item.content}
          </span>
        ))}
      </div>
      <div className="dv-status-bar-group">
        {right.map((item) => (
          <span key={item.id} className="dv-status-bar-item">
            {item.content}
          </span>
        ))}
      </div>
    </footer>
  );
};
