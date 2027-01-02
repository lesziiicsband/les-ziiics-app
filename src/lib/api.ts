import {
  APPS_SCRIPT_URL,
  normalizeContratStatut,
  normalizePieceType,
  normalizeText,
} from './constants';
import type {
  ApiPayload,
  AppNotification,
  Contrat,
  ContractSetlist,
  Membre,
  NotificationCategory,
  RepertoirePiece,
  SetPart,
  VoteStatus,
} from '../types';

type RawRow = Record<string, unknown>;

function pickString(row: RawRow, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  // Case-insensitive / accent-insensitive fallback
  const entryKeys = Object.keys(row);
  for (const target of keys) {
    const normTarget = normalizeText(target).replace(/[_\s-]+/g, '');
    const foundKey = entryKeys.find(
      (ek) => normalizeText(ek).replace(/[_\s-]+/g, '') === normTarget
    );
    if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null) {
      const s = String(row[foundKey]).trim();
      if (s !== '') return s;
    }
  }
  return fallback;
}

function pickRaw(row: RawRow, keys: string[]): unknown {
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  const entryKeys = Object.keys(row);
  for (const target of keys) {
    const normTarget = normalizeText(target).replace(/[_\s-]+/g, '');
    const foundKey = entryKeys.find(
      (ek) => normalizeText(ek).replace(/[_\s-]+/g, '') === normTarget
    );
    if (
      foundKey &&
      row[foundKey] !== undefined &&
      row[foundKey] !== null &&
      String(row[foundKey]).trim() !== ''
    ) {
      return row[foundKey];
    }
  }
  return undefined;
}

function normalizeVote(raw: unknown): VoteStatus | null {
  const s = normalizeText(String(raw ?? ''));
  if (!s) return null;
  if (s.startsWith('pres') || s === 'oui' || s === 'ok' || s === 'yes' || s === '1') return 'present';
  if (s.startsWith('abs') || s === 'non' || s === 'no' || s === '0') return 'absent';
  if (s.startsWith('inc') || s.startsWith('peut') || s === '?' || s === 'maybe') return 'incertain';
  return null;
}

function normalizeMembre(row: RawRow, index: number): Membre {
  return {
    ID: pickString(row, ['ID', 'id', 'Id_Membre'], `MEM-${index + 1}`),
    Nom: pickString(row, ['Nom', 'nom', 'Name', 'Musicien'], `Musicien ${index + 1}`),
    Pupitre_Principal: pickString(
      row,
      ['Pupitre_Principal', 'Pupitre Principal', 'Pupitre', 'Instrument'],
      'Trompette 1'
    ),
    Pupitre_Secondaire: pickString(
      row,
      ['Pupitre_Secondaire', 'Pupitre Secondaire', 'Secondaire'],
      ''
    ),
  };
}

function normalizeContrat(row: RawRow, index: number): Contrat {
  const id = pickString(
    row,
    ['ID', 'id', 'Id_Contrat', 'Numero_Contrat', 'Numero', 'Num'],
    `CTR-${index + 1}`
  );
  const numero = pickString(row, ['Numero_Contrat', 'Numero', 'Num', 'Code', 'ID'], id);
  const titre = pickString(row, ['Titre', 'Evenement', 'Nom', 'Prestation', 'Client'], `Contrat ${numero}`);

  const votesRaw =
    pickRaw(row, ['votes', 'Votes', 'Sondage_JSON', 'sondage_json', 'Sondage', 'sondage']);
  const votes: Record<string, VoteStatus> = {};
  if (votesRaw && typeof votesRaw === 'object' && !Array.isArray(votesRaw)) {
    for (const [k, v] of Object.entries(votesRaw as RawRow)) {
      const nv = normalizeVote(v);
      if (nv) votes[k] = nv;
    }
  } else if (typeof votesRaw === 'string') {
    try {
      const parsed = JSON.parse(votesRaw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed as RawRow)) {
          const nv = normalizeVote(v);
          if (nv) votes[k] = nv;
        }
      }
    } catch {
      // Ignore malformed JSON string
    }
  }

  return {
    id,
    numero,
    titre,
    date: pickString(row, ['Date', 'date', 'Jour'], ''),
    heureRdv: pickString(row, ['Heure_RDV', 'RDV', 'HeureRDV', 'Heure Rendez-vous'], ''),
    plageHoraire: pickString(
      row,
      ['Plage_Horaire_Signee', 'Plage_Horaire', 'Horaires', 'Plage', 'Heure_Debut_Fin', 'Creneau'],
      ''
    ),
    lieu: pickString(row, ['Lieu', 'Adresse', 'Ville', 'Emplacement'], ''),
    gpsUrl: pickString(row, ['Lien_GPS', 'GPS', 'Maps', 'URL_GPS'], ''),
    tenue: pickString(row, ['Tenue', 'Dress_Code', 'Costume'], ''),
    tarif: pickString(row, ['Tarif', 'Prix', 'Montant', 'Cachet', 'Tarif_EUR'], ''),
    notes: pickString(row, ['Notes', 'Commentaire', 'Infos', 'Remarques'], ''),
    lienDrive: pickString(
      row,
      ['Lien_Drive', 'lien_drive', 'Lien_PDF', 'lien_pdf', 'LienDrive', 'LienPdf', 'Contrat_PDF', 'PDF', 'Document'],
      ''
    ),
    statut: normalizeContratStatut(pickString(row, ['Statut', 'Status', 'Phase', 'Etat'], '')),
    votes,
    source: 'api',
  };
}

function normalizePiece(row: RawRow, index: number): RepertoirePiece {
  const rawNumStr = pickString(row, ['Numero', 'Numéro', 'numero', 'Num', 'No'], '');
  const numParsed = parseInt(rawNumStr.replace(/\D/g, ''), 10);
  const numero = Number.isFinite(numParsed) && numParsed > 0 ? numParsed : index + 1;
  const id = pickString(row, ['ID', 'id', 'Code'], `PIECE-${numero}`);

  // Prioritize exact Google Sheet column Titre_Morceau with case/accent-insensitive fallback
  const rawTitreMorceau = pickString(
    row,
    ['Titre_Morceau', 'Titre Morceau', 'TitreMorceau', 'Titre', 'titre', 'Morceau', 'Nom'],
    ''
  );
  const titre = rawTitreMorceau !== '' ? rawTitreMorceau : `Morceau #${numero}`;

  const partitions: Record<string, string> = {};

  // Parse Google Sheet column Liens_Drive_JSON (JSON string or object) with alias fallback
  const rawLiens = pickRaw(row, [
    'Liens_Drive_JSON',
    'liens_drive_json',
    'LiensDriveJSON',
    'Liens_Drive',
    'Partitions',
    'partitions',
  ]);
  if (rawLiens && typeof rawLiens === 'object' && !Array.isArray(rawLiens)) {
    for (const [k, v] of Object.entries(rawLiens as RawRow)) {
      if (typeof v === 'string' && v.trim()) partitions[k] = v.trim();
    }
  } else if (typeof rawLiens === 'string' && rawLiens.trim()) {
    try {
      const parsed = JSON.parse(rawLiens.trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as RawRow)) {
          if (typeof v === 'string' && v.trim()) partitions[k] = v.trim();
        }
      }
    } catch {
      if (/^https?:\/\//i.test(rawLiens.trim())) {
        partitions['Conducteur'] = rawLiens.trim();
      }
    }
  }

  const rawType = pickString(
    row,
    ['Type_Morceau', 'typeMorceau', 'Type', 'type', 'Categorie', 'Couleur'],
    ''
  );
  const rawParolesVal = pickRaw(row, ['Paroles', 'paroles', 'Lyrics', 'lyrics']);
  const paroles =
    rawParolesVal !== undefined && rawParolesVal !== null
      ? String(rawParolesVal).replace(/\r\n?/g, '\n')
      : '';

  return {
    id,
    numero,
    titre,
    style: pickString(row, ['Style', 'style', 'Genre', 'genre'], ''),
    annee: pickString(row, ['Annee', 'Année', 'annee', 'Year', 'year'], ''),
    duree: pickString(row, ['Duree', 'Durée', 'Temps'], ''),
    tonalite: pickString(row, ['Tonalite', 'Tonalité', 'Key', 'Ton'], ''),
    notes: pickString(row, ['Notes', 'Commentaire', 'Indication'], ''),
    paroles: paroles.trim() ? paroles : '',
    typeMorceau: rawType ? normalizePieceType(rawType) : undefined,
    audioUrl: pickString(
      row,
      [
        'Lien_Audio_Drive',
        'lien_audio_drive',
        'Audio_Drive',
        'audio_drive',
        'Lien_Audio',
        'lien_audio',
        'LienAudioDrive',
        'Audio',
        'audio',
        'MP3',
        'mp3',
      ],
      ''
    ),
    partitions,
    source: 'api',
  };
}

function normalizeSetlist(row: RawRow, index: number): ContractSetlist | null {
  const contratId = pickString(row, ['contratId', 'Contrat_ID', 'Id_Contrat', 'Numero_Contrat', 'contrat'], '');
  if (!contratId) return null;

  let sets: SetPart[] = [];
  const rawSets = row.sets ?? row.Sets ?? row.Parties ?? row.parties;
  if (typeof rawSets === 'string') {
    try {
      const parsed = JSON.parse(rawSets);
      if (Array.isArray(parsed)) sets = parsed as SetPart[];
    } catch {
      sets = [];
    }
  } else if (Array.isArray(rawSets)) {
    sets = rawSets as SetPart[];
  }

  const rawValidated = row.validated ?? row.Validated ?? row.valide ?? row.Valide;
  const validated =
    rawValidated === true ||
    rawValidated === 1 ||
    normalizeText(String(rawValidated ?? '')) === 'true' ||
    normalizeText(String(rawValidated ?? '')) === 'oui' ||
    normalizeText(String(rawValidated ?? '')) === '1';
  const validatedAt = pickString(
    row,
    ['validatedAt', 'ValidatedAt', 'Date_Validation'],
    ''
  );

  return {
    contratId,
    sets: sets.slice(0, 5).map((s, sIdx) => ({
      id: s.id || `set-${index}-${sIdx + 1}`,
      name: s.name || `Partie ${sIdx + 1}`,
      items: Array.isArray(s.items) ? s.items : [],
    })),
    updatedAt: pickString(row, ['updatedAt', 'UpdatedAt', 'Date_Maj'], new Date().toISOString()),
    ...(validated ? { validated: true } : {}),
    ...(validatedAt ? { validatedAt } : {}),
  };
}

function normalizeNotification(row: RawRow, index: number): AppNotification | null {
  const rawCat = normalizeText(pickString(row, ['category', 'type', 'categorie', 'Category', 'Type'], ''));
  let category: NotificationCategory | null = null;
  if (rawCat.includes('contrat')) category = 'contrat';
  else if (rawCat.includes('part') || rawCat.includes('morceau') || rawCat.includes('pdf')) category = 'partition';
  else if (rawCat.includes('setlist') || rawCat.includes('set')) category = 'setlist';
  if (!category) return null;

  const title = pickString(row, ['title', 'titre', 'message', 'Title', 'Titre'], '');
  if (!title) return null;

  const createdAt = pickString(
    row,
    ['createdAt', 'date', 'timestamp', 'Date', 'CreatedAt'],
    new Date().toISOString()
  );
  const id = pickString(row, ['id', 'ID'], `remote-notif-${createdAt}-${index}`);
  const author = pickString(row, ['author', 'auteur', 'musicien', 'nom', 'Author', 'Musicien'], '');

  return {
    id,
    category,
    title,
    ...(author ? { author } : {}),
    createdAt,
  };
}

export async function fetchBandData(): Promise<ApiPayload> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const json = (await response.json()) as Record<string, unknown>;

    const rawMembres = Array.isArray(json.membres) ? (json.membres as RawRow[]) : [];
    const rawContrats = Array.isArray(json.contrats) ? (json.contrats as RawRow[]) : [];
    const rawRepertoire = Array.isArray(json.repertoire) ? (json.repertoire as RawRow[]) : [];
    const rawSetlists = Array.isArray(json.setlists) ? (json.setlists as RawRow[]) : [];
    const rawNotifications = Array.isArray(json.notifications)
      ? (json.notifications as RawRow[])
      : [];

    return {
      membres: rawMembres.map(normalizeMembre),
      contrats: rawContrats.map(normalizeContrat),
      repertoire: rawRepertoire.map(normalizePiece),
      setlists: rawSetlists
        .map(normalizeSetlist)
        .filter((s): s is ContractSetlist => s !== null),
      notifications: rawNotifications
        .map(normalizeNotification)
        .filter((n): n is AppNotification => n !== null),
      syncedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export interface PostActionResult {
  ok: boolean;
  error?: string;
}

export async function postBandAction(
  action: string,
  payload: Record<string, unknown>
): Promise<PostActionResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'Hors-ligne — action mise en file d’attente' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    // Use text/plain (CORS simple request, no preflight OPTIONS) without no-cors
    // so we can verify the real HTTP status and Google Apps Script JSON response.
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false, error: `Erreur HTTP ${response.status}` };
    }

    const rawText = (await response.text()).trim();
    if (!rawText) {
      return { ok: true };
    }

    const lower = rawText.toLowerCase();
    if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) {
      return { ok: false, error: 'Réponse HTML inattendue du script Google' };
    }

    if (rawText.startsWith('{') || rawText.startsWith('[')) {
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const statusStr = String(parsed.status ?? '').toLowerCase();
          const hasError =
            parsed.ok === false ||
            parsed.success === false ||
            statusStr === 'error' ||
            statusStr === 'ko' ||
            (typeof parsed.error === 'string' && parsed.error.trim() !== '');
          if (hasError) {
            const errMsg =
              (typeof parsed.error === 'string' && parsed.error.trim()) ||
              (typeof parsed.message === 'string' && parsed.message.trim()) ||
              'Refusé par Google Apps Script';
            return { ok: false, error: errMsg };
          }
          return { ok: true };
        }
      } catch {
        // Non-JSON text with HTTP 200 falls through below
      }
    }

    return { ok: true };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const message = isAbort
      ? 'Délai dépassé (Google Sheet ne répond pas)'
      : err instanceof Error
      ? err.message
      : 'Erreur réseau';
    return { ok: false, error: message };
  } finally {
    clearTimeout(timeout);
  }
}

export async function postSetlistAction(
  action: 'saveSetlist' | 'validateSetlist',
  payload: Record<string, unknown>
): Promise<PostActionResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, error: 'Hors-ligne — action mise en file d’attente' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false, error: `Erreur HTTP ${response.status}` };
    }

    const rawText = (await response.text()).trim();
    if (!rawText) {
      return { ok: false, error: 'Réponse vide du script Google' };
    }

    let parsed: Record<string, unknown>;
    try {
      const json: unknown = JSON.parse(rawText);
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        return { ok: false, error: 'Format de réponse JSON invalide' };
      }
      parsed = json as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: `Réponse non-JSON du script Google : ${rawText.slice(0, 120)}`,
      };
    }

    if (parsed.status === 'ok') {
      return { ok: true };
    }

    const message =
      (typeof parsed.message === 'string' && parsed.message.trim()) ||
      (typeof parsed.error === 'string' && parsed.error.trim()) ||
      `Statut inattendu (${String(parsed.status ?? 'inconnu')})`;
    return { ok: false, error: message };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const message = isAbort
      ? 'Délai dépassé (Google Sheet ne répond pas)'
      : err instanceof Error
      ? err.message
      : 'Erreur réseau';
    return { ok: false, error: message };
  } finally {
    clearTimeout(timeout);
  }
}
