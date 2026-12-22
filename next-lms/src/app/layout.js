import { Anuphan, Geist_Mono } from "next/font/google";
import "./globals.css";
import IdleSessionGuard from "@/components/layout/IdleSessionGuard";
import CookieConsent from "@/components/shells/CookieConsent";
import { resolveCookiePolicyVersion } from "@/lib/cookie-consent";
import GlobalToastProvider from "@/components/ui/GlobalToastProvider";
import PageTransition from "@/components/ui/PageTransition";
import { ToastProvider } from "@/components/ui/Toast";
import SessionExpiredHost from "@/components/auth/SessionExpiredHost";
import SplashScreen from "@/components/shells/SplashScreen";

// Brand font from the Figma file (all text styles use Anuphan).
// Exposed as --font-anuphan; new screens opt in with the `font-brand` utility.
const anuphan = Anuphan({
    subsets: ["thai", "latin"],
    display: "swap",
    variable: "--font-anuphan",
});

// Figma Mono/* styles (timecodes, codes). Not preloaded: few screens use it.
const geistMono = Geist_Mono({
    subsets: ["latin"],
    display: "swap",
    preload: false,
    variable: "--font-geist-mono",
});

export const metadata = {
    title: "SkillUp",
    description: "SkillUp Learning Platform",
    icons: {
        icon: "/skillup_logo.png",
        shortcut: "/skillup_logo.png",
        apple: "/skillup_logo.png",
    },
};

export default function RootLayout({ children }) {
    return (
        <html lang="th" className={`${anuphan.variable} ${geistMono.variable}`}>
            <body className="bg-gradient-to-b from-[#FFFFFF] to-[#F6F8FF] min-h-screen text-gray-800">
                {/* First-visit logo splash (Figma 479:16054–16074): first full load of a browser session only. */}
                <SplashScreen />
                <IdleSessionGuard />
                <GlobalToastProvider />
                {/* New toasts (useToast). Old pages keep GlobalToastProvider above. */}
                <ToastProvider>
                    {/* One consent bar + settings dialog for every page (B12.x); replaces the legacy CookieConsentBanner. */}
                    <CookieConsent policyVersion={resolveCookiePolicyVersion()} />
                    <PageTransition>{children}</PageTransition>
                    {/* B7.7: sign in again in place when a signed-in visitor gets a 401. */}
                    <SessionExpiredHost />
                </ToastProvider>
            </body>
        </html>
    );
}
