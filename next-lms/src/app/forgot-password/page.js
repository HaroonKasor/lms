import { ForgotView } from '@/components/auth/PasswordViews';
import { s } from '@/components/auth/strings';

// B8.1 forgot password → B8.3 check inbox (Figma 459:14333, 459:14450). Public.
export const metadata = {
    title: `${s.forgotTitle} · GoSkillUp`,
    robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
    return <ForgotView />;
}
