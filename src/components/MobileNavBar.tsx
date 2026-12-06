import React from 'react';
import { BookOpen, Brain, Settings } from 'lucide-react';
import type { UiLanguage } from '../types';

interface MobileNavBarProps {
  activeTab: 'library' | 'srs' | 'settings';
  language: UiLanguage;
  dueCardsCount: number;
  onSelectLibrary: () => void;
  onSelectSrs: () => void;
  onOpenSettings: () => void;
}

export const MobileNavBar: React.FC<MobileNavBarProps> = ({
  activeTab,
  language,
  dueCardsCount,
  onSelectLibrary,
  onSelectSrs,
  onOpenSettings,
}) => {
  const isVi = language === 'vi';
  return (
    <nav className="m3-bottom-nav" aria-label="Primary navigation">
      <button
        type="button"
        className={`m3-nav-item ${activeTab === 'library' ? 'active' : ''}`}
        onClick={onSelectLibrary}
      >
        <span className="m3-nav-pill">
          <BookOpen size={20} />
        </span>
        <span className="m3-nav-label">{isVi ? 'Thư viện' : 'Library'}</span>
      </button>

      <button
        type="button"
        className={`m3-nav-item ${activeTab === 'srs' ? 'active' : ''}`}
        onClick={onSelectSrs}
      >
        <span className="m3-nav-pill">
          <Brain size={20} />
          {dueCardsCount > 0 && <span className="m3-nav-badge">{dueCardsCount}</span>}
        </span>
        <span className="m3-nav-label">SRS Deck</span>
      </button>

      <button
        type="button"
        className={`m3-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
        onClick={onOpenSettings}
      >
        <span className="m3-nav-pill">
          <Settings size={20} />
        </span>
        <span className="m3-nav-label">{isVi ? 'Cài đặt' : 'Settings'}</span>
      </button>
    </nav>
  );
};
