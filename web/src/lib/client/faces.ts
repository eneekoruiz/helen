/** Asks this device whether it is really him: with his face, his fingerprint or the code he unlocks it with. */
import type { AccessInfo, FaceChallenge } from '../contract';
import { api, ApiError } from './api';

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
const text = (data: ArrayBuffer): string => btoa(Array.from(new Uint8Array(data), (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const known = (ids: string[]): PublicKeyCredentialDescriptor[] => ids.map((id) => ({ type: 'public-key', id: bytes(id) }));

/** This device can recognise him. */
export const canRecognise = async (): Promise<boolean> => (window.HelenApp ? window.HelenApp.faces.can() : typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)));

const THERE = 'Este dispositivo ya está puesto.';
const SILENT = 'No me ha llegado la respuesta de tu dispositivo. Prueba otra vez.';

/** Her app has the key itself: in there a page has no passkeys. */
const fromApp = <T>(answer: Promise<T>): Promise<T> =>
  answer.catch(({ code }: { code?: string }) => {
    throw new ApiError(0, code === 'there' ? THERE : code === 'missing' ? 'Este móvil todavía no te conoce. Sal, entra con tu contraseña y pon tu cara en Ajustes.' : SILENT);
  });

/** What the browser says when he cancels, or takes too long, is in English and about something else. */
const asked = async (question: Promise<Credential | null>): Promise<PublicKeyCredential> => {
  const answer = await question.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'InvalidStateError') throw new ApiError(0, THERE);
    return null;
  });
  if (!answer) throw new ApiError(0, SILENT);
  return answer as PublicKeyCredential;
};

export async function addFace(): Promise<AccessInfo> {
  const { challenge, rp, user, ids } = await api<FaceChallenge>('/api/access', { do: 'reto', para: 'poner' });
  if (window.HelenApp) return api<AccessInfo>('/api/access', { do: 'poner', ...(await fromApp(window.HelenApp.faces.add(challenge, ids))) });
  const { id, response } = await asked(
    navigator.credentials.create({
      publicKey: {
        challenge: bytes(challenge),
        rp: { id: rp, name: 'Helen' },
        user: { id: bytes(user.id), name: user.name, displayName: user.name },
        // P-256, and RSA for the Windows computers that only have that.
        pubKeyCredParams: [-7, -257].map((alg) => ({ type: 'public-key', alg })),
        excludeCredentials: known(ids),
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      },
    }),
  );
  const made = response as AuthenticatorAttestationResponse;
  const key = made.getPublicKey();
  if (!key) throw new ApiError(0, 'Este dispositivo usa una clave que no conozco.');
  return api<AccessInfo>('/api/access', { do: 'poner', id, key: text(key), client: text(made.clientDataJSON), auth: text(made.getAuthenticatorData()) });
}

async function show(): Promise<void> {
  const { challenge, rp, ids } = await api<FaceChallenge>('/api/access', { do: 'reto', para: 'abrir' });
  if (window.HelenApp) return void (await api('/api/access', { do: 'abrir', ...(await fromApp(window.HelenApp.faces.show(challenge, ids))) }));
  const { id, response } = await asked(navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: rp, allowCredentials: known(ids), userVerification: 'required' } }));
  const given = response as AuthenticatorAssertionResponse;
  await api('/api/access', { do: 'abrir', id, client: text(given.clientDataJSON), auth: text(given.authenticatorData), signature: text(given.signature) });
}

let asking: Promise<void> | undefined;
/** Once at a time: writing the code of the phone takes him out of the page, and coming back would ask again. */
export const showFace = (): Promise<void> => (asking ??= show().finally(() => (asking = undefined)));
