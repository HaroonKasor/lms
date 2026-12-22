import { notFound } from 'next/navigation';
import Certificate3D from '@/components/certificate/Certificate3D';

export const metadata = { title: 'Certificate 3D (dev)' };

export default function Certificate3DDevPage() {
    if (process.env.NODE_ENV === 'production') notFound();

    return (
        <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12">
            <Certificate3D
                frontSrc="/images/certificate/front.webp"
                fallbackSrc="/images/certificate/front-fallback.webp"
                verifyUrl="https://lms.hatchweb.dev/verify/GSU-2569-00412"
                code="GSU-2569-00412"
                issuedAt="27 ต.ค. 2569"
                learnerName="นภัสสร มีสุข"
                courseTitle="Excel พื้นฐานสำหรับงานประจำวัน"
            />
        </main>
    );
}
