// Withings i appen: forbindelsens tilstand. Kun typer, så frontenden kan importere dem.

export interface WithingsConnection {
  status: 'ingen' | 'aktiv' | 'udløbet';
  connectedAt: string | null;
  /** Seneste hentning, der lykkedes. */
  lastSuccess: string | null;
  lastAttempt: string | null;
  /** Kort dansk forklaring, når den seneste hentning fejlede. */
  lastError: string | null;
}

/** Svaret til appen: også om serveren er sat op, og ellers adressen, der skal stå hos Withings. */
export interface WithingsState extends WithingsConnection {
  ready: boolean;
  callbackUrl: string | null;
}
