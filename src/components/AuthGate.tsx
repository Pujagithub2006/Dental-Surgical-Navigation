import React, { useEffect, useState } from 'react';
import { api, getSessionToken, setSessionToken, type DoctorRegistration } from '../api';
import type { DoctorProfile } from '../types';

interface AuthGateProps {
  onAuthenticated: (doctor: DoctorProfile) => void;
}

const initialForm: DoctorRegistration = {
  name: '',
  email: '',
  password: '',
  licenseNumber: '',
  specialization: 'Endodontist',
  yearsExperience: 0,
  assignedRoom: '',
};

export const AuthGate: React.FC<AuthGateProps> = ({ onAuthenticated }) => {
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const token = getSessionToken();
        if (token) {
          try {
            const { doctor } = await api.me();
            if (active) {
              onAuthenticated(doctor);
              return;
            }
          } catch {
            setSessionToken(null);
          }
        }
        const status = await api.status();
        if (active) setSetupRequired(status.setupRequired);
      } catch {
        if (active) setError('Cannot reach the API. Start the backend with `npm run api`, then reload this page.');
      }
    };
    void initialize();
    return () => { active = false; };
  }, [onAuthenticated]);

  const setField = (field: keyof DoctorRegistration, value: string | number) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = setupRequired
        ? await api.setup(form)
        : await api.login(form.email, form.password);
      setSessionToken(response.token);
      onAuthenticated(response.doctor);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  if (setupRequired === null && !error) {
    return <main className="auth-gate"><p>Connecting to the local clinical data service…</p></main>;
  }

  const firstRun = setupRequired === true;
  return (
    <main className="auth-gate">
      <form className="auth-gate__card" onSubmit={handleSubmit}>
        <p className="auth-gate__eyebrow">DENTAL SURGICAL NAVIGATION</p>
        <h1>{firstRun ? 'Create first doctor account' : 'Doctor sign in'}</h1>
        <p className="auth-gate__intro">
          {firstRun
            ? 'The first registered clinician account initializes this local database.'
            : 'Credentials are verified against the application database.'}
        </p>

        {firstRun && (
          <>
            <label>
              Full name
              <input required minLength={2} maxLength={120} value={form.name} onChange={event => setField('name', event.target.value)} />
            </label>
            <label>
              License number
              <input required minLength={3} maxLength={80} value={form.licenseNumber} onChange={event => setField('licenseNumber', event.target.value)} />
            </label>
            <label>
              Specialization
              <select value={form.specialization} onChange={event => setField('specialization', event.target.value as DoctorRegistration['specialization'])}>
                {['Implantologist', 'Oral Surgeon', 'Periodontist', 'Endodontist', 'General Dentist'].map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>
              Years of experience
              <input type="number" min="0" max="80" required value={form.yearsExperience} onChange={event => setField('yearsExperience', Number(event.target.value))} />
            </label>
            <label>
              Assigned room
              <input required minLength={1} maxLength={120} value={form.assignedRoom} onChange={event => setField('assignedRoom', event.target.value)} />
            </label>
          </>
        )}

        <label>
          Work email
          <input type="email" required autoComplete="username" value={form.email} onChange={event => setField('email', event.target.value)} />
        </label>
        <label>
          Password {firstRun && <span>(12 characters minimum)</span>}
          <input type="password" required minLength={firstRun ? 12 : 1} maxLength={256} autoComplete={firstRun ? 'new-password' : 'current-password'} value={form.password} onChange={event => setField('password', event.target.value)} />
        </label>

        {error && <p className="auth-gate__error" role="alert">{error}</p>}
        <button type="submit" disabled={busy || setupRequired === null}>
          {busy ? 'Please wait…' : firstRun ? 'Create account & sign in' : 'Sign in'}
        </button>
        <p className="auth-gate__footnote">
          Local development setup only. Doctor licenses are stored, not externally verified.
        </p>
      </form>
    </main>
  );
};
