import brandLogo from '@/assets/bla-bla-squad.svg';
import { typograf } from '@/lib/typograf';

export function LoadingScreen() {
  return (
    <div className="flex h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4 text-muted-foreground">
        <img src={brandLogo} alt="Bla-Bla Squad" className="h-24 w-52 animate-pulse object-contain" />
        <span className="text-sm">{typograf('Загрузка…')}</span>
      </div>
    </div>
  );
}
