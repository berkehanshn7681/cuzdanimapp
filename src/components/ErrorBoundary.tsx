import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

function parseFriendlyError(error: Error): string {
  const raw = error.message || "";
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string };
    if (parsed && typeof parsed.error === "string") {
      if (parsed.error.includes("Quota exceeded")) {
        return "Günlük veritabanı işlem kotası aşıldı. Kota Pasifik saatiyle gece yarısı yenilenir.";
      }
      if (parsed.error.includes("Missing or insufficient permissions")) {
        return "Veritabanı erişim izni doğrulanamadı. Lütfen yetkili Google hesabınızla oturum açtığınızdan emin olun.";
      }
      return "Veriler senkronize edilirken beklenmeyen bir sorun oluştu.";
    }
  } catch {
    // Plain error message
  }
  return "Beklenmeyen bir uygulama hatası oluştu. Sayfayı yenileyerek tekrar deneyebilirsiniz.";
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    friendlyMessage: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      friendlyMessage: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Uygulama ErrorBoundary yakaladı:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xl text-center space-y-5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Bir Sorun Oluştu
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {this.state.friendlyMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[48px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Uygulamayı Yenile</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
