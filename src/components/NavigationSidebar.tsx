import React from 'react';
import { 
  LayoutDashboard, 
  UserCheck, 
  Users, 
  FolderKanban, 
  Crosshair, 
  FileText, 
  Building2, 
  Cpu, 
} from 'lucide-react';
import { ActiveTab, ClinicSetup } from '../types';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  clinic: ClinicSetup;
  savedCaseCount: number;
}

export const NavigationSidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  clinic,
  savedCaseCount
}) => {
  const navItems = [
    { id: 'dashboard' as ActiveTab, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'doctors' as ActiveTab, label: 'Doctors', icon: UserCheck },
    { id: 'patients' as ActiveTab, label: 'Patients', icon: Users },
    { id: 'cases' as ActiveTab, label: 'Saved Cases', icon: FolderKanban, badge: savedCaseCount },
    { id: 'navigation-session' as ActiveTab, label: 'Video Review', icon: Crosshair },
    { id: 'reports' as ActiveTab, label: 'Case Records', icon: FileText },
  ];

  return (
    <aside className="sidebar">
      {/* Clinic & Brand Header */}
      <div style={{ padding: '20px 18px', borderBottom: '1px solid var(--border-subtle)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(2, 132, 199, 0.3)'
          }}>
            <Crosshair size={22} color="#ffffff" strokeWidth={2.5} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontWeight: 800, fontSize: '1rem', letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
                NaviDent<span style={{ color: 'var(--accent-cyan)' }}>AI</span>
              </span>
              <span style={{ 
                fontSize: '0.625rem', 
                fontWeight: 700, 
                backgroundColor: 'rgba(2, 132, 199, 0.1)', 
                color: 'var(--accent-cyan)', 
                padding: '2px 5px', 
                borderRadius: '4px',
                border: '1px solid rgba(2, 132, 199, 0.25)'
              }}>
                Research prototype
              </span>
            </div>
            <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '175px' }}>
              {clinic.clinicName || 'Clinic not configured'}
            </p>
          </div>
        </div>

        {/* Setup Flow Direct Access Button */}
        <button
          onClick={() => setActiveTab('onboarding')}
          style={{
            marginTop: '16px',
            width: '100%',
            background: activeTab === 'onboarding' ? 'rgba(2, 132, 199, 0.1)' : 'var(--bg-surface)',
            border: activeTab === 'onboarding' ? '1px solid var(--accent-cyan)' : '1px solid var(--border-subtle)',
            color: activeTab === 'onboarding' ? 'var(--accent-cyan)' : 'var(--text-muted)',
            borderRadius: '8px',
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            fontSize: '0.78rem',
            fontWeight: 600,
            transition: 'all 0.2s ease'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={16} />
            <span>Clinic Onboarding & Case Wizard</span>
          </div>
          <span style={{ 
            fontSize: '0.65rem', 
            background: 'rgba(5, 150, 105, 0.1)', 
            color: 'var(--accent-emerald)', 
            padding: '2px 6px', 
            borderRadius: '4px',
            fontWeight: 700
          }}>
            STEPS 1-4
          </span>
        </button>
      </div>

      {/* Main Navigation Links */}
      <nav style={{ flex: 1, padding: '16px 12px', overflowY: 'auto' }}>
        <p style={{ 
          fontSize: '0.6875rem', 
          fontWeight: 700, 
          color: 'var(--text-muted)', 
          textTransform: 'uppercase', 
          letterSpacing: '0.08em', 
          padding: '0 8px 8px 8px' 
        }}>
          Navigation Console
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: isActive ? 'linear-gradient(90deg, rgba(2, 132, 199, 0.1) 0%, rgba(2, 132, 199, 0.02) 100%)' : 'transparent',
                  borderLeft: isActive ? '3px solid var(--accent-cyan)' : '3px solid transparent',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontWeight: isActive ? 600 : 500,
                  fontSize: '0.875rem',
                  textAlign: 'left',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Icon size={18} color={isActive ? 'var(--accent-cyan)' : 'var(--text-muted)'} />
                  <span>{item.label}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {item.badge !== undefined && (
                    <span style={{
                      fontSize: '0.72rem',
                      background: 'rgba(37, 99, 235, 0.1)',
                      color: 'var(--accent-blue)',
                      padding: '2px 7px',
                      borderRadius: '10px',
                      fontWeight: 600
                    }}>
                      {item.badge}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Integration status is unavailable until tracking hardware is configured. */}
      <div style={{ 
        padding: '14px 16px', 
        borderTop: '1px solid var(--border-subtle)',
        background: 'rgba(15, 23, 42, 0.03)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Cpu size={14} color="var(--accent-cyan)" />
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              Tracking hardware
            </span>
          </div>
          <span style={{ 
            fontSize: '0.625rem', 
            color: 'var(--text-muted)',
            fontWeight: 700, 
            display: 'flex', 
            alignItems: 'center', 
            gap: '4px' 
          }}>
            NOT CONNECTED
          </span>
        </div>

        <p style={{ margin: 0, fontSize: '0.68rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
          Camera preview is local only. No tracking, fiducial calibration, or live navigation feed is connected.
        </p>
      </div>
    </aside>
  );
};
