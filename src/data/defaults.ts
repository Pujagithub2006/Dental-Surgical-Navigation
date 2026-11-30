import { ClinicSetup } from '../types';

export const initialClinicSetup: ClinicSetup = {
  clinicName: '',
  registrationNumber: '',
  regulatoryBody: '',
  location: {
    address: '',
    city: '',
    state: '',
    postalCode: '',
    country: '',
    orSuitesCount: 1,
  },
  contact: {
    phone: '',
    emergencyLine: '',
    email: '',
    website: '',
  },
  adminAccount: {
    adminName: '',
    workEmail: '',
    securityClearance: 'Level 2 (Biomedical Staff)',
    role: '',
    twoFactorEnabled: false,
  },
  setupCompleted: false,
};
