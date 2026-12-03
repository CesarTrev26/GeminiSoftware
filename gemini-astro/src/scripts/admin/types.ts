// Shapes returned by the backend API, as the admin panel uses them.

export interface User {
  id: string;
  email: string;
  name?: string | null;
  role: string;
}

export interface ProjectImage {
  id?: string;
  url: string;
  alt?: string | null;
  caption?: string | null;
}

export interface ProjectResult {
  value: string;
  label: string;
}

export interface Project {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  category: string;
  client?: string | null;
  description: string;
  longDescription?: string | null;
  images: ProjectImage[];
  tags: string[];
  results: ProjectResult[];
  year?: string | null;
  duration?: string | null;
  website?: string | null;
  projectType?: string | null;
  inProgress: boolean;
  featured: boolean;
  published: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface Service {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon?: string | null;
  /** JSON array stored as a string by the API */
  features?: string | string[] | null;
  order: number;
  published: boolean;
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  service?: string | null;
  message: string;
  status: string;
  notes?: string | null;
  source?: string | null;
  createdAt: string;
}

export interface Quote {
  id: string;
  companyName: string;
  businessType: string;
  websiteGoal?: string | null;
  platform?: string | null;
  platformReason?: string | null;
  hasDesign?: string | null;
  visualIdentity?: string | null;
  inspirationUrls?: string | null;
  pageCount?: string | null;
  pages?: string | null;
  customPages?: string | null;
  features?: string | null;
  customFeatures?: string | null;
  hasStore: boolean;
  productCount?: string | null;
  storeFeatures?: string | null;
  contentProvider?: string | null;
  needsTraining: boolean;
  supportPeriod?: string | null;
  launchDate?: string | null;
  budget?: string | null;
  additionalInfo?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  status: string;
  quotedAmount?: string | number | null;
  notes?: string | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  sessionId: string;
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  visitorCompany?: string | null;
  /** Chosen in the chat's form before the first message */
  visitorInterest?: string | null;
  /** When the visitor sent the chat's form (name, phone, interest) */
  intakeAt?: string | null;
  status: string;
  notes?: string | null;
  /** AI lead analysis (absent on older API versions) */
  leadScore?: number | null;
  leadSummary?: string | null;
  interests?: string[];
  source?: string | null;
  messageCount: number;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: string;
  content: string;
  projects?: string[];
  /** Model that wrote an assistant reply; "fallback" = canned reply */
  model?: string | null;
  latencyMs?: number | null;
  createdAt: string;
}

export interface SystemStatus {
  version: string;
  environment: string;
  startedAt: string;
  uptimeSeconds: number;
  database: { ok: boolean; engine: string; sizeBytes: number | null; lastMigration: string | null };
  backups: { enabled: boolean; count: number; keep: number; latest: { name: string; bytes: number; createdAt: string } | null };
  /** Images and backups: the Railway bucket in production, a local folder in development */
  uploads: { storage: 'bucket' | 'disk'; writable: boolean; files: number; bytes: number };
  email: { configured: boolean; host: string; lastSentAt: string | null; lastError: string | null; lastErrorAt: string | null };
  /** Automatic website rebuild after content changes (Vercel deploy hook) */
  site?: { autoRebuild: boolean; pending: boolean; lastTriggeredAt: string | null; lastError: string | null };
  ai: {
    configured: boolean;
    model: string;
    fallbackModels: string[];
    lastModel: string | null;
    lastOkAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
  };
}

export interface Conversation extends Omit<ConversationSummary, 'messageCount' | 'lastMessage'> {
  messages: ChatMessage[];
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export interface StatusCount {
  total: number;
  byStatus: Record<string, number>;
}

export interface Stats {
  projects: { total: number; published: number; featured: number; inProgress: number };
  services: { total: number; published: number };
  contacts: StatusCount;
  quotes: StatusCount;
  conversations: StatusCount;
}

export type Tone = 'neutral' | 'info' | 'good' | 'warn' | 'hot' | 'bad';

export interface StatusDef {
  label: string;
  tone: Tone;
}
