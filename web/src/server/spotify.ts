/**
 * Spotify through its official Web API (81), only when Eneko configures his
 * own app: client id and an access token in the server environment, never in
 * a document and never in the repo. Playback control needs Spotify Premium
 * and an active device; without either, Spotify answers 403/404 and she says
 * so plainly and offers the computer or Helen's queue instead. No base for
 * this existed before: no OAuth flow, no token store, so nothing is invented.
 */
import { ToolError } from './tool.ts';

const read = (name: string): string | undefined => process.env[name]?.trim() || undefined;

export const spotifyConfigured = (): boolean => Boolean(read('HELEN_SPOTIFY_CLIENT_ID') && read('HELEN_SPOTIFY_ACCESS_TOKEN'));

/** The scopes playback needs, and no more. */
export const SPOTIFY_SCOPES = ['user-read-playback-state', 'user-modify-playback-state'] as const;

/** Where he authorizes his own app, with the official OAuth. State is his to check on return. */
export function spotifyAuthorizeUrl(redirectUri: string, state: string): string {
  const clientId = read('HELEN_SPOTIFY_CLIENT_ID');
  if (!clientId) throw new ToolError('Spotify no está configurado: falta tu aplicación de Spotify (HELEN_SPOTIFY_CLIENT_ID). Mientras, la música va por tu ordenador o se la dejo a Helen.');
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES.join(' '),
    state,
  });
  return `https://accounts.spotify.com/authorize?${query}`;
}

export type SpotifyDo = 'poner' | 'pausar' | 'seguir' | 'saltar' | 'anterior' | 'volumen';

type Fetcher = typeof fetch;

/** One playback order. Premium and an active device are Spotify's rules, said as they are. */
export async function spotifyPlayback(
  what: SpotifyDo,
  options: { query?: string; volume?: number; deviceId?: string } = {},
  fetcher: Fetcher = fetch,
): Promise<{ done: string; uri?: string }> {
  const token = read('HELEN_SPOTIFY_ACCESS_TOKEN');
  if (!token || !read('HELEN_SPOTIFY_CLIENT_ID'))
    throw new ToolError('Spotify no está conectado en Ellen. Con tu aplicación y tu OAuth oficial se conecta; reproducir dentro necesita Premium. Mientras, uso tu ordenador o se lo dejo a Helen en su cola.');
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const call = async (method: string, path: string, body?: unknown): Promise<Response> =>
    fetcher(`https://api.spotify.com/v1${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(8000) });
  const check = async (response: Response): Promise<void> => {
    if (response.ok || response.status === 204) return;
    if (response.status === 403)
      throw new ToolError('Spotify no deja controlar la reproducción: eso necesita Premium. Puedo ponerlo en tu ordenador o dejárselo a Helen.');
    if (response.status === 404) throw new ToolError('Spotify no ve ningún dispositivo activo. Abre Spotify en algún sitio y lo intento otra vez.');
    if (response.status === 401) throw new ToolError('El acceso a Spotify ha caducado: hay que volver a autorizarlo con tu OAuth.');
    throw new ToolError('Spotify no ha contestado bien. Lo dejo como estaba.');
  };
  const device = options.deviceId ? `?device_id=${encodeURIComponent(options.deviceId)}` : '';
  switch (what) {
    case 'pausar':
      await check(await call('PUT', `/me/player/pause${device}`));
      return { done: 'Música pausada en Spotify.' };
    case 'seguir':
      await check(await call('PUT', `/me/player/play${device}`));
      return { done: 'Sigue la música en Spotify.' };
    case 'saltar':
      await check(await call('POST', `/me/player/next${device}`));
      return { done: 'Siguiente canción en Spotify.' };
    case 'anterior':
      await check(await call('POST', `/me/player/previous${device}`));
      return { done: 'Canción anterior en Spotify.' };
    case 'volumen': {
      const volume = Math.min(100, Math.max(0, Math.round(options.volume ?? 50)));
      await check(await call('PUT', `/me/player/volume?volume_percent=${volume}${options.deviceId ? `&device_id=${encodeURIComponent(options.deviceId)}` : ''}`));
      return { done: `Volumen de Spotify al ${volume} %.` };
    }
    case 'poner': {
      const query = options.query?.trim();
      if (!query) throw new ToolError('¿Qué pongo? Dime artista, canción o ambiente.');
      const found = await call('GET', `/search?type=track,artist,playlist&limit=1&q=${encodeURIComponent(query)}`);
      await check(found);
      const body = (await found.json().catch(() => null)) as {
        tracks?: { items?: Array<{ uri: string; name: string; artists?: Array<{ name: string }> }> };
        artists?: { items?: Array<{ uri: string; name: string }> };
        playlists?: { items?: Array<{ uri: string; name: string }> };
      } | null;
      const track = body?.tracks?.items?.[0];
      const context = body?.artists?.items?.[0] ?? body?.playlists?.items?.[0];
      if (!track && !context) throw new ToolError(`En Spotify no encuentro «${query}».`);
      await check(
        await call('PUT', `/me/player/play${device}`, track ? { uris: [track.uri] } : { context_uri: context!.uri }),
      );
      return {
        done: track ? `Poniendo «${track.name}»${track.artists?.[0] ? ` de ${track.artists[0].name}` : ''} en Spotify.` : `Poniendo ${context!.name} en Spotify.`,
        uri: track?.uri ?? context!.uri,
      };
    }
  }
}
