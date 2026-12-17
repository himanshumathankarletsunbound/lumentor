import type { Metadata } from 'next';
import './globals.css';
import { RootProvider } from '../components/providers/RootProvider';
import { db } from '../lib/db/store';

export const metadata: Metadata = {
  title: 'LUmentor - Operations, Scheduling & Mentor Payroll Management',
  description: 'LUmentor enterprise operational scheduling, multi-model mentor payroll calculation, attendance verification, and mentor management platform.',
  icons: {
    icon: '/icon.png',
    shortcut: '/icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const snapshot = db.getSnapshot();

  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem("color-scheme");var m=document.querySelector('meta[name="color-scheme"]');if(m){m.content=(s==="light"||s==="dark")?s:"light dark";}var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`,
          }}
        />
      </head>
      <body
        className="min-h-full flex flex-col bg-slate-50 text-slate-800"
        suppressHydrationWarning
      >
        <RootProvider initialSnapshot={snapshot}>{children}</RootProvider>
      </body>
    </html>
  );
}
