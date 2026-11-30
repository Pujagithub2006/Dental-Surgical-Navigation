import React, { useCallback, useEffect, useState } from 'react';
import { ClinicSetup, DoctorProfile, PatientProfile, SurgicalCaseConfig, ActiveTab } from './types';
import { initialClinicSetup } from './data/defaults';
import { api, setSessionToken, type DoctorRegistration } from './api';
import { AuthGate } from './components/AuthGate';
import { NavigationSidebar } from './components/NavigationSidebar';
import { TopHeader } from './components/TopHeader';
import { DashboardView } from './components/views/DashboardView';
import { DoctorsView } from './components/views/DoctorsView';
import { PatientsView } from './components/views/PatientsView';
import { CasesView } from './components/views/CasesView';
import { ReportsView } from './components/views/ReportsView';
import { OnboardingMaster } from './components/onboarding/OnboardingMaster';
import { SurgicalVideoNavigation } from './components/navigation3d/SurgicalVideoNavigation';

const THEME_STORAGE_KEY = 'dental-navigation-theme';

const getSavedTheme = (): 'dark' | 'light' => {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
};

export const App: React.FC = () => {
  const [clinic, setClinic] = useState<ClinicSetup>(initialClinicSetup);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [patients, setPatients] = useState<PatientProfile[]>([]);
  const [cases, setCases] = useState<SurgicalCaseConfig[]>([]);
  const [currentDoctor, setCurrentDoctor] = useState<DoctorProfile | null>(null);
  const [currentCase, setCurrentCase] = useState<SurgicalCaseConfig | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [wizardPatient, setWizardPatient] = useState<PatientProfile | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(getSavedTheme);
  const [apiError, setApiError] = useState('');
  const [loadingData, setLoadingData] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Theme still applies for this session when storage is unavailable.
    }
  }, [theme]);

  const handleAuthenticated = useCallback((doctor: DoctorProfile) => {
    setCurrentDoctor(doctor);
    setApiError('');
    setLoadingData(true);
  }, []);

  useEffect(() => {
    if (!currentDoctor) return;
    let active = true;
    Promise.all([api.doctors(), api.patients(), api.cases(), api.clinic()])
      .then(([doctorResult, patientResult, caseResult, clinicResult]) => {
        if (!active) return;
        setDoctors(doctorResult.doctors);
        setPatients(patientResult.patients);
        setCases(caseResult.cases);
        setClinic(clinicResult.clinic || initialClinicSetup);
      })
      .catch(error => {
        if (active) setApiError(error instanceof Error ? error.message : 'Could not load persisted records.');
      })
      .finally(() => {
        if (active) setLoadingData(false);
      });
    return () => { active = false; };
  }, [currentDoctor]);

  const handleStartNewCase = (patient?: PatientProfile) => {
    setWizardPatient(patient || patients[0] || null);
    setActiveTab('onboarding');
  };

  const handleLaunchNavigation = (caseConfig: SurgicalCaseConfig) => {
    setCurrentCase(caseConfig);
    setActiveTab('navigation-session');
    setWizardPatient(null);
  };

  const handleRegisterDoctor = async (profile: DoctorProfile, password: string): Promise<DoctorProfile> => {
    const data: DoctorRegistration = {
      name: profile.name,
      email: profile.email,
      password,
      licenseNumber: profile.licenseNumber,
      specialization: profile.specialization,
      yearsExperience: profile.yearsExperience,
      assignedRoom: profile.assignedRoom,
      avatarUrl: profile.avatarUrl,
    };
    try {
      const result = await api.addDoctor(data);
      setDoctors(previous => [...previous, result.doctor]);
      return result.doctor;
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not register doctor.');
      throw error;
    }
  };

  const handleCreatePatient = async (patient: PatientProfile, cbctFile?: File) => {
    try {
      const result = await api.addPatient(patient);
      if (cbctFile) await api.uploadCbct(result.patient.id, cbctFile);
      const refreshed = cbctFile ? (await api.patients()).patients : null;
      const storedPatient = refreshed?.find(item => item.id === result.patient.id) || result.patient;
      setPatients(previous => [...previous, storedPatient]);
      return storedPatient;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save patient record.';
      try {
        const { patients: storedPatients } = await api.patients();
        setPatients(storedPatients);
      } catch {
        setApiError(`${message} Patient records could not be reloaded.`);
        throw error;
      }
      setApiError(message);
      throw error;
    }
  };

  const handleUploadCbct = async (patientId: string, file: File) => {
    try {
      await api.uploadCbct(patientId, file);
      const { patients: storedPatients } = await api.patients();
      setPatients(storedPatients);
      const uploadedPatient = storedPatients.find(item => item.id === patientId);
      if (!uploadedPatient) throw new Error('Uploaded patient record could not be reloaded.');
      return uploadedPatient;
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'CBCT upload failed.');
      throw error;
    }
  };

  const handleSaveCase = async (caseConfig: SurgicalCaseConfig) => {
    try {
      const result = await api.addCase(caseConfig);
      setCases(previous => [result.case, ...previous]);
      setApiError('');
      return result.case;
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not save surgical case.');
      throw error;
    }
  };

  const handleSaveClinic = async (clinicData: ClinicSetup) => {
    try {
      const result = await api.saveClinic(clinicData);
      setClinic(result.clinic);
      setApiError('');
      return result.clinic;
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not save clinic profile.');
      throw error;
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setSessionToken(null);
      setCurrentDoctor(null);
      setCurrentCase(null);
      setDoctors([]);
      setPatients([]);
      setCases([]);
      setActiveTab('dashboard');
    }
  };

  if (!currentDoctor) return <AuthGate onAuthenticated={handleAuthenticated} />;
  if (loadingData) return <main className="auth-gate"><p>Loading records from the local database…</p></main>;

  return (
    <div className="app-container">
      <NavigationSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        clinic={clinic}
        savedCaseCount={cases.length}
      />
      <div className="main-content">
        <TopHeader
          currentDoctor={currentDoctor}
          onOpenNewCase={() => handleStartNewCase()}
          theme={theme}
          setTheme={setTheme}
          onLogout={() => { void handleLogout(); }}
        />
        {apiError && <div className="api-error" role="alert">{apiError}</div>}
        <main style={{ flex: 1, minHeight: 0 }}>
          {activeTab === 'dashboard' && (
            <DashboardView
              doctors={doctors}
              patients={patients}
              cases={cases}
              onOpenCase={handleLaunchNavigation}
              onLaunchNewCaseWizard={() => handleStartNewCase()}
              onNavigateToOnboarding={() => setActiveTab('onboarding')}
            />
          )}
          {activeTab === 'onboarding' && (
            <OnboardingMaster
              clinic={clinic}
              onUpdateClinic={handleSaveClinic}
              doctors={doctors}
              onRegisterDoctor={handleRegisterDoctor}
              patients={patients}
              onCreatePatient={handleCreatePatient}
              onUploadCbct={handleUploadCbct}
              onSaveCase={handleSaveCase}
              onLaunchNavigation={handleLaunchNavigation}
              initialPatient={wizardPatient}
              currentDoctor={currentDoctor}
            />
          )}
          {activeTab === 'doctors' && (
            <DoctorsView doctors={doctors} onOpenDoctorSetup={() => setActiveTab('onboarding')} />
          )}
          {activeTab === 'patients' && (
            <PatientsView
              patients={patients}
              onCreateNewCase={patient => handleStartNewCase(patient)}
              onOpenPatientSetup={() => setActiveTab('onboarding')}
            />
          )}
          {activeTab === 'cases' && (
            <CasesView
              cases={cases}
              patients={patients}
              doctors={doctors}
              onOpenCase={handleLaunchNavigation}
              onLaunchNewCaseWizard={() => handleStartNewCase()}
            />
          )}
          {activeTab === 'navigation-session' && currentCase && (
            <SurgicalVideoNavigation
              key={currentCase.id}
              caseConfig={currentCase}
              patient={patients.find(item => item.id === currentCase.patientId)}
              onExitNavigation={() => setActiveTab('cases')}
            />
          )}
          {activeTab === 'reports' && (
            <ReportsView cases={cases} patients={patients} doctors={doctors} />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
