import { initializeApp, type FirebaseApp } from "firebase/app";
import { GoogleAIBackend, getAI, type AI } from "firebase/ai";
import {
  ReCaptchaEnterpriseProvider,
  initializeAppCheck,
  type AppCheck,
} from "firebase/app-check";
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyA0yly9r8Y7UX9RhiUg4lOQSkaWfTDxR_Q",
  authDomain: "cuzdanim-3b944.firebaseapp.com",
  projectId: "cuzdanim-3b944",
  storageBucket: "cuzdanim-3b944.firebasestorage.app",
  messagingSenderId: "364310696946",
  appId: "1:364310696946:web:bed7cdbbde5552c494516b",
};

const RECAPTCHA_ENTERPRISE_SITE_KEY = "6Le0VUEuAAAAAKqo2mJAokjrv5BZODcnPUsXWSz5";

export const app: FirebaseApp = initializeApp(firebaseConfig);

// App Check MUST be initialized before Auth, Firestore, and AI Logic
let appCheckInstance: AppCheck | null = null;
let appCheckInitError: string | null = null;
let appCheckInitErrorCode: string | null = null;

if (typeof window !== "undefined") {
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    const errObj =
      err && typeof err === "object"
        ? (err as { code?: unknown; message?: unknown })
        : null;
    appCheckInitErrorCode =
      errObj && typeof errObj.code === "string" && errObj.code
        ? errObj.code
        : "app-check/init-failed";
    appCheckInitError =
      err instanceof Error ? err.message : String(err || "App Check başlatılamadı.");
    console.error("[Cüzdanım App Check Hatası]", {
      code: appCheckInitErrorCode,
      message: appCheckInitError,
      model: "—",
    });
  }
}

export function getAppCheckStatus(): {
  ready: boolean;
  error: string | null;
  errorCode: string | null;
} {
  return {
    ready: Boolean(appCheckInstance) && !appCheckInitError,
    error: appCheckInitError,
    errorCode: appCheckInitErrorCode,
  };
}

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    return getFirestore(app);
  }
}

export const db: Firestore = createFirestoreInstance();
export const auth = getAuth(app);

if (typeof window !== "undefined") {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Fallback to Firebase Auth default persistence
  });
}

let aiInstance: AI | null = null;
export function getFirebaseAI(): AI {
  if (!aiInstance) {
    aiInstance = getAI(app, { backend: new GoogleAIBackend() });
  }
  return aiInstance;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return typeof error === "string" && error.includes("permission-denied");
  }
  const errObj = error as { code?: unknown; message?: unknown };
  const code = typeof errObj.code === "string" ? errObj.code.toLowerCase() : "";
  const message =
    typeof errObj.message === "string" ? errObj.message.toLowerCase() : "";
  return (
    code === "permission-denied" ||
    code === "firestore/permission-denied" ||
    message.includes("missing or insufficient permissions") ||
    message.includes("permission-denied")
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithGoogleRedirect(): Promise<void> {
  await signInWithRedirect(auth, googleProvider);
}

export async function completeRedirectLogin(): Promise<User | null> {
  const res = await getRedirectResult(auth);
  return res?.user ?? null;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}
