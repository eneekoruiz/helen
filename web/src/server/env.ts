/** Server configuration. Read on every use, so a test or a preview can change it. Values never leave the server. */
const read = (name: string): string | undefined => process.env[name]?.trim() || undefined;

export const env = {
  get geminiKey() {
    return read('GEMINI_API_KEY') ?? read('GOOGLE_GENERATIVE_AI_API_KEY');
  },
  /** Replaces the first model of the chain. */
  get geminiModel() {
    return read('GEMINI_MODEL');
  },
  /** Spare model provider (point 55): any OpenAI-compatible chat endpoint, only when he configures it. No key, no spare. */
  get fallback() {
    const url = read('HELEN_FALLBACK_URL');
    const key = read('HELEN_FALLBACK_KEY');
    const model = read('HELEN_FALLBACK_MODEL');
    return url && key && model ? { url: url.replace(/\/+$/, ''), key, model } : undefined;
  },
  /** What cookies, device tokens and proposals are signed with. */
  get secret() {
    return read('HELEN_SECRET') ?? this.geminiKey;
  },
  /** It is still the key of the model: changing that key would shut him out of what is encrypted. */
  get borrowedSecret() {
    return !read('HELEN_SECRET') && Boolean(this.geminiKey);
  },
  /** What she calls him. */
  get name() {
    return read('HELEN_USER_NAME') ?? 'Eneko';
  },
  /** Input-equivalent tokens a day before she moves to the cheap model. */
  get dailyTokens() {
    const value = Number(read('HELEN_DAILY_TOKENS'));
    return value > 0 ? value : 1_500_000;
  },
  get recordatoriosUrl() {
    return (read('RECORDATORIOS_URL') ?? 'https://recordatorios-delta.vercel.app').replace(/\/+$/, '');
  },
  /** Helen's own database (Turso/libSQL). Without both, she lives in Recordatorios as before. */
  get ownDb() {
    return { url: read('HELEN_DB_URL') ?? read('TURSO_DATABASE_URL'), token: read('HELEN_DB_TOKEN') ?? read('TURSO_AUTH_TOKEN') };
  },
  get email() {
    return read('RECORDATORIOS_EMAIL')?.toLowerCase();
  },
  /** Helen's own owner identity, independent of Recordatorios. */
  get ownerId() {
    return read('HELEN_OWNER_ID') ?? 'eneko';
  },
  get ownerEmail() {
    return (read('HELEN_OWNER_EMAIL') ?? read('RECORDATORIOS_EMAIL'))?.toLowerCase();
  },
  /** A password only for Helen. While it is there it is the one of her own door, whatever has been kept before. */
  get ownerPassword() {
    return read('HELEN_OWNER_PASSWORD');
  },
  /** The only agent key that may come into a database that has just been made, by its id. */
  get firstKey() {
    return read('HELEN_FIRST_KEY');
  },
  get password() {
    return read('RECORDATORIOS_PASSWORD');
  },
  /** Channels without a browser session can read his data. */
  get channels() {
    return Boolean(this.email && this.password);
  },
  /** Without him there she can still open what is hers: with his account of Recordatorios or in her own database. */
  get unattended() {
    return this.channels || Boolean(this.ownDb.url && this.ownDb.token);
  },
  get telegramToken() {
    return read('TELEGRAM_BOT_TOKEN');
  },
  /** His own chat: the only one the bot listens to. */
  get telegramOwner() {
    return read('TELEGRAM_OWNER_ID');
  },
  get alexaSkills() {
    return (read('ALEXA_SKILL_ID') ?? '').split(/[\s,]+/).filter(Boolean);
  },
  /** Carpeta privada de Drive para el relevo entre ordenadores. Sin esto ni ajuste, el relevo está apagado. */
  get relevoFolderId() {
    return read('HELEN_RELEVO_FOLDER_ID');
  },
  get googleClient() {
    const id = read('GOOGLE_CLIENT_ID');
    const secret = read('GOOGLE_CLIENT_SECRET');
    return id && secret ? { id, secret } : undefined;
  },
  /** Where others reach this server from outside. */
  get address() {
    const host = read('VERCEL_PROJECT_PRODUCTION_URL');
    return (read('HELEN_URL') ?? (host && `https://${host}`))?.replace(/\/+$/, '');
  },
  get production() {
    return read('VERCEL_ENV') === 'production';
  },
  /** Talking without an account, with the data in the browser. */
  get demo() {
    return !this.production || read('HELEN_DEMO') === '1';
  },
};

/** Takes every configured secret out of a text before it reaches a log. */
export function redact(text: string): string {
  let out = text.replace(/hl[nv]_[\w-]+|ya29\.[\w.-]+|1\/\/[\w-]+|Bearer\s+[\w.~+/-]+=*|\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[secreto]');
  for (const secret of [env.geminiKey, env.secret, env.password, env.ownerPassword, env.ownDb.token, env.telegramToken, env.googleClient?.secret, read('TWILIO_AUTH_TOKEN'), read('HELEN_FALLBACK_KEY'), read('HELEN_SPOTIFY_ACCESS_TOKEN'), read('HELEN_SPOTIFY_CLIENT_SECRET'), read('HELEN_MEROSS_PASSWORD')])
    if (secret && secret.length > 5) out = out.split(secret).join('[secreto]');
  return out;
}
