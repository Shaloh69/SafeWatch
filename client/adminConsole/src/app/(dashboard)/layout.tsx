import DashboardShell from '@/components/DashboardShell';
import PageTransition from '@/components/PageTransition';

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardShell>
      <PageTransition>{children}</PageTransition>
    </DashboardShell>
  );
}
