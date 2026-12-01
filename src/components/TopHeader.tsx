import React from 'react';
import { LogOut, PlusCircle } from 'lucide-react';
import { DoctorProfile } from '../types';

interface TopHeaderProps {
  currentDoctor: DoctorProfile;
  onOpenNewCase: () => void;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  currentDoctor,
  onOpenNewCase,
  onLogout,
}) => (
  <header className="top-navbar">
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <img
        src={currentDoctor.avatarUrl || undefined}
        alt=""
        style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border-active)' }}
      />
      <div>
        <strong style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-primary)' }}>{currentDoctor.name}</strong>
        <span style={{ fontSize: '0.7rem', color: 'var(--accent-cyan)' }}>
          {currentDoctor.specialization} · Authenticated
        </span>
      </div>
      <span className="badge-status badge-cyan">LOCAL DATABASE</span>
    </div>

    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <button onClick={onOpenNewCase} className="btn-primary">
        <PlusCircle size={16} />
        <span>New Surgical Case</span>
      </button>
      <button onClick={onLogout} className="btn-secondary" title="Sign out">
        <LogOut size={16} />
        <span>Sign out</span>
      </button>
    </div>
  </header>
);
