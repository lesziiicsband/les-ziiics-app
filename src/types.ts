export type TabId = 'agenda' | 'partitions' | 'setlists' | 'outils' | 'profil';

export type VoteStatus = 'present' | 'absent' | 'incertain';

export type ThemeMode = 'light' | 'dark' | 'auto';

export type TextSize = 'normal' | 'large' | 'xlarge';

export type RepertoireSort = 'numero' | 'titre';

export type ViewMode = 'list' | 'compact';

export type PupitreGroupKey =
  | 'trompettes'
  | 'sax_altos'
  | 'sax_tenor'
  | 'trombone'
  | 'batterie'
  | 'souba';

export interface PupitreGroupConfig {
  key: PupitreGroupKey;
  label: string;
  shortLabel: string;
  target: number;
  variants: string[];
}

export interface Membre {
  ID: string;
  Nom: string;
  Pupitre_Principal: string;
  Pupitre_Secondaire: string;
}

export type ContratStatut =
  | 'Proposition'
  | 'En attente'
  | 'Confirmé'
  | 'Refusé'
  | 'Terminé'
  | 'Annulé'
  | 'Réservé';

export interface Contrat {
  id: string;
  numero: string;
  titre: string;
  date: string;
  heureRdv: string;
  plageHoraire: string;
  lieu: string;
  gpsUrl?: string;
  tenue: string;
  tarif: string;
  notes?: string;
  lienDrive?: string;
  statut: ContratStatut;
  votes: Record<string, VoteStatus>;
  source: 'api' | 'local';
}

export type PieceType = 'standard' | 'a_limiter' | 'nouveau' | 'messe';

export interface RepertoirePiece {
  id: string;
  numero: number;
  titre: string;
  style?: string;
  annee?: string;
  duree?: string;
  tonalite?: string;
  notes?: string;
  paroles?: string;
  typeMorceau?: PieceType;
  /** Optional Google Drive / direct audio URL for rehearsal playback */
  audioUrl?: string;
  /** Map from pupitre name/group (or 'all' / 'tous') to PDF URL */
  partitions: Record<string, string>;
  source: 'api' | 'local';
}

export interface SetlistItem {
  instanceId: string;
  pieceId: string;
  numero: number;
  titre: string;
  played: boolean;
}

export interface SetPart {
  id: string;
  name: string;
  items: SetlistItem[];
}

export interface ContractSetlist {
  contratId: string;
  sets: SetPart[];
  updatedAt: string;
  validated?: boolean;
  validatedAt?: string;
}

export interface UserPreferences {
  activeMemberId: string;
  overridePupitrePrincipal?: string;
  overridePupitreSecondaire?: string;
  theme: ThemeMode;
  textSize: TextSize;
  pdfZoom: number;
  defaultTab: TabId;
  repertoireSort: RepertoireSort;
  defaultPartitionsView: ViewMode;
  defaultAgendaView: ViewMode;
  notificationsEnabled: boolean;
  notificationCategories: Record<NotificationCategory, boolean>;
}

export interface PendingSyncAction {
  id: string;
  type:
    | 'vote'
    | 'setlist'
    | 'saveSetlist'
    | 'validateSetlist'
    | 'contrat'
    | 'updateContrat'
    | 'saveMorceau'
    | 'piece';
  payload: Record<string, unknown>;
  createdAt: string;
  label?: string;
  lastError?: string;
}

export type NotificationCategory = 'contrat' | 'partition' | 'setlist';

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  author?: string;
  createdAt: string;
}

export interface ApiPayload {
  membres: Membre[];
  contrats: Contrat[];
  repertoire: RepertoirePiece[];
  setlists: ContractSetlist[];
  notifications?: AppNotification[];
  syncedAt: string;
}
