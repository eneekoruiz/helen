/** Asks this device whether it is really him: with his face, his fingerprint or the code he unlocks it with. */
import type { AccessInfo, FaceChallenge } from '../contract';
import { api, ApiError } from './api';

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
const text = (data: ArrayBuffer): string => btoa(Array.from(new Uint8Array(data), (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const known = (ids: string[]): PublicKeyCredentialDescriptor[] => ids.map((id) => ({ type: 'public-key', id: bytes(id) }));

/** This device can recognise him. */
export const canRecognise = async (): Promise<boolean> => typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));

/** What the browser says when he cancels, or takes too long, is in English and about something else. */
const asked = async (question: Promise<Credential | null>): Promise<PublicKeyCredential> => {
  const answer = await question.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'InvalidStateError') throw new ApiError(0, 'Este dispositivo ya está puesto.');
    return null;
  });
  if (!answer) throw new ApiError(0, 'No me ha llegado la respuesta de tu dispositivo. Prueba otra vez.');
  return answer as PublicKeyCredential;
};

export async function addFace(): Promise<AccessInfo> {
  const { challenge, rp, user, ids } = await api<FaceChallenge>('/api/access', { do: 'reto', para: 'poner' });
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

export async function showFace(): Promise<void> {
  const { challenge, rp, ids } = await api<FaceChallenge>('/api/access', { do: 'reto', para: 'abrir' });
  const { id, response } = await asked(navigator.credentials.get({ publicKey: { challenge: bytes(challenge), rpId: rp, allowCredentials: known(ids), userVerification: 'required' } }));
  const given = response as AuthenticatorAssertionResponse;
  await api('/api/access', { do: 'abrir', id, client: text(given.clientDataJSON), auth: text(given.authenticatorData), signature: text(given.signature) });
}
