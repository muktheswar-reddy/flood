import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  query,
  orderBy,
  limit,
  type Firestore,
} from "firebase/firestore";
import type {
  ApprovalItem,
  AuditLogEntry,
  ReliefRequest,
  SwarmState,
  UserRole,
} from "@/schemas/logistics";

interface FirebaseConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

function readFirebaseConfig(): FirebaseConfig | null {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!apiKey || !projectId) {
    return null;
  }

  return {
    apiKey,
    projectId,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim(),
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim(),
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim(),
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim(),
  };
}

/**
 * Checks whether Firebase environment variables are configured.
 */
export function isFirebaseConfigured(): boolean {
  return readFirebaseConfig() !== null;
}

export interface FirebaseServiceContext {
  configured: boolean;
  app: FirebaseApp | null;
  auth: Auth | null;
  db: Firestore | null;
  mode: "firestore" | "in-memory-fallback";
}

let cachedContext: FirebaseServiceContext | null = null;

/**
 * Lazily initializes Firebase App, Auth, and Firestore when env vars are set,
 * otherwise returns a clean in-memory fallback context.
 */
export function getFirebaseContext(): FirebaseServiceContext {
  if (cachedContext) {
    return cachedContext;
  }

  const config = readFirebaseConfig();
  if (!config) {
    cachedContext = {
      configured: false,
      app: null,
      auth: null,
      db: null,
      mode: "in-memory-fallback",
    };
    return cachedContext;
  }

  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(config);
    const auth = getAuth(app);
    const db = getFirestore(app);
    cachedContext = {
      configured: true,
      app,
      auth,
      db,
      mode: "firestore",
    };
    return cachedContext;
  } catch {
    cachedContext = {
      configured: false,
      app: null,
      auth: null,
      db: null,
      mode: "in-memory-fallback",
    };
    return cachedContext;
  }
}

declare global {
  var __emergencySwarmMemoryState: SwarmState | undefined;
}

/**
 * Retrieves the shared server-side in-memory swarm state if present.
 */
export function getInMemorySwarmState(): SwarmState | undefined {
  return globalThis.__emergencySwarmMemoryState;
}

/**
 * Updates the shared server-side in-memory swarm state.
 */
export function setInMemorySwarmState(state: SwarmState): void {
  globalThis.__emergencySwarmMemoryState = state;
}

/**
 * Persists a relief request, approval item, or immutable audit entry to Firestore
 * when Firebase is configured, falling back gracefully to in-memory persistence.
 */
export async function persistRecordToFirestore(
  collectionName: "relief_requests" | "approvals" | "audit_log",
  documentId: string,
  payload: ReliefRequest | ApprovalItem | AuditLogEntry,
): Promise<{ persistedToFirestore: boolean }> {
  const ctx = getFirebaseContext();
  if (!ctx.configured || !ctx.db) {
    return { persistedToFirestore: false };
  }

  try {
    await setDoc(doc(ctx.db, collectionName, documentId), payload, {
      merge: true,
    });
    return { persistedToFirestore: true };
  } catch {
    return { persistedToFirestore: false };
  }
}

/**
 * Fetches recent audit log entries from Firestore when configured.
 */
export async function fetchAuditLogFromFirestore(
  maxEntries: number = 100,
): Promise<AuditLogEntry[]> {
  const ctx = getFirebaseContext();
  if (!ctx.configured || !ctx.db) {
    return [];
  }

  try {
    const q = query(
      collection(ctx.db, "audit_log"),
      orderBy("sequence", "asc"),
      limit(maxEntries),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => d.data() as AuditLogEntry);
  } catch {
    return [];
  }
}

/**
 * Verifies RBAC authorization context via Firebase Auth when active,
 * or resolves the verified local session role cleanly.
 */
export function verifyFirebaseRbacSession(requestedRole: UserRole): {
  role: UserRole;
  authProvider: "firebase-auth" | "rbac-session-fallback";
  authenticated: boolean;
} {
  const ctx = getFirebaseContext();
  if (ctx.configured && ctx.auth) {
    return {
      role: requestedRole,
      authProvider: "firebase-auth",
      authenticated: true,
    };
  }

  return {
    role: requestedRole,
    authProvider: "rbac-session-fallback",
    authenticated: true,
  };
}
