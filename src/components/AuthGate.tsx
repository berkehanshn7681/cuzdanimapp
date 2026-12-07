import { useEffect, useState, type ReactNode } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { Loader2, Users, Wallet } from "lucide-react";
import {
  auth,
  completeRedirectLogin,
  signInWithGoogle,
  signInWithGoogleRedirect,
} from "../firebase";
import { PWAInstallButton } from "./PWAInstallButton";

interface AuthGateProps {
  children: (user: User) => ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [offerRedirectFallback, setOfferRedirectFallback] = useState(false);

  useEffect(() => {
    let active = true;
    void completeRedirectLogin().catch((err) => {
      if (!active) return;
      console.warn("Redirect login error:", err);
      setAuthError("Yönlendirme ile giriş tamamlanamadı. Lütfen tekrar deneyin.");
    });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);
      setIsSigningIn(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handlePopupLogin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        setOfferRedirectFallback(true);
        try {
          await signInWithGoogleRedirect();
          return;
        } catch {
          setAuthError(
            "Tarayıcınız açılır pencereyi engelledi. Aşağıdaki 'Yönlendirme ile Giriş Yap' seçeneğini kullanabilirsiniz."
          );
        }
      } else if (code === "auth/popup-closed-by-user") {
        setAuthError("Giriş penceresi kapatıldı. Devam etmek için tekrar deneyin.");
      } else if (code === "auth/network-request-failed") {
        setAuthError("İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.");
      } else {
        setAuthError("Google ile giriş yapılamadı. Lütfen tekrar deneyin.");
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRedirectLogin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogleRedirect();
    } catch {
      setAuthError("Yönlendirme ile giriş başlatılamadı.");
      setIsSigningIn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-lg">
            <Wallet className="w-7 h-7" aria-hidden="true" />
          </div>
          <Loader2 className="w-6 h-6 text-teal-600 animate-spin" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Oturum kontrol ediliyor...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xl space-y-6">
          <div className="text-center space-y-3">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-md">
              <Wallet className="w-8 h-8" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold font-display tracking-tight text-slate-900 dark:text-slate-100">
                Cüzdanım
              </h1>
              <p className="mt-1 text-sm font-medium text-teal-700 dark:text-teal-400 inline-flex items-center gap-1.5">
                <Users className="w-4 h-4" aria-hidden="true" />
                <span>Ortak Finans Takip Hesabı</span>
              </p>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              İki ayrı telefondan ortak harcama, dönem bakiyesi, fiş tarama ve birikim takibi için Google hesabınızla giriş yapın.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-3.5 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
            >
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void handlePopupLogin()}
              disabled={isSigningIn}
              className="w-full min-h-[52px] px-5 rounded-2xl bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-60 text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-3 shadow-sm transition-colors"
            >
              {isSigningIn ? (
                <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
              ) : (
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
              )}
              <span>{isSigningIn ? "Giriş Yapılıyor..." : "Google ile Giriş Yap"}</span>
            </button>

            {offerRedirectFallback && (
              <button
                type="button"
                onClick={() => void handleRedirectLogin()}
                disabled={isSigningIn}
                className="w-full min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Yönlendirme ile Giriş Yap
              </button>
            )}

            <PWAInstallButton />
          </div>

          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            Yalnızca yetkili Google hesapları ortak verilere erişebilir.
          </p>
        </div>
      </div>
    );
  }

  return <>{children(user)}</>;
}
