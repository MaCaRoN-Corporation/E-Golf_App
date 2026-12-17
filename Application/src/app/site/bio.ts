import { Capacitor } from '@capacitor/core';
import { AccessControl, NativeBiometric } from '@capgo/capacitor-native-biometric';

/** Clé des identifiants dans le Keystore Android : une seule entrée, celle du site du club. */
const SERVER = 'lefort.reservations-golf.fr';

export interface Creds {
  username: string;
  password: string;
}

/** Ce qui a empêché de lire l'empreinte, pour choisir le message et la suite. */
export type BioFail = 'retry' | 'locked' | 'reset' | 'other';

export class BioError extends Error {
  constructor(readonly kind: BioFail) {
    super(kind);
  }
}

/** Codes BiometricAuthError du plugin → ce que l'app doit faire. */
export const failKind = (code: unknown): BioFail => {
  switch (String(code)) {
    case '10': // empreinte non reconnue
    case '11': // annulé par l'app
    case '15': // annulé par le système (écran éteint…)
    case '16': // l'utilisateur a fermé la fenêtre
      return 'retry';
    case '2': // trop d'essais : bloqué jusqu'au code du téléphone
    case '4': // trop d'essais : bloqué 30 s
      return 'locked';
    case '1': // plus de capteur utilisable
    case '3': // plus aucune empreinte enregistrée
    case '21': // clé effacée (empreintes modifiées, réinstallation)
      return 'reset';
    default:
      return 'other';
  }
};

const fail = (e: unknown): never => {
  throw new BioError(failKind((e as { code?: unknown })?.code));
};

const PROMPT = { title: 'Golf du Fort', subtitle: 'Déverrouiller avec ton empreinte', negativeButtonText: 'Annuler' };

/** Identifiants chiffrés par une clé du Keystore qui ne s'ouvre qu'avec l'empreinte (rien en clair sur le téléphone). */
const native = {
  async available(): Promise<boolean> {
    try {
      return (await NativeBiometric.isAvailable()).isAvailable;
    } catch {
      return false;
    }
  },
  async saved(): Promise<boolean> {
    try {
      return (await NativeBiometric.isCredentialsSaved({ server: SERVER })).isSaved;
    } catch {
      return false;
    }
  },
  async save(c: Creds): Promise<void> {
    await NativeBiometric.setCredentials({
      ...c,
      server: SERVER,
      accessControl: AccessControl.BIOMETRY_ANY,
      title: 'Lier ton empreinte',
      negativeButtonText: 'Annuler',
    }).catch(fail);
  },
  async get(): Promise<Creds> {
    return NativeBiometric.getSecureCredentials({ server: SERVER, ...PROMPT }).catch(fail);
  },
  async forget(): Promise<void> {
    await NativeBiometric.deleteCredentials({ server: SERVER }).catch(() => undefined);
  },
};

/** Navigateur (aperçu, tests) : empreinte simulée. Identifiants de démo seulement, jamais sur le téléphone. */
const KEY = 'eg-demo-bio';
const demo: typeof native = {
  available: async () => true,
  saved: async () => localStorage.getItem(KEY) !== null,
  save: async (c) => localStorage.setItem(KEY, JSON.stringify(c)),
  get: () =>
    new Promise((ok, ko) =>
      setTimeout(() => {
        const s = localStorage.getItem(KEY);
        return s ? ok(JSON.parse(s) as Creds) : ko(new BioError('reset'));
      }, 700),
    ),
  forget: async () => localStorage.removeItem(KEY),
};

export const Bio = Capacitor.isNativePlatform() ? native : demo;
